"""Application-owned delivery operations, executed only through Blender MCP.

No room construction, AI inference, shell or network. Geometry and materials
remain authored by Astra; this module packages and measures the native scene.
"""
import bpy, json, math, pathlib, tempfile
from mathutils import Vector


def _reference_only(obj):
    while obj:
        if obj.get('moge_reference_only') or obj.name.upper().startswith('MOGE_'):
            return True
        obj = obj.parent
    return False


def _native():
    marked = [s for s in bpy.data.scenes if s.get('arkbot_native_room')]
    if len(marked) == 1:
        scene = marked[0]
    elif not marked and bpy.data.scenes.get('Scene'):
        scene = bpy.data.scenes['Scene']
    else:
        raise ValueError('Mark exactly one native scene with arkbot_native_room=True.')
    camera = scene.objects.get('ReferenceCamera')
    if not camera or camera.type != 'CAMERA' or camera.data.type != 'PERSP':
        raise ValueError('The native room requires a perspective ReferenceCamera.')
    bpy.context.window.scene = scene
    scene.camera = camera
    return scene, camera


def _safe_images(job):
    if bpy.data.libraries:
        raise ValueError('Linked libraries cannot enter room delivery.')
    for image in bpy.data.images:
        if image.source == 'FILE' and not image.packed_file:
            source = pathlib.Path(bpy.path.abspath(image.filepath)).resolve()
            if not source.is_relative_to(job):
                raise ValueError('An unpacked image is outside this private job.')


def _xyz(point):
    return [float(point.x), float(point.z), float(-point.y)]


def _camera(camera, scene):
    rotation = camera.matrix_world.to_quaternion()
    position = camera.matrix_world.translation
    forward, up = rotation @ Vector((0, 0, -1)), rotation @ Vector((0, 1, 0))
    width, height = scene.render.resolution_x, scene.render.resolution_y
    projection = camera.calc_matrix_camera(bpy.context.evaluated_depsgraph_get(), x=width, y=height,
        scale_x=scene.render.pixel_aspect_x, scale_y=scene.render.pixel_aspect_y)
    fx, fy = float(projection[0][0])*width/2, float(projection[1][1])*height/2
    if abs(fx-fy) > max(fx, fy)*.0001:
        raise ValueError('Non-square camera pixels need an explicit viewer calibration.')
    return {'name': camera.name, 'position': _xyz(position), 'target': _xyz(position+forward*4),
        'up': _xyz(up), 'fov': math.degrees(2*math.atan(1/float(projection[1][1]))),
        'intrinsics': {'imageSize': [width, height],
            'principalPoint': [(1-float(projection[0][2]))*width/2, (1+float(projection[1][2]))*height/2],
            'focalLengthPixels': (fx+fy)/2}}


def _bounds(scene):
    boxes = []
    for obj in scene.objects:
        if obj.type == 'MESH' and not _reference_only(obj):
            points = [obj.matrix_world @ Vector(p) for p in obj.bound_box]
            boxes.append((obj, Vector(tuple(min(p[i] for p in points) for i in range(3))),
                Vector(tuple(max(p[i] for p in points) for i in range(3)))))
    if not boxes:
        raise ValueError('The native scene has no room mesh.')
    low = Vector(tuple(min(b[1][i] for b in boxes) for i in range(3)))
    high = Vector(tuple(max(b[2][i] for b in boxes) for i in range(3)))
    return boxes, low, high


