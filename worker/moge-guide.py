"""Read app-staged cloud MoGe output. No inference or network; run via Blender MCP.

Each photo has an INDEPENDENT camera frame. Never merge frames without alignment.
sample_uv uses normalized photo coordinates (top-left origin), returning estimated
camera-space metres. Guides are disposable references, never final room meshes.
"""
import json
import math
from pathlib import Path
import numpy as np

ROOT = Path(__file__).resolve().parent
MANIFEST = json.loads((ROOT / 'moge' / 'manifest.json').read_text(encoding='utf-8'))


def _record(kind, entry):
    target = ROOT / 'moge' / 'usage.json'
    audit = json.loads(target.read_text(encoding='utf-8')) if target.exists() else {'loads': [], 'samples': []}
    audit[kind].append(entry)
    audit[kind] = audit[kind][-200:]
    target.write_text(json.dumps(audit), encoding='utf-8')


def view(reference_index):
    return next(v for v in MANIFEST['views'] if v['referenceIndex'] == reference_index)


def points(reference_index):
    record = view(reference_index)
    source = Path(record['ply']).resolve()
    if not source.is_relative_to(ROOT / 'moge'):
        raise ValueError('Guide must belong to this job')
    data = source.read_bytes()
    end = data.index(b'end_header\n') + 11
    header = data[:end].decode('ascii')
    types = {'float': '<f4', 'float32': '<f4', 'uchar': 'u1', 'uint8': 'u1'}
    fields = []
    for line in header.splitlines():
        if line.startswith('property '):
            _, kind, name = line.split()
            fields.append((name, types[kind]))
    vertices = np.frombuffer(data, dtype=np.dtype(fields), offset=end, count=record['points'])
    xyz = np.column_stack([vertices[k] for k in ('x', 'y', 'z')])
    return xyz, vertices


def sample_uv(reference_index, u, v, radius=0.012):
    """Median observed 3D patch; None means missing/occluded, never invent it."""
    if not (0 <= u <= 1 and 0 <= v <= 1 and 0 < radius <= .1):
        raise ValueError('Expected normalized photograph coordinates')
    record = view(reference_index)
    xyz, _ = points(reference_index)
    depth = -xyz[:, 2]
    uv = np.column_stack([
        .5 + xyz[:, 0] / np.maximum(depth, 1e-6) / (2 * math.tan(math.radians(record['horizontalFov'] / 2))),
        .5 - xyz[:, 1] / np.maximum(depth, 1e-6) / (2 * math.tan(math.radians(record['verticalFov'] / 2))),
    ])
    selected = xyz[(depth > 0) & np.isfinite(xyz).all(axis=1) & (np.linalg.norm(uv - (u, v), axis=1) <= radius)]
    if not len(selected):
        return None
    result = {'camera_xyz': np.median(selected, axis=0).tolist(), 'samples': len(selected), 'units': 'estimated-metres'}
    _record('samples', {'referenceIndex': reference_index, 'uv': [u, v], **result})
    return result


def load(reference_index, max_points=60000):
    """Viewport guide and matched camera under a movable parent. Exclude from export.

Default map camera (x right,y up,z backward) -> Blender (x,-z,y).
Move/rotate/scale the returned parent to place it on the room floor. Transform
the guide camera with it. Other photos require their OWN verified alignment.
"""
    import bpy
    from mathutils import Matrix
    if not 100 <= max_points <= 100000:
        raise ValueError('Bound display point count')
    xyz, _ = points(reference_index)
    xyz = xyz[::max(1, math.ceil(len(xyz) / max_points))]
    record = view(reference_index)
    collection = bpy.data.collections.new('MOGE_REFERENCE_ONLY_' + str(reference_index))
    bpy.context.scene.collection.children.link(collection)
    collection.hide_render = True
    parent = bpy.data.objects.new('MOGE_REFERENCE_FRAME_' + str(reference_index), None)
    collection.objects.link(parent)
    parent.matrix_world = Matrix(((1,0,0,0),(0,0,-1,0),(0,1,0,0),(0,0,0,1)))
    mesh = bpy.data.meshes.new('MOGE_GUIDE_POINTS')
    mesh.from_pydata(xyz.tolist(), [], [])
    guide = bpy.data.objects.new('MOGE_NOT_FOR_EXPORT', mesh)
    collection.objects.link(guide)
    guide.parent = parent
    guide.hide_render = True
    guide.display_type = 'WIRE'
    camera_data = bpy.data.cameras.new('MOGE_ESTIMATED_CAMERA')
    camera_data.sensor_fit = 'HORIZONTAL'
    camera_data.angle = math.radians(record['horizontalFov'])
    camera = bpy.data.objects.new('MOGE_ESTIMATED_CAMERA', camera_data)
    collection.objects.link(camera)
    camera.parent = parent
    for obj in (parent, guide, camera):
        obj['moge_reference_only'] = True
    _record('loads', reference_index)
    return {'parent': parent, 'guide': guide, 'camera': camera, 'collection': collection}


def keep_camera(camera):
    """Retain a fitted camera outside the guide collection before cleanup."""
    import bpy
    world = camera.matrix_world.copy()
    kept = camera.copy()
    kept.data = camera.data.copy()
    kept.parent = None
    kept.matrix_world = world
    kept.name = 'ReferenceCamera'
    if 'moge_reference_only' in kept:
        del kept['moge_reference_only']
    bpy.context.scene.collection.objects.link(kept)
    return kept


def remove_guides():
    """Call before saving/exporting the delivered editable scene."""
    import bpy
    for obj in list(bpy.data.objects):
        if obj.get('moge_reference_only'):
            bpy.data.objects.remove(obj, do_unlink=True)
    for collection in list(bpy.data.collections):
        if collection.name.startswith('MOGE_REFERENCE_ONLY_'):
            bpy.data.collections.remove(collection)
