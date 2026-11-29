"""Fixed application-owned GLB verification, executed only through Blender MCP."""
import bpy, pathlib, json, math
from mathutils import Vector

def render_showcase_roundtrip(job_dir):
    job=pathlib.Path(job_dir)
    metadata=json.loads((job/'metadata.json').read_text())
    with bpy.data.libraries.load(str(job/'scene.blend'),link=False) as (available,loaded):
        loaded.scenes=[name for name in available.scenes if name.startswith('ArkBot_Showcase_Clean')]
    original=loaded.scenes[0]
    scene=bpy.data.scenes.new('ArkBot_GLB_Roundtrip')
    scene.world=original.world
    for obj in original.objects:
        if obj.type=='LIGHT':scene.collection.objects.link(obj)
    bpy.context.window.scene=scene
    bpy.ops.import_scene.gltf(filepath=str(job/'model.glb'))
    if metadata['id']=='classroom' and not (job/'texture-optimization.json').exists():
        for image in bpy.data.images:
            width,height=image.size
            if max(width,height)>2048 and image.has_data:
                ratio=2048/max(width,height)
                image.scale(max(1,round(width*ratio)),max(1,round(height*ratio)))
                image.pack()
        bpy.ops.object.select_all(action='DESELECT')
        for obj in scene.objects:
            if obj.type=='MESH':obj.select_set(True)
        bpy.ops.export_scene.gltf(filepath=str(job/'model.glb'),export_format='GLB',use_selection=True,use_active_scene=True,export_cameras=False,export_lights=False,export_animations=False,export_extras=True,export_apply=True)
        (job/'texture-optimization.json').write_text(json.dumps({'maxTextureSize':2048,'appliedVia':'Blender MCP'}))
        for obj in list(scene.objects):
            if obj.type!='LIGHT':bpy.data.objects.remove(obj,do_unlink=True)
        bpy.ops.import_scene.gltf(filepath=str(job/'model.glb'))
    camera=bpy.data.objects.new('RoundtripCamera',original.camera.data.copy())
    scene.collection.objects.link(camera);scene.camera=camera
    def zup(v):return Vector((v[0],-v[2],v[1]))
    camera.location=zup(metadata['camera']['position'])
    camera.rotation_euler=(zup(metadata['camera']['target'])-camera.location).to_track_quat('-Z','Y').to_euler()
    camera.data.dof.use_dof=False
    scene.render.engine='CYCLES';scene.cycles.device='CPU';scene.cycles.samples=16;scene.cycles.use_denoising=True;scene.cycles.max_bounces=5
    scene.render.threads_mode='FIXED';scene.render.threads=8
    scene.render.resolution_x=1200;scene.render.resolution_y=800;scene.render.resolution_percentage=100
    scene.render.use_compositing=False;scene.render.use_sequencer=False
    scene.render.image_settings.file_format='PNG';scene.render.filepath=str(job/'preview-roundtrip.png')
    scene.view_settings.view_transform='AgX'
    bpy.ops.render.render(write_still=True)
    (job/'roundtrip-evidence.json').write_text(json.dumps({'geometrySource':'Reimported final model.glb','camera':metadata['camera'],'lighting':'Authored source lights and world; browser lighting can differ','renderer':'Blender Cycles 16 samples','width':1200,'height':800},indent=2))
    print('SHOWCASE_ROUNDTRIP_READY',flush=True)