def _walking_cameras(scene, reference, boxes, low, high):
    floors = [hi.z for obj, lo, hi in boxes if 'floor' in obj.name.lower() and
        'lamp' not in obj.name.lower() and hi.z-lo.z < .3 and hi.x-lo.x > 1 and hi.y-lo.y > 1]
    floor = min(floors) if floors else low.z
    eye = min(floor+1.6, high.z-.25)
    obstacles = [(lo, hi) for obj, lo, hi in boxes if hi.z > floor+.35 and lo.z < eye-.15]
    def free(p):
        return low.x+.2 < p.x < high.x-.2 and low.y+.2 < p.y < high.y-.2 and not any(
            lo.x-.12 < p.x < hi.x+.12 and lo.y-.12 < p.y < hi.y+.12 for lo, hi in obstacles)
    points = []
    for name in ['WalkLeft', 'WalkRight', 'ArkBotWalkLeft', 'ArkBotWalkRight']:
        camera = scene.objects.get(name)
        if camera and camera.type == 'CAMERA' and free(camera.matrix_world.translation):
            if all((camera.matrix_world.translation-c.matrix_world.translation).length > .5 for c in points):
                points.append(camera)
        if len(points) == 2:
            return points
    candidates = [Vector((low.x+(high.x-low.x)*i/20, low.y+(high.y-low.y)*j/20, eye))
        for i in range(1, 20) for j in range(1, 20)]
    candidates = [p for p in candidates if free(p)]
    while len(points) < 2:
        if not candidates:
            raise ValueError('Two unobstructed interior walking viewpoints are required.')
        if points:
            position = max(candidates, key=lambda p: min((p-c.matrix_world.translation).length for c in points))
            if min((position-c.matrix_world.translation).length for c in points) < .5:
                raise ValueError('The walking viewpoints are not distinct.')
        else:
            position = min(candidates, key=lambda p: (p-reference.matrix_world.translation).length)
        camera = bpy.data.objects.new('ArkBotWalk'+('Left' if not points else 'Right'), bpy.data.cameras.new('ArkBotWalkingCamera'))
        scene.collection.objects.link(camera); camera.location = position
        target = (low+high)/2; target.z = floor+1
        camera.rotation_euler = (target-position).to_track_quat('-Z', 'Y').to_euler()
        camera.data.lens = 24; points.append(camera)
        candidates = [p for p in candidates if (p-position).length > .5]
    return points


def _settings(scene, width, height, samples):
    scene.render.engine = 'CYCLES'; scene.cycles.device = 'CPU'
    scene.render.threads_mode = 'FIXED'; scene.render.threads = 8
    scene.cycles.samples = samples; scene.cycles.use_denoising = True
    scene.render.resolution_x = width; scene.render.resolution_y = height; scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = 'PNG'


