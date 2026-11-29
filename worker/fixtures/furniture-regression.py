"""Independent Blender background regression; never connects to live workers.
Run: blender --background --factory-startup --python furniture-regression.py
"""
import bpy,json,pathlib,runpy,math
from mathutils import Vector
HERE=pathlib.Path(__file__).parent
OUT=HERE/'furniture-output';OUT.mkdir(exist_ok=True)
variants={'sofa':['straight','chaise-left','chaise-right','sectional-left','sectional-right','curved','modular'],'bed':['upholstered','platform','tufted'],'table':['rectangular','round','oval','nesting'],'chair':['dining','armchair','lounge'],'cabinet':['sideboard','media','kitchen','wardrobe'],'lamp':['floor','pendant','globe']}
dimensions={'sofa':[2.7,1.0,1.7],'bed':[2.1,1.25,2.4],'table':[1.8,.7,1.1],'chair':[.85,1.1,.95],'cabinet':[2,1.3,.55],'lamp':[.65,1.65,.65]}
objects=[]
for typ,choices in variants.items():
 for variant in choices:
  i=len(objects);size=dimensions[typ];pos=[(i%6)*3.6-9,size[1]/2,-(i//6)*3.6-2]
  objects.append({'id':'sample_'+typ+'_'+variant,'name':typ+' / '+variant,'type':typ,'position':pos,'size':size,'rotation':0,'material':'cloth' if typ in ('sofa','bed','chair') else 'oak','secondaryMaterial':'oak' if typ in ('sofa','bed','chair') else 'dark','seats':3,'pillows':['#466650','#B35F43'] if typ in ('sofa','bed') else [],'style':'plain','variant':variant})
for typ in ['sofa','bed','table','chair','cabinet','tv','rug','plant','curtain','box','lamp']:
 objects.append({'id':'tiny_'+typ,'name':'2 cm '+typ,'type':typ,'position':[0,.01,-18],'size':[.02,.02,.02],'rotation':.3,'material':'cloth','secondaryMaterial':'oak','seats':2,'pillows':['#466650'],'style':'plain'})
spec={'title':'Furniture family regression','notes':[],'materials':[
 {'id':'cloth','label':'Linho','color':'#C4B9A4','roughness':.9,'role':'fabric','texture':'fabric'},
 {'id':'oak','label':'Carvalho','color':'#A77C50','roughness':.65,'role':'wood','texture':'wood'},
 {'id':'dark','label':'Grafite','color':'#2B3434','roughness':.6,'role':'metal','texture':'none'},
 {'id':'ground','label':'Piso','color':'#C9CDC7','roughness':.9,'role':'floor','texture':'none'}],
 'rooms':[{'id':'room','name':'Showroom','polygon':[[-12,1],[12,1],[12,-20],[-12,-20]],'height':8,'floorMaterial':'ground','wallMaterial':'ground'}],
 'walls':[],'objects':objects,'camera':{'position':[12,20,12],'target':[0,0,-7],'fov':55}}
(OUT/'spec.json').write_text(json.dumps(spec),encoding='utf8')
runpy.run_path(str(HERE.parent/'scene-builder.py'),init_globals={'JOB_DIR':str(OUT),'MODE':'build'})
bpy.context.view_layer.update()
report=[]
for item in objects:
 g=bpy.data.objects[item['id']]
 pts=[g.matrix_world.inverted()@c.matrix_world@Vector(p) for c in g.children if c.type=='MESH' for p in c.bound_box]
 lo=[min(p[i] for p in pts) for i in range(3)];hi=[max(p[i] for p in pts) for i in range(3)]
 expected=[item['size'][0],item['size'][2],item['size'][1]]
 tolerance=max(.00001,max(expected)*.001) # evaluated bevel bounds: <=0.1%
 for axis in range(3):
  assert abs(hi[axis]-lo[axis]-expected[axis])<tolerance,(item['id'],'extent',lo,hi)
  assert abs(hi[axis]+lo[axis])<tolerance,(item['id'],'pivot',lo,hi)
 assert list(g['dimensions'])==item['size']
 assert g['variant']!='default' or item['type'] not in variants
 report.append({'id':item['id'],'variant':g['variant'],'parts':len(g.children),'centered':True,'dimensionsVerified':True})
raw=(OUT/'model.glb').read_bytes();length=int.from_bytes(raw[12:16],'little');doc=json.loads(raw[20:20+length])
for item in objects:
 node=next(n for n in doc['nodes'] if n.get('name')==item['id'])
 assert node['extras']['dimensions']==item['size']
 assert node['extras']['variant']==bpy.data.objects[item['id']]['variant']
assert all('TEXCOORD_0' in p['attributes'] for m in doc['meshes'] for p in m['primitives'])
assert sum('normalTexture' in m for m in doc['materials'])>=2
assert sum('metallicRoughnessTexture' in m.get('pbrMetallicRoughness',{}) for m in doc['materials'])>=2
assert all('baseColorFactor' in m['pbrMetallicRoughness'] for m in doc['materials'])
assert any(m.get('extras',{}).get('surfaceRole')=='accentGreen' for m in doc['materials'])
assert any(m.get('extras',{}).get('surfaceRole')=='accentTerra' for m in doc['materials'])
assert any(c['name']=='ReferenceCamera' for c in doc['cameras'])
# Comparison images are fixture-only, after the production artifacts export.
for o in bpy.data.objects:
 if o.get('kind')=='ceiling' or o.name.startswith('tiny_'):
  o.hide_render=True
  for child in o.children_recursive:child.hide_render=True
for item in objects[:24]:
 bpy.ops.object.text_add(location=(item['position'][0]-1.25,-item['position'][2]-.95,.03))
 o=bpy.context.object;o.data.body=item['variant'];o.data.size=.17;o.data.extrude=.001
sc=bpy.context.scene;sc.render.resolution_x=1400;sc.render.resolution_y=1000;sc.cycles.samples=20
sc.world.node_tree.nodes['Background'].inputs['Strength'].default_value=.65
for lamp in bpy.data.objects:
 if lamp.type=='LIGHT':lamp.data.energy*=3
sc.render.filepath=str(OUT/'comparison.png');bpy.ops.render.render(write_still=True)
# Dedicated sofa plate makes handedness/chaise/sectional silhouettes inspectable.
for o in bpy.data.objects:
 if o.get('editable') and o.get('objectType') and o.get('objectType')!='sofa':
  o.hide_render=True
  for child in o.children_recursive:child.hide_render=True
cam=sc.camera;cam.location=(10,-6,13);target=Vector((0,3.4,.4));cam.rotation_euler=(target-cam.location).to_track_quat('-Z','Y').to_euler();cam.data.lens=23
sc.render.filepath=str(OUT/'sofa-comparison.png');bpy.ops.render.render(write_still=True)
(OUT/'validation.json').write_text(json.dumps({'passed':True,'variants':24,'tinyTypes':11,'glbBytes':len(raw),'pbrNormalMaterials':sum('normalTexture' in m for m in doc['materials']),'objects':report},indent=2),encoding='utf8')
print('FURNITURE_REGRESSION_PASSED')
