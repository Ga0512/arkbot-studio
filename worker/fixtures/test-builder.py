"""Run with Blender background to exercise the trusted builder contract."""
import pathlib,json,runpy,math
HERE=pathlib.Path(__file__).parent
OUT=HERE/'builder-output';OUT.mkdir(exist_ok=True)
spec={
 'title':'Builder contract fixture — all furniture types',
 'notes':['Synthetic validation scene, not a customer reconstruction.'],
 'materials':[
  {'id':'wall','label':'Parede','color':'#C9C6BB','roughness':.85,'role':'wall','texture':'plaster'},
  {'id':'oak','label':'Madeira','color':'#99714C','roughness':.6,'role':'wood','texture':'wood'},
  {'id':'linen','label':'Linho','color':'#CAC3B4','roughness':.9,'role':'fabric','texture':'fabric'},
  {'id':'green','label':'Verde','color':'#46624C','roughness':.9,'role':'accentGreen','texture':'none'},
  {'id':'black','label':'Grafite','color':'#151A1C','roughness':.25,'role':'decor','texture':'none'},
  {'id':'white','label':'Branco','color':'#E4E1D9','roughness':.8,'role':'curtain','texture':'none'}
 ],
 'rooms':[{'id':'room','name':'Sala de teste','polygon':[[-4,0],[4,0],[4,-8],[-4,-8]],'height':3.1,'floorMaterial':'oak','wallMaterial':'wall'}],
 'walls':[
  {'id':'rear_wall','start':[-4,-8],'end':[4,-8],'height':3.1,'thickness':.15,'material':'wall','openings':[{'type':'window','offset':2,'width':3,'height':1.6,'bottom':.9}]},
  {'id':'left_wall','start':[-4,0],'end':[-4,-8],'height':3.1,'thickness':.15,'material':'wall','openings':[{'type':'door','offset':.6,'width':1,'height':2.2,'bottom':0}]}
 ],
 'objects':[],
 'camera':{'position':[0,1.8,1.1],'target':[0,.95,-4.4],'fov':62}
}
items=[
 ('sofa',[-1.5,.55,-4],[2.5,1.1,1.05],'linen','oak','straight',3,['#496953','#B25B42']),
 ('bed',[2.1,.7,-6],[1.8,1.4,2.25],'linen','oak','straight',2,['#B25B42']),
 ('table',[-1.2,.32,-2.3],[1.15,.64,1.0],'oak','black','round',1,[]),
 ('chair',[.6,.5,-3],[.65,1,.65],'green','oak','rounded',1,[]),
 ('cabinet',[-2.6,.42,-7.5],[2.2,.84,.55],'white','oak','plain',3,[]),
 ('tv',[-2.6,1.45,-7.6],[1.45,.85,.07],'black','oak','plain',1,[]),
 ('rug',[-1.3,.0025,-3.0],[3,.005,2.8],'linen','linen','plain',1,[]),
 ('plant',[3.2,.75,-2.6],[.8,1.5,.8],'green','oak','round',1,[]),
 ('curtain',[-.5,1.65,-7.85],[2.9,2.8,.14],'white','white','plain',1,[]),
 ('box',[-1.2,.74,-2.3],[.36,.20,.25],'white','oak','plain',1,[]),
 ('lamp',[-3.3,.9,-4.8],[.50,1.8,.50],'white','black','round',1,[])
]
for typ,pos,size,main,secondary,style,seats,pillows in items:
 spec['objects'].append({'id':'test_'+typ,'name':'Test '+typ,'type':typ,'position':pos,'size':size,'rotation':0,'material':main,'secondaryMaterial':secondary,'style':style,'seats':seats,'pillows':pillows})
text=json.dumps(spec,ensure_ascii=False,indent=2)
(HERE/'testspec.json').write_text(text,encoding='utf8')
(OUT/'spec.json').write_text(text,encoding='utf8')
builder=HERE.parent/'scene-builder.py'
runpy.run_path(str(builder),init_globals={'JOB_DIR':str(OUT),'MODE':'build'})
import bpy
from mathutils import Vector
# A ray through the rear opening must not hit a rear wall segment.
rear=bpy.data.objects['rear_wall']
assert len(rear.children)==4, len(rear.children)
assert bpy.context.scene.camera.name=='ReferenceCamera'
assert abs(bpy.context.scene.camera.location.y+spec['camera']['position'][2])<1e-5
assert bpy.data.objects['test_sofa']['editable']
assert len(bpy.data.objects['test_sofa'].children)>10
# Explicit accent colors must remain in GLB, not be dropped by a node graph.
blob=(OUT/'model.glb').read_bytes();length=int.from_bytes(blob[12:16],'little');gltf=json.loads(blob[20:20+length])
accents=[m for m in gltf['materials'] if '__pillow_' in m['name']]
assert len(accents)==3
assert all('baseColorFactor' in m['pbrMetallicRoughness'] for m in accents)
assert any(n.get('name')=='ReferenceCamera' and 'camera' in n for n in gltf['nodes'])
assert all('TEXCOORD_0' in p['attributes'] for m in gltf['meshes'] for p in m['primitives'])
runpy.run_path(str(builder),init_globals={'JOB_DIR':str(OUT),'MODE':'render'})
report={'passed':True,'furnitureTypes':len(items),'editableGroups':len([n for n in gltf['nodes'] if n.get('extras',{}).get('editable')]),'accentMaterials':len(accents),'rearOpeningSegments':len(rear.children),'glbBytes':len(blob),'preview':'preview.png'}
(OUT/'validation.json').write_text(json.dumps(report,indent=2),encoding='utf8')
print('BUILDER_VALIDATED '+json.dumps(report))