def deliver_room(job_path, phase, width=1200, samples=16, notes=None):
    job = pathlib.Path(job_path).resolve()
    if not job.is_dir() or phase not in {'prepare', 'structure', 'preview', 'walk-left', 'walk-right', 'roundtrip'}:
        raise ValueError('Invalid room delivery operation.')
    scene, reference = _native(); _safe_images(job)
    if phase == 'prepare':
        scene['arkbot_native_room'] = True
        height = round(width * scene.render.resolution_y / max(1, scene.render.resolution_x))
        if height < 300 or height > 4800:
            raise ValueError('Invalid source-camera aspect ratio.')
        _settings(scene, width, height, samples)
        boxes, low, high = _bounds(scene)
        walking = _walking_cameras(scene, reference, boxes, low, high)
        scene['arkbot_walk_cameras'] = json.dumps([c.name for c in walking])
        for obj in scene.objects:
            if _reference_only(obj): obj.hide_render = True
        bpy.context.view_layer.update()
        bpy.ops.file.pack_all()
        # Write only this Scene and its dependencies; validation scenes never enter the native file.
        bpy.data.libraries.write(str(job/'scene.blend'), {scene}, fake_user=True, compress=True)
        bpy.ops.wm.open_mainfile(filepath=str(job/'scene.blend'), load_ui=False, use_scripts=False)
        if len(bpy.data.scenes) != 1:
            raise ValueError('The native delivery file contains extra scenes.')
        scene, reference = _native(); _safe_images(job)
        boxes, low, high = _bounds(scene)
        # Axis conversion negates Y: reorder component minima/maxima explicitly.
        bounds = {'min': [low.x, low.z, -high.y], 'max': [high.x, high.z, -low.y]}
        data = {'bounds': bounds, 'camera': _camera(reference, scene),
            'editableObjects': [{'name': o.name, 'type': o.type, 'editable': True} for o in scene.objects if o.get('editable') and not _reference_only(o)],
            'notes': notes or ['Observed geometry follows supplied references. Hidden areas and scale are estimates.'],
            'delivery': {'engine': 'fixed-blender-mcp', 'nativeScene': scene.name, 'browserVisuallyChecked': False}}
        (job/'metadata.json').write_text(json.dumps(data, indent=2), encoding='utf-8')
        evidence = {'sourceCamera': data['camera'], 'walkingViews': [_camera(scene.objects[n], scene) for n in json.loads(scene['arkbot_walk_cameras'])],
            'deliveryEngine': 'fixed-blender-mcp', 'browserVisuallyChecked': False, 'limitations': ['Estimated scale; final appearance still requires visual review.']}
        (job/'delivery-evidence.json').write_text(json.dumps(evidence, indent=2), encoding='utf-8')
        for obj in bpy.context.view_layer.objects:
            obj.select_set(False)
        for obj in scene.objects:
            if obj.type in {'MESH', 'EMPTY', 'CURVE'} and not _reference_only(obj):
                obj.hide_select = False; obj.select_set(True)
        encoding = job/'encoding'; encoding.mkdir(exist_ok=True)
        original = tempfile.TemporaryDirectory
        class EncodingDirectory:
            def __init__(self, *args, **kwargs): self.name = str(encoding)
            def __enter__(self): return self.name
            def __exit__(self, *args): return False
            def cleanup(self): pass
        try:
            tempfile.TemporaryDirectory = EncodingDirectory
            bpy.ops.export_scene.gltf(filepath=str(job/'model.glb'), export_format='GLB', use_selection=True,
                use_active_scene=True, export_extras=True, export_apply=True, export_yup=True,
                export_cameras=False, export_lights=False)
        finally:
            tempfile.TemporaryDirectory = original
        print('ARKBOT_DELIVERY_READY:'+json.dumps({'phase': phase, 'bounds': bounds, 'camera': data['camera'], 'scene': scene.name}))
        return
    metadata = json.loads((job/'metadata.json').read_text(encoding='utf-8'))
    width, height = metadata['camera']['intrinsics']['imageSize']
    if phase in {'structure', 'preview', 'walk-left', 'walk-right'}:
        if phase in {'structure', 'preview'}: camera = reference
        else: camera = scene.objects[json.loads(scene['arkbot_walk_cameras'])[0 if phase == 'walk-left' else 1]]
        ratio = 1 if phase == 'preview' else min(1, 800/width)
        _settings(scene, round(width*ratio), round(height*ratio), samples if phase == 'preview' else min(8, samples))
        scene.camera = camera; scene.render.filepath = str(job/(phase+'.png'))
        neutral = None; overrides = [(layer, layer.material_override) for layer in scene.view_layers]
        if phase == 'structure':
            neutral = bpy.data.materials.new('ARKBOT_STRUCTURE_INSPECTION'); neutral.diffuse_color = (.55, .55, .55, 1)
            for layer, original in overrides: layer.material_override = neutral
        try: bpy.ops.render.render(write_still=True)
        finally:
            for layer, original in overrides: layer.material_override = original
            if neutral: bpy.data.materials.remove(neutral)
            scene.camera = reference; _settings(scene, width, height, samples)
    else:
        before = set(bpy.data.objects); before_scenes = set(bpy.data.scenes)
        rt = bpy.data.scenes.new('ARKBOT_DELIVERY_ROUNDTRIP')
        rt.world = scene.world
        for obj in scene.objects:
            if obj.type in {'CAMERA', 'LIGHT'}: rt.collection.objects.link(obj)
        rt.camera = reference; _settings(rt, width, height, samples)
        for key in ['view_transform', 'look', 'exposure', 'gamma']:
            setattr(rt.view_settings, key, getattr(scene.view_settings, key))
        try:
            bpy.context.window.scene = rt; bpy.ops.import_scene.gltf(filepath=str(job/'model.glb'))
            for obj in set(bpy.data.objects)-before:
                if obj.name not in rt.objects: rt.collection.objects.link(obj)
            bpy.context.window.scene = rt
            rt.render.filepath = str(job/'roundtrip.png'); bpy.ops.render.render(write_still=True)
        finally:
            bpy.context.window.scene = scene
            for obj in set(bpy.data.objects)-before: bpy.data.objects.remove(obj, do_unlink=True)
            for extra in set(bpy.data.scenes)-before_scenes: bpy.data.scenes.remove(extra)
    print('ARKBOT_DELIVERY_RENDER:'+phase)
