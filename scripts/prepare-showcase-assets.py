"""Fixed imported-demo preparation, run only through a dedicated Blender MCP.
No reconstruction, external network access or model call is performed here.
"""
import bpy, pathlib, json, math, time
from mathutils import Vector, Matrix

def prepare_showcase(job_dir, scene_id):
    job=pathlib.Path(job_dir).resolve(); sources=sorted((job/'source').rglob('*.blend'))
    if not sources: raise RuntimeError('Extract the verified source archive first.')
    source=next((p for p in sources if p.name=='classroom.blend'),sources[0]); began=time.time()
    with bpy.data.libraries.load(str(source),link=False) as (available,loaded): loaded.scenes=available.scenes
    scenes=[s for s in loaded.scenes if s]
    original=max(scenes,key=lambda s: ('day' in s.name.lower(),bool(s.camera),sum(o.type=='MESH' for o in s.objects)))
    scene=bpy.data.scenes.new('ArkBot_Showcase_Clean')
    for obj in original.objects:scene.collection.objects.link(obj)
    scene.camera=original.camera;scene.world=original.world
    bpy.context.window.scene=scene;bpy.context.view_layer.update()
    if not scene.camera:
        cameras=[o for o in scene.objects if o.type=='CAMERA']
        if not cameras: raise RuntimeError('Source has no authored camera; inspect before choosing one.')
        scene.camera=cameras[0]
    bpy.ops.file.find_missing_files(directory=str(source.parent))
    # The official classroom uses collection instances for its authored furniture.
    # Realize these through Blender so delivery contains the complete room.
    for iteration in range(4):
        instances=[o for o in scene.objects if o.instance_type=='COLLECTION' and o.instance_collection and not o.hide_render]
        if not instances: break
        bpy.ops.object.select_all(action='DESELECT')
        for obj in instances:obj.select_set(True)
        bpy.context.view_layer.objects.active=instances[0]
        bpy.ops.object.duplicates_make_real(use_base_parent=True,use_hierarchy=True)
        for obj in instances:obj.instance_type='NONE'
    mesh=[o for o in scene.objects if o.type=='MESH' and not o.hide_render and o.name!='tree_scatter_plane']
    image_state=[{'name':i.name,'path':bpy.path.abspath(i.filepath),'packed':bool(i.packed_file),'size':list(i.size)} for i in bpy.data.images if i.source=='FILE']
    # Older Cycles demos may predate glTF's Principled material support. Reuse
    # supplied diffuse/image data in explicit Principled materials for delivery.
    converted=[]
    for material in bpy.data.materials:
        if not material.use_nodes: continue
        nodes=material.node_tree.nodes
        if any(n.type=='BSDF_PRINCIPLED' for n in nodes): continue
        diffuse=next((n for n in nodes if n.type in ['BSDF_DIFFUSE','BSDF_GLOSSY','BSDF_GLASS']),None)
        if not diffuse: continue
        output=next((n for n in nodes if n.type=='OUTPUT_MATERIAL'),None)
        if not output: continue
        p=nodes.new('ShaderNodeBsdfPrincipled');p.inputs['Roughness'].default_value=.55
        color=diffuse.inputs.get('Color')
        if color:
            p.inputs['Base Color'].default_value=color.default_value
            if color.is_linked: material.node_tree.links.new(color.links[0].from_socket,p.inputs['Base Color'])
        if diffuse.type=='BSDF_GLASS':p.inputs['Transmission Weight'].default_value=.85;p.inputs['Roughness'].default_value=.05
        material.node_tree.links.new(p.outputs['BSDF'],output.inputs['Surface']);converted.append(material.name)
    for image in bpy.data.images:
        if image.source=='FILE' and image.has_data:
            try:image.pack()
            except:pass
    bpy.ops.object.select_all(action='DESELECT')
    for o in mesh:o.select_set(True)
    bpy.context.view_layer.objects.active=mesh[0]
    bpy.ops.export_scene.gltf(filepath=str(job/'model.glb'),export_format='GLB',use_selection=True,use_active_scene=True,export_cameras=False,export_lights=False,export_animations=False,export_extras=True,export_apply=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(job/'scene.blend'))
    # Render the same glTF-compatible material setup, using the authored camera.
    scene.render.engine='CYCLES';scene.cycles.device='CPU';scene.cycles.samples=24;scene.cycles.use_denoising=True;scene.cycles.max_bounces=5
    scene.render.threads_mode='FIXED';scene.render.threads=8
    scene.render.resolution_x=1200;scene.render.resolution_y=800;scene.render.resolution_percentage=100
    scene.render.image_settings.file_format='PNG';scene.render.film_transparent=False;scene.render.filepath=str(job/'preview.png')
    scene.render.use_compositing=False;scene.render.use_sequencer=False
    camera=scene.camera
    def authored_world(o):
        rotation=o.rotation_quaternion if o.rotation_mode=='QUATERNION' else o.rotation_euler.to_quaternion()
        local=Matrix.LocRotScale(o.location,rotation,o.scale)
        return authored_world(o.parent)@o.matrix_parent_inverse@local if o.parent else local
    camera_matrix=authored_world(camera);position=camera_matrix.translation
    target=position+(camera_matrix.to_quaternion()@Vector((0,0,-1)))*3
    def three(v):return[round(v.x,5),round(v.z,5),round(-v.y,5)]
    metadata={'id':scene_id,'sourceKind':'library','sourceBlend':source.name,'editableObjects':len(mesh),'camera':{'position':three(position),'target':three(target),'fov':math.degrees(camera.data.angle_y)},'convertedMaterials':converted,'sourceImages':image_state,'elapsedSeconds':round(time.time()-began,2),'previewRenderer':'Blender Cycles via MCP','browserVisuallyChecked':False,'notes':['Curated licensed source model, not an ArkBot AI reconstruction.','Source geometry is preserved; older materials are adapted for glTF compatibility.','Native lighting, HDRI background and particle systems may differ in the browser.']}
    (job/'metadata.json').write_text(json.dumps(metadata,indent=2),encoding='utf8')
    scene.view_settings.view_transform='AgX'
    bpy.ops.render.render(write_still=True)
    metadata['elapsedSeconds']=round(time.time()-began,2)
    (job/'metadata.json').write_text(json.dumps(metadata,indent=2),encoding='utf8')
    print('SHOWCASE_READY',scene_id,json.dumps({'objects':len(mesh),'seconds':metadata['elapsedSeconds']}),flush=True)
