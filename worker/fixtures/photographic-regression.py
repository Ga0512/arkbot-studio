"""Isolated before/after lighting check; run with Blender --background."""
import bpy,json,pathlib,runpy,shutil,time,math,struct
from mathutils import Vector
HERE=pathlib.Path(__file__).parent
OUT=HERE/'photographic-output';OUT.mkdir(exist_ok=True)
shutil.copyfile(HERE/'testspec.json',OUT/'spec.json')
report={}
for label in ('before','after'):
    start=time.monotonic()
    runpy.run_path(str(HERE.parent/'scene-builder.py'),init_globals={'JOB_DIR':str(OUT),'MODE':'build'})
    scene=bpy.context.scene
    if label=='before':
        # Reproduce the previous presentation only, with identical geometry.
        for obj in list(scene.objects):
            if obj.type=='LIGHT':bpy.data.objects.remove(obj,do_unlink=True)
        spec=json.loads((OUT/'spec.json').read_text(encoding='utf-8'))
        def legacy_light(pos,target,power,size):
            data=bpy.data.lights.new('Legacy soft light','AREA');data.energy=power;data.shape='DISK';data.size=size
            obj=bpy.data.objects.new(data.name,data);scene.collection.objects.link(obj);obj.location=pos
            obj.rotation_euler=(Vector(target)-Vector(pos)).to_track_quat('-Z','Y').to_euler()
        for r in spec['rooms']:
            p=r['polygon'];cx=sum(v[0] for v in p)/len(p);cy=-sum(v[1] for v in p)/len(p)
            area=abs(sum(p[i][0]*p[(i+1)%len(p)][1]-p[(i+1)%len(p)][0]*p[i][1] for i in range(len(p))))/2
            legacy_light((cx,cy,r['height']-.12),(cx,cy,0),max(70,min(450,area*13)),max(1,min(5,math.sqrt(area)*.65)))
        target=spec['camera']['target'];target=(target[0],-target[2],target[1])
        legacy_light(scene.camera.location+Vector((0,0,.4)),target,85,3)
        scene.world.node_tree.nodes['Background'].inputs['Color'].default_value=(.65,.70,.78,1)
        scene.world.node_tree.nodes['Background'].inputs['Strength'].default_value=.20
        scene.cycles.samples=16;scene.cycles.max_bounces=5;scene.cycles.use_adaptive_sampling=False
    scene.render.resolution_x=720;scene.render.resolution_y=480
    scene.render.filepath=str(OUT/(label+'.png'))
    bpy.ops.render.render(write_still=True)
    report[label]={'seconds':round(time.monotonic()-start,2),'samples':scene.cycles.samples,'lights':len([o for o in scene.objects if o.type=='LIGHT'])}
assert any(o.name.startswith('Window daylight') for o in bpy.context.scene.objects)
assert bpy.context.scene.camera.name=='ReferenceCamera'
raw=(OUT/'model.glb').read_bytes();doc=json.loads(raw[20:20+struct.unpack_from('<I',raw,12)[0]])
windows=doc['scenes'][0]['extras']['roomstageLighting']['windows']
assert len(windows)==1 and abs(sum(v*v for v in windows[0]['normal'])-1)<1e-5
(OUT/'validation.json').write_text(json.dumps(report,indent=2),encoding='utf-8')
print('PHOTOGRAPHIC_REGRESSION_PASSED',json.dumps(report))
