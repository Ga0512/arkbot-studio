"""Deterministic point-cloud -> untrained Gaussian initialization, via Blender MCP.

Adapted from PardesLine's Apache-2.0 points_to_gaussians.py method, commit
cdbb89f1754fd4976cf5cb418449f5249775b6e5. The original point positions and
source RGB are retained. No inference, optimization or hidden-surface recovery.
See scripts/vendor/pardesline/LICENSE and NOTICE.
"""
import hashlib
import json
import math
import pathlib
import time
import numpy as np
from scipy.spatial import cKDTree

_TYPES = {'char': 'i1', 'uchar': 'u1', 'int8': 'i1', 'uint8': 'u1',
          'short': '<i2', 'ushort': '<u2', 'int': '<i4', 'uint': '<u4',
          'float': '<f4', 'double': '<f8', 'float32': '<f4', 'float64': '<f8'}
_C0 = 0.28209479177387814


def _read_points(source):
    with source.open('rb') as fp:
        if fp.readline().strip() != b'ply':
            raise ValueError('The source is not PLY.')
        fields, count, vertex, fmt = [], None, False, None
        for _ in range(200):
            row = fp.readline().decode('ascii').strip().split()
            if not row:
                continue
            if row[0] == 'format':
                fmt = row[1]
            elif row[0] == 'element':
                vertex = row[1] == 'vertex'
                if vertex:
                    count = int(row[2])
            elif row[0] == 'property' and vertex:
                if len(row) != 3 or row[1] not in _TYPES:
                    raise ValueError('Only scalar binary vertex properties are supported.')
                fields.append((row[2], _TYPES[row[1]]))
            elif row[0] == 'end_header':
                break
        else:
            raise ValueError('PLY header is missing or too large.')
        if fmt != 'binary_little_endian' or not count or count > 1000000:
            raise ValueError('Use a binary little-endian PLY with 1 to 1000000 points.')
        dtype = np.dtype(fields)
        data = np.frombuffer(fp.read(count*dtype.itemsize), dtype=dtype, count=count)
    if not all(name in data.dtype.names for name in ['x', 'y', 'z', 'red', 'green', 'blue']):
        raise ValueError('The source requires XYZ and RGB fields.')
    xyz = np.stack([data[n] for n in ['x', 'y', 'z']], axis=-1).astype('<f4')
    if not np.isfinite(xyz).all():
        raise ValueError('The source has nonfinite coordinates.')
    rgb = np.stack([data[n] for n in ['red', 'green', 'blue']], axis=-1).astype('u1')
    return xyz, rgb


def _sigma(xyz, k, max_sigma):
    distances, _ = cKDTree(xyz).query(xyz, k=k+1, workers=1)
    raw = np.maximum(distances[:, 1:].mean(axis=1), 1e-7)
    result = np.clip(raw, 1e-7, max_sigma).astype('<f4')
    return result, {'minimum': float(result.min()), 'median': float(np.median(result)),
                    'p99': float(np.quantile(result, .99)), 'maximum': float(result.max()),
                    'clampedCount': int((raw > max_sigma).sum())}


def _write_ply(target, xyz, rgb, sigma, alpha):
    names = ['x', 'y', 'z', 'nx', 'ny', 'nz', 'f_dc_0', 'f_dc_1', 'f_dc_2',
             'opacity', 'scale_0', 'scale_1', 'scale_2', 'rot_0', 'rot_1', 'rot_2', 'rot_3']
    values = np.zeros((len(xyz), len(names)), dtype='<f4')
    values[:, :3] = xyz
    values[:, 6:9] = (rgb.astype(np.float32)/255.0-.5)/_C0
    values[:, 9] = math.log(alpha/(1-alpha))
    values[:, 10:13] = np.log(sigma[:, None])
    values[:, 13] = 1.0
    header = ['ply', 'format binary_little_endian 1.0',
              'comment ArkBot deterministic Gaussian initialization; not optimized 3DGS',
              'element vertex '+str(len(xyz))]
    header.extend('property float '+name for name in names)
    header.append('end_header')
    with target.open('wb') as fp:
        fp.write(('\n'.join(header)+'\n').encode('ascii'))
        fp.write(values.tobytes())
    return names


def _write_splat(target, xyz, rgb, sigma, alpha):
    # Standard 32-byte .splat layout: XYZ, linear sigma XYZ, source sRGB RGBA,
    # then normalized quaternion WXYZ encoded as q*128+128 (identity w=255).
    data = np.empty(len(xyz), dtype=np.dtype([
        ('position', '<f4', (3,)), ('scale', '<f4', (3,)),
        ('rgba', 'u1', (4,)), ('rotation_wxyz', 'u1', (4,))]))
    assert data.dtype.itemsize == 32
    data['position'] = xyz
    data['scale'] = sigma[:, None]
    data['rgba'][:, :3] = rgb
    data['rgba'][:, 3] = round(alpha*255)
    data['rotation_wxyz'] = [255, 128, 128, 128]
    target.write_bytes(data.tobytes())


