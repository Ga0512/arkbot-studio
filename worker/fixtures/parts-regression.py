"""Fixed-code custom parts regression; run in a separate Blender background."""
import bpy,json,pathlib,runpy,copy,math,struct
from mathutils import Vector
HERE=pathlib.Path(__file__).parent;OUT=HERE/'parts-output';OUT.mkdir(exist_ok=True)
BUILDER=HERE.parent/'scene-builder.py'
spec=json.loads((HERE/'testspec.json').read_text(encoding='utf-8'))
spec['objects']=[o for o in spec['objects'] if o['type'] in ('sofa','table','rug','curtain')]
for obj in spec['objects']:obj['parts']=[]
def build(s):
    (OUT/'spec.json').write_text(json.dumps(s),encoding='utf-8')
    runpy.run_path(str(BUILDER),init_globals={'JOB_DIR':str(OUT),'MODE':'build'})
def render(name):
    scene=bpy.context.scene;scene.render.resolution_x=720;scene.render.resolution_y=480
    scene.render.filepath=str(OUT/(name+'.png'));bpy.ops.render.render(write_still=True)
build(spec)
assert not any(o.get('customParts') for o in bpy.context.scene.objects)
render('before')
def p(id,shape,pos,size,mat,bevel=.025,rot=(0,0,0)):
    return dict(id=id,shape=shape,position=list(pos),size=list(size),rotation=list(rot),material=mat,bevel=bevel)
for obj in spec['objects']:
    w,h,d=obj['size'];m=obj['material'];s=obj['secondaryMaterial']
    if obj['type']=='sofa':
        obj['parts']=[p('seat','roundedBox',(0,-h*.08,-d*.04),(w*.85,h*.27,d*.85),m,.12),p('continuous-back','roundedBox',(0,h*.22,-d*.37),(w*.92,h*.48,d*.22),m,.14)]
        for side in (-1,1):
            obj['parts'].append(p('arm-'+str(side),'roundedBox',(side*w*.46,h*.04,0),(w*.09,h*.55,d*.96),m,.11))
            for depth in (-1,1):obj['parts'].append(p('leg-'+str(side)+'-'+str(depth),'rod',(side*w*.38,-h*.40,depth*d*.32),(.045,h*.22,.045),s,.008,(depth*.14,0,-side*.18)))
        obj['parts'].append(p('loose-cushion','cushion',(-w*.24,h*.18,0),(w*.3,h*.34,d*.18),m,.01,(-.2,.1,0)))
    elif obj['type']=='table':
        obj['parts']=[p('top','cylinder',(0,h*.40,0),(w,h*.12,d),s,.018)]
        for i in range(4):
            a=i*math.tau/4+math.pi/4
            obj['parts'].append(p('leg-'+str(i),'rod',(math.cos(a)*w*.28,-h*.06,math.sin(a)*d*.28),(.025,h*.82,.025),'black',.004,(math.sin(a)*.14,0,-math.cos(a)*.14)))
build(spec)
for obj in spec['objects']:
    if not obj.get('parts'):continue
    group=bpy.data.objects[obj['id']]
    assert len(group.children)==len(obj['parts'])
    pts=[c.matrix_basis@v.co for c in group.children for v in c.data.vertices]
    lo=Vector([min(v[i] for v in pts) for i in range(3)]);hi=Vector([max(v[i] for v in pts) for i in range(3)])
    expected=Vector((obj['size'][0],obj['size'][2],obj['size'][1]))
    assert ((hi-lo)-expected).length<.0001 and (hi+lo).length<.0001
render('after')
raw=(OUT/'model.glb').read_bytes();doc=json.loads(raw[20:20+struct.unpack_from('<I',raw,12)[0]])
assert any(n.get('extras',{}).get('customParts') for n in doc['nodes'])
# Explicit texture family wins over role: floor-as-wood, fabric-as-none.
comparison_spec=copy.deepcopy(spec)
wood=next(m for m in spec['materials'] if m['id']=='oak');wood['role']='floor'
plain=next(m for m in spec['materials'] if m['id']=='linen');plain['texture']='none'
build(spec)
assert bpy.data.materials['oak'].get('textureSource') and bpy.data.materials['oak']['surfaceRole']=='floor'
assert not any(n.type=='TEX_IMAGE' for n in bpy.data.materials['linen'].node_tree.nodes)
bad=copy.deepcopy(spec);custom=next(o for o in bad['objects'] if o.get('parts'));custom['parts'][0]['position'][0]=float('nan')
try:build(bad)
except ValueError:pass
else:raise AssertionError('Nonfinite part accepted')
bad=copy.deepcopy(spec);custom=next(o for o in bad['objects'] if o.get('parts'));custom['parts']*=49
try:build(bad)
except ValueError:pass
else:raise AssertionError('Part limit accepted')
build(comparison_spec)  # Keep exported model/spec consistent with after.png.
runpy.run_path(str(BUILDER),init_globals={'JOB_DIR':str(OUT),'MODE':'build','REFERENCE_ASPECT':.75})
assert (bpy.context.scene.render.resolution_x,bpy.context.scene.render.resolution_y)==(600,800)
assert bpy.context.scene.camera.data.sensor_fit=='VERTICAL'
(OUT/'validation.json').write_text(json.dumps({'passed':True,'checks':['replacement','centered dimensions','rotation','GLB extras','texture family','none','nonfinite rejection','part count rejection']}),encoding='utf-8')
print('PARTS_REGRESSION_PASSED')