def convert_reference_splats(job_path, *, k=4, alpha=.6, max_sigma=.04, mobile_count=200000):
    began = time.monotonic()
    job = pathlib.Path(job_path).resolve()
    if job.parent.name != 'jobs' or not job.name.startswith('hero-splats-'):
        raise ValueError('Conversion requires a dedicated private hero-splats job.')
    if not 1 <= k <= 8 or not 0 < alpha < 1 or not .001 <= max_sigma <= .1:
        raise ValueError('Invalid Gaussian initialization settings.')
    source = job/'source.ply'
    original_hash = hashlib.sha256(source.read_bytes()).hexdigest()
    xyz, rgb = _read_points(source)
    sigma, statistics = _sigma(xyz, k, max_sigma)
    properties = _write_ply(job/'gaussians.ply', xyz, rgb, sigma, alpha)
    _write_splat(job/'cloud.splat', xyz, rgb, sigma, alpha)
    count = min(len(xyz), int(mobile_count))
    indices = np.sort(np.random.default_rng(20261126).choice(len(xyz), count, replace=False))
    mobile_sigma, mobile_statistics = _sigma(xyz[indices], k, max_sigma)
    _write_splat(job/'cloud-mobile.splat', xyz[indices], rgb[indices], mobile_sigma, alpha)
    # Binary validation is independent of the browser renderer and does not
    # move, re-center, scale or fit points to the Blender scene.
    readback = np.fromfile(job/'cloud.splat', dtype=np.dtype([
        ('position', '<f4', (3,)), ('scale', '<f4', (3,)),
        ('rgba', 'u1', (4,)), ('rotation', 'u1', (4,))]))
    if not np.array_equal(readback['position'], xyz) or not np.array_equal(readback['rgba'][:, :3], rgb):
        raise ValueError('Gaussian binary changed source positions or RGB.')
    if source.stat().st_size < 1 or hashlib.sha256(source.read_bytes()).hexdigest() != original_hash:
        raise ValueError('Source point cloud changed.')
    manifest = {
        'version': 1, 'representation': 'untrained-gaussian-initialization',
        'inputSha256': original_hash, 'sourcePointCount': len(xyz), 'gaussianCount': len(xyz),
        'coordinateFrame': 'Original MoGe camera coordinates; unchanged XYZ and estimated source depth units.',
        'alignment': 'Apply the separately recorded MoGe-to-Blender-to-Three transform in the viewer. No new fit.',
        'colors': 'Original 8-bit sRGB; SH0=(RGB/255-0.5)/0.28209479177387814.',
        'method': {'neighbors': k, 'scale': 'mean k-nearest-neighbor distance; isotropic',
                   'maximumSigmaSourceUnits': max_sigma, 'opacity': alpha, 'rotation': 'identity WXYZ',
                   'optimization': False, 'training': False, 'inferenceCalls': 0},
        'scaleStatistics': statistics,
        'outputs': {'gaussianPly': {'file': 'gaussians.ply', 'properties': properties},
                    'full': {'file': 'cloud.splat', 'count': len(xyz), 'bytesPerGaussian': 32},
                    'mobile': {'file': 'cloud-mobile.splat', 'count': count, 'seed': 20261126,
                               'sampling': 'Uniform without replacement, indices sorted; local scale recomputed.',
                               'scaleStatistics': mobile_statistics, 'bytesPerGaussian': 32}},
        'upstream': {'repository': 'https://github.com/pardesline/pardesline',
                     'commit': 'cdbb89f1754fd4976cf5cb418449f5249775b6e5',
                     'script': 'skills/gaussian-splatting/scripts/points_to_gaussians.py',
                     'license': 'Apache-2.0',
                     'documentation': 'https://pardesline.github.io/pardesline/latest/how-to/convert-a-point-cloud-to-gaussian-splats-in-python/'},
        'limits': ['This is a soft visualization of the existing single-photo depth cloud, not optimized multi-view 3DGS.',
                   'No unseen surfaces or additional camera poses were recovered.',
                   'Sparse points, depth uncertainty and alignment errors remain visible.',
                   'Sigma cap limits large point footprints at depth discontinuities; it does not repair geometry.'],
        'sourcePreserved': True, 'browserVisuallyChecked': False,
        'elapsedSeconds': round(time.monotonic()-began, 3)}
    for item in manifest['outputs'].values():
        target = job/item['file']; item['bytes'] = target.stat().st_size
        item['sha256'] = hashlib.sha256(target.read_bytes()).hexdigest()
    (job/'conversion.json').write_text(json.dumps(manifest, indent=2), encoding='utf-8')
    print('ARKBOT_SPLATS_READY:'+json.dumps({'points': len(xyz), 'mobilePoints': count,
                                            'seconds': manifest['elapsedSeconds']}))
    return manifest
