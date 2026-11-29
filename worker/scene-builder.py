"""Trusted SceneSpec -> editable Blender scene. No model-generated code runs.

Caller supplies absolute JOB_DIR, already approved by the local worker, and
MODE ('build' or 'render'). Only fixed output names under JOB_DIR are written.
Coordinates: SceneSpec is Three.js Y-up; Blender mapping is (x, -z, y).
Object position is bounding-box center; size is width/height/depth. Front is
Three +Z, Blender -Y. rotation is radians about Three Y / Blender Z.
"""
import bpy
import json
import math
import pathlib
import random
import struct
import tempfile
from mathutils import Vector, Matrix, Euler
from mathutils.geometry import tessellate_polygon

VARIANTS = {
    'sofa': ('straight','chaise-left','chaise-right','sectional-left','sectional-right','curved','modular'),
    'bed': ('upholstered','platform','tufted'),
    'table': ('rectangular','round','oval','nesting'),
    'chair': ('dining','armchair','lounge'),
    'cabinet': ('sideboard','media','kitchen','wardrobe'),
    'lamp': ('floor','pendant','globe'),
}
def resolved_variant(obj):
    kind=obj['type'];requested=obj.get('variant')
    if requested in VARIANTS.get(kind,()):return requested
    if kind=='sofa':return 'straight'
    if kind=='table':return 'round' if obj.get('style') in ('round','rounded') else 'rectangular'
    return {'bed':'upholstered','chair':'dining','cabinet':'sideboard','lamp':'floor'}.get(kind,'default')

# Fixed local assets only; optional override belongs to the trusted caller.
ASSETS=pathlib.Path(globals().get('BUILDER_ASSET_DIR',r'D:/Projects/interiorai/estate-studio/worker/assets'))

if 'JOB_DIR' not in globals():
    raise ValueError('The trusted caller must provide JOB_DIR.')
_provided = pathlib.Path(JOB_DIR)
if not _provided.is_absolute() or not _provided.is_dir():
    raise ValueError('JOB_DIR must be an existing absolute directory.')
JOB = _provided.resolve(strict=True)
if JOB == pathlib.Path(JOB.anchor):
    raise ValueError('JOB_DIR cannot be a filesystem root.')

def jobfile(name):
    # All callers use literal filenames below. Reject pre-existing symlinks.
    p = JOB / name
    if p.is_symlink() or p.resolve().parent != JOB:
        raise ValueError('Unsafe job output path.')
    return p

_temp=jobfile('_blender_tmp');_temp.mkdir(exist_ok=True)
tempfile.tempdir=str(_temp)
bpy.context.preferences.filepaths.temporary_directory=str(_temp)

MODE = globals().get('MODE', 'build')
if MODE not in ('build', 'render'):
    raise ValueError('Unsupported MODE.')
scene = bpy.context.scene
scene.render.image_settings.file_format = 'PNG'
scene.render.resolution_x = 800
scene.render.resolution_y = 533
scene.render.resolution_percentage = 100
scene.render.threads_mode = 'FIXED'
scene.render.threads = 8
scene.render.engine = 'CYCLES'
scene.cycles.device = 'CPU'
RENDER_QUALITY = globals().get('RENDER_QUALITY', 'preview')
if RENDER_QUALITY not in ('preview', 'high'):
    raise ValueError('Unsupported RENDER_QUALITY.')
scene.cycles.samples = 64 if RENDER_QUALITY == 'high' else 24
scene.cycles.use_adaptive_sampling = True
scene.cycles.adaptive_threshold = .025 if RENDER_QUALITY == 'high' else .06
scene.cycles.use_denoising = True
scene.cycles.max_bounces = 10 if RENDER_QUALITY == 'high' else 7
scene.cycles.diffuse_bounces = 4
scene.cycles.glossy_bounces = 4
scene.cycles.transmission_bounces = 6
scene.cycles.sample_clamp_indirect = 4
if RENDER_QUALITY == 'high':
    scene.render.resolution_x = 1200
    scene.render.resolution_y = 800
REFERENCE_ASPECT=globals().get('REFERENCE_ASPECT')
if REFERENCE_ASPECT is not None:
    if type(REFERENCE_ASPECT) not in (int,float) or not math.isfinite(REFERENCE_ASPECT) or not .25<=REFERENCE_ASPECT<=4:
        raise ValueError('Invalid REFERENCE_ASPECT.')
    long_edge=1200 if RENDER_QUALITY=='high' else 800
    scene.render.resolution_x=long_edge if REFERENCE_ASPECT>=1 else round(long_edge*REFERENCE_ASPECT)
    scene.render.resolution_y=round(long_edge/REFERENCE_ASPECT) if REFERENCE_ASPECT>=1 else long_edge
scene.view_settings.view_transform = 'AgX'
scene.view_settings.exposure = 0
scene.view_settings.gamma = 1
scene.use_nodes = False  # Prevent inherited compositor File Output nodes.
scene.render.filepath = str(jobfile('preview.png'))

def build():
    spec_path = jobfile('spec.json')
    if spec_path.stat().st_size > 2_000_000:
        raise ValueError('SceneSpec exceeds 2 MB.')
    spec = json.loads(spec_path.read_text(encoding='utf-8'))
    for key, maximum in [('rooms', 16), ('walls', 120), ('objects', 160), ('materials', 80)]:
        if not isinstance(spec.get(key), list) or len(spec[key]) > maximum:
            raise ValueError('Invalid or oversized SceneSpec collection: ' + key)
    if not spec['rooms'] or not spec['materials']:
        raise ValueError('Rooms and materials are required.')
    def check_numbers(value):
        if isinstance(value, float) and not math.isfinite(value):
            raise ValueError('Non-finite SceneSpec number.')
        if isinstance(value, dict):
            for v in value.values(): check_numbers(v)
        elif isinstance(value, list):
            for v in value: check_numbers(v)
    check_numbers(spec)
    material_ids={m['id'] for m in spec['materials']}
    part_count=0
    def bounded_number(v,lo,hi):
        return type(v) in (int,float) and math.isfinite(v) and lo<=v<=hi
    def bounded_vector(v,lo,hi):
        return isinstance(v,list) and len(v)==3 and all(bounded_number(x,lo,hi) for x in v)
    for obj in spec['objects']:
        if 'parts' not in obj:continue
        parts=obj['parts']
        if not isinstance(parts,list) or not 0<=len(parts)<=48:raise ValueError('parts must contain 0..48 entries.')
        part_count+=len(parts);seen=set()
        for p in parts:
            if not isinstance(p,dict) or set(p)!={'id','shape','position','size','rotation','material','bevel'}:raise ValueError('Invalid part fields.')
            pid=p['id']
            if not isinstance(pid,str) or not 1<=len(pid)<=80 or not pid.isascii() or not all(c.isalnum() or c in '_-' for c in pid) or pid in seen:raise ValueError('Invalid or duplicate part id.')
            seen.add(pid)
            if p['shape'] not in ('roundedBox','cushion','cylinder','rod'):raise ValueError('Unknown part shape.')
            if not bounded_vector(p['position'],-30,30) or not bounded_vector(p['size'],.002,30) or not bounded_vector(p['rotation'],-7,7):raise ValueError('Part transform outside bounds.')
            if not isinstance(p['material'],str) or p['material'] not in material_ids or not bounded_number(p['bevel'],0,1):raise ValueError('Invalid part material or bevel.')
    if part_count>600:raise ValueError('Scene exceeds 600 parts.')
    if bpy.context.object and bpy.context.mode != 'OBJECT':
        bpy.ops.object.mode_set(mode='OBJECT')
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.delete(use_global=False)
    bpy.data.orphans_purge(do_local_ids=True,do_linked_ids=True,do_recursive=True)
    for m in list(bpy.data.materials):
        if m.users == 0: bpy.data.materials.remove(m)
    notes = list(spec.get('notes', []))
    materials = {}
    groups = []
    material_meta = []
    texture_images = {}
    pbr_images = {}

    def texture_for(role):
        family = 'wood' if role == 'wood' else 'fabric' if role in ('fabric','curtain','rug','accentGreen','accentTerra') else 'stone' if role == 'stone' else 'plaster' if role in ('plaster','wall','ceiling','floor') else None
        if not family: return None
        if family in texture_images: return texture_images[family]
        n=128; pixels=[]; rng=random.Random(732+len(texture_images))
        for y in range(n):
            for x in range(n):
                noise=rng.random()
                if family=='wood': value=.88+.055*math.sin(x*.26+math.sin(y*.10)*1.2)+.025*noise
                elif family=='fabric': value=.91+.025*((x+y)%2)+.045*noise
                elif family=='stone': value=.94+.025*math.sin(x*.11+y*.09)+.018*noise
                else: value=.96+.025*noise
                pixels.extend((value,value,value,1))
        image=bpy.data.images.new('Roomstage '+family+' texture',width=n,height=n)
        image.pixels.foreach_set(pixels);image.pack();texture_images[family]=image
        return image

    def xyz(v): return (float(v[0]), -float(v[2]), float(v[1]))

    def material(mid, label, color, roughness=.8, role='fabric', texture_role=None):
        if not isinstance(color, str) or len(color) != 7 or color[0] != '#':
            raise ValueError('Material color must be #RRGGBB.')
        rgb = [int(color[i:i+2], 16)/255 for i in (1, 3, 5)]
        rgb = [c/12.92 if c <= .04045 else ((c+.055)/1.055)**2.4 for c in rgb]
        m = bpy.data.materials.new(mid)
        m.use_nodes = True
        m.diffuse_color = (*rgb, 1)
        m['label'] = str(label)[:300]
        m['surfaceRole'] = role
        m['textureFamily'] = texture_role if texture_role is not None else role
        bs = m.node_tree.nodes.get('Principled BSDF')
        bs.inputs['Base Color'].default_value = (*rgb, 1)
        bs.inputs['Roughness'].default_value = max(0, min(1, roughness))
        bs.inputs['Metallic'].default_value = .75 if role == 'metal' else 0
        bs.inputs['Specular IOR Level'].default_value = .25
        if role == 'glass':
            bs.inputs['Transmission Weight'].default_value = .65
            bs.inputs['IOR'].default_value = 1.45
        image=texture_for(texture_role or role)
        if image:
            tex=m.node_tree.nodes.new('ShaderNodeTexImage');tex.image=image
            mix=m.node_tree.nodes.new('ShaderNodeMixRGB');mix.blend_type='MULTIPLY';mix.inputs[0].default_value=1;mix.inputs[2].default_value=(*rgb,1)
            m.node_tree.links.new(tex.outputs['Color'],mix.inputs[1]);m.node_tree.links.new(mix.outputs[0],bs.inputs['Base Color'])
            bump=m.node_tree.nodes.new('ShaderNodeBump');bump.inputs['Strength'].default_value=.12;bump.inputs['Distance'].default_value=.008
            m.node_tree.links.new(tex.outputs['Color'],bump.inputs['Height']);m.node_tree.links.new(bump.outputs[0],bs.inputs['Normal'])
        family=texture_role or role
        asset='rough_linen' if family in ('fabric','curtain','rug','accentGreen','accentTerra') else 'oak_veneer_01' if family=='wood' else None
        if asset:
            for suffix in ('nor_gl','rough'):
                path=ASSETS/(asset+'-'+suffix+'.jpg')
                if not path.is_file():continue
                key=asset+'-'+suffix
                if key not in pbr_images:
                    im=bpy.data.images.load(str(path),check_existing=True);im.colorspace_settings.name='Non-Color';im.pack();pbr_images[key]=im
                node=m.node_tree.nodes.new('ShaderNodeTexImage');node.image=pbr_images[key];node.extension='REPEAT'
                if suffix=='nor_gl':
                    normal=m.node_tree.nodes.new('ShaderNodeNormalMap');normal.inputs['Strength'].default_value=.28 if asset=='rough_linen' else .20
                    m.node_tree.links.new(node.outputs['Color'],normal.inputs['Color']);m.node_tree.links.new(normal.outputs['Normal'],bs.inputs['Normal'])
                else:
                    multiply=m.node_tree.nodes.new('ShaderNodeMath');multiply.operation='MULTIPLY';multiply.inputs[1].default_value=roughness
                    m.node_tree.links.new(node.outputs['Color'],multiply.inputs[0]);m.node_tree.links.new(multiply.outputs[0],bs.inputs['Roughness'])
                m['textureSource']='Poly Haven / '+asset+' / CC0-1.0'
        # Export factors are restored explicitly below; Blender's tint-node
        # export otherwise drops color factors and produces white cushions.
        material_meta.append({'name': m.name, 'baseColorFactor': [*rgb, 1], 'roughnessFactor':roughness,'surfaceRole': role})
        return m

    def pillow_material(mid,color):
        r,g,b=[int(color[i:i+2],16) for i in (1,3,5)]
        role='accentGreen' if g>r*1.06 and g>b*.95 else 'accentTerra' if r>g*1.15 and r>b*1.15 else 'decor'
        return material(mid,'Pillow',color,.92,role,'fabric')

    for m in spec['materials']:
        texture=m.get('texture')
        if texture is not None and texture not in ('none','wood','fabric','stone','plaster'):raise ValueError('Unknown texture family.')
        materials[m['id']] = material(m['id'], m['label'], m['color'], m['roughness'], m['role'],texture)

    def group(name, label, kind='furniture', loc=(0,0,0), rotation=0):
        g = bpy.data.objects.new(name, None)
        bpy.context.collection.objects.link(g)
        g.location = loc
        g.rotation_euler.z = rotation
        g['editable'] = True
        g['label'] = str(label)[:300]
        g['kind'] = kind
        g['measurement'] = 'estimated_from_reference'
        groups.append({'id': g.name, 'label': g['label'], 'kind': kind})
        return g

    def finish(o, name, m, g):
        o.name = name
        o.parent = g
        if m: o.data.materials.append(m)
        if o.type == 'MESH':
            uv = o.data.uv_layers.active or o.data.uv_layers.new(name='UVMap')
            for p in o.data.polygons:
                axis = max(range(3), key=lambda i: abs(p.normal[i]))
                a,b = ((1,2) if axis == 0 else (0,2) if axis == 1 else (0,1))
                for k in p.loop_indices:
                    co = o.data.vertices[o.data.loops[k].vertex_index].co
                    role=m.get('textureFamily',m.get('surfaceRole','')) if m else ''
                    scale=4 if role in ('fabric','curtain','rug','accentGreen','accentTerra') else .56 if role=='wood' else 1
                    uv.data[k].uv = (co[a]*scale, co[b]*scale)
        return o

    def box(name, pos, size, m, g, bevel=.01):
        bpy.ops.mesh.primitive_cube_add(size=1, location=pos)
        o=bpy.context.object
        o.dimensions=size
        bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
        finish(o,name,m,g)
        if bevel:
            mod=o.modifiers.new('Soft edges','BEVEL')
            mod.width=min(bevel,min(size)*.45)
            mod.segments=3
            o.modifiers.new('Weighted normals','WEIGHTED_NORMAL')
        return o

    def cylinder(name,pos,radius,depth,m,g,ellipse=1):
        bpy.ops.mesh.primitive_cylinder_add(vertices=40,radius=radius,depth=depth,location=pos)
        o=bpy.context.object;o.scale.y=ellipse
        bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
        finish(o,name,m,g)
        mod=o.modifiers.new('Rim','BEVEL');mod.width=min(.008,depth*.12,radius*.2,radius*ellipse*.2);mod.segments=3
        o.modifiers.new('Weighted normals','WEIGHTED_NORMAL')
        return o

    def sphere(name,pos,size,m,g):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=20,ring_count=12,location=pos)
        o=bpy.context.object;o.scale=size
        bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
        for p in o.data.polygons:p.use_smooth=True
        return finish(o,name,m,g)

    def sewn(name,pos,width,height,thick,m,g,lean=-.12):
        n=16;verts=[];faces=[]
        for side in (-1,1):
            for j in range(n+1):
                v=-1+2*j/n
                for i in range(n+1):
                    u=-1+2*i/n
                    bulge=max(0,(1-u*u)*(1-v*v))**.48
                    verts.append((width*.5*u,side*(thick*.04+thick*.46*bulge),height*.5*v+.009*height*math.sin(u*7)*v*v))
        stride=(n+1)**2
        for side in range(2):
            for j in range(n):
                for i in range(n):
                    a=side*stride+j*(n+1)+i;f=(a,a+1,a+n+2,a+n+1);faces.append(f if side==0 else f[::-1])
        edge=list(range(n+1))+[j*(n+1)+n for j in range(1,n+1)]+[n*(n+1)+i for i in range(n-1,-1,-1)]+[j*(n+1) for j in range(n-1,0,-1)]
        for a,b in zip(edge,edge[1:]+edge[:1]):faces.append((a,b,b+stride,a+stride))
        mesh=bpy.data.meshes.new(name);mesh.from_pydata(verts,[],faces);mesh.update()
        o=bpy.data.objects.new(name,mesh);bpy.context.collection.objects.link(o);o.location=pos;o.rotation_euler.x=lean
        finish(o,name,m,g)
        for p in mesh.polygons:p.use_smooth=True
        return o

    def polygon_slab(name,points,z,thickness,m,g):
        # Tessellation handles simple concave room polygons without a fan.
        points=[Vector((float(p[0]),-float(p[1]),0)) for p in points]
        if len(points)<3 or len(points)>30:raise ValueError('Invalid room polygon.')
        verts=[(p.x,p.y,z) for p in points]+[(p.x,p.y,z-thickness) for p in points]
        lookup={(p.x,p.y):i for i,p in enumerate(points)};faces=[];n=len(points)
        for tri in tessellate_polygon([points]):
            ids=tuple(p if isinstance(p,int) else lookup[(p.x,p.y)] for p in tri)
            faces.append(ids);faces.append(tuple(i+n for i in reversed(ids)))
        for i in range(n):j=(i+1)%n;faces.append((i,j,j+n,i+n))
        mesh=bpy.data.meshes.new(name);mesh.from_pydata(verts,[],faces);mesh.update()
        o=bpy.data.objects.new(name,mesh);bpy.context.collection.objects.link(o);finish(o,name,m,g)
        # Recalculate orientation for either clockwise or anticlockwise input.
        bpy.ops.object.select_all(action='DESELECT');o.select_set(True);bpy.context.view_layer.objects.active=o
        bpy.ops.object.mode_set(mode='EDIT');bpy.ops.mesh.select_all(action='SELECT');bpy.ops.mesh.normals_make_consistent(inside=False);bpy.ops.object.mode_set(mode='OBJECT')
        return o

    ceiling_mat=next((materials[m['id']] for m in spec['materials'] if m['role']=='ceiling'),None)
    if ceiling_mat is None:ceiling_mat=material('__ceiling_material','Ceiling','#E7E7E3',.85,'ceiling')
    for room in spec['rooms']:
        g=group(room['id'],room['name']+' — floor','floor')
        polygon_slab('Room floor',room['polygon'],0,.08,materials[room['floorMaterial']],g)
        g=group(room['id']+'__ceiling',room['name']+' — teto','ceiling')
        polygon_slab('Room ceiling',room['polygon'],room['height']+.08,.08,ceiling_mat,g)

    for wall in spec['walls']:
        a=Vector((wall['start'][0],-wall['start'][1],0));b=Vector((wall['end'][0],-wall['end'][1],0))
        delta=b-a;length=delta.length;h=wall['height'];thick=wall['thickness']
        if length<.05:raise ValueError('Wall shorter than minimum.')
        g=group(wall['id'],'Parede / Wall','wall',(a+b)/2+Vector((0,0,h/2)),math.atan2(delta.y,delta.x))
        openings=[];xs={0.,length};zs={0.,h}
        for op in wall['openings']:
            left=max(0,min(length,op['offset']));right=max(0,min(length,op['offset']+op['width']))
            bottom=max(0,min(h,op['bottom']));top=max(0,min(h,op['bottom']+op['height']))
            if right>left and top>bottom:
                openings.append((left,right,bottom,top));xs.update((left,right));zs.update((bottom,top))
        xs=sorted(xs)
        # Sweep strips subtract the union of openings, including overlap,
        # without subdividing every strip at unrelated opening heights.
        for x0,x1 in zip(xs,xs[1:]):
            x=(x0+x1)/2
            intervals=sorted((lo,hi) for l,r,lo,hi in openings if l<x<r)
            spans=[];cursor=0
            for lo,hi in intervals:
                if lo>cursor:spans.append((cursor,lo))
                cursor=max(cursor,hi)
            if cursor<h:spans.append((cursor,h))
            for z0,z1 in spans:
                if x1-x0>1e-5 and z1-z0>1e-5:
                    box('Wall segment',(x-length/2,0,(z0+z1)/2-h/2),(x1-x0,thick,z1-z0),materials[wall['material']],g,0)

    for obj in spec['objects']:
        kind=obj['type'];w,h,d=map(float,obj['size']);bottom=-h/2
        if not all(.002<=v<=30 for v in (w,h,d)):raise ValueError('Object size outside bounds.')
        m=materials[obj['material']];s=materials[obj['secondaryMaterial']]
        g=group(obj['id'],obj['name'],'rug' if kind=='rug' else 'furniture',xyz(obj['position']),obj['rotation'])
        g['objectType']=kind
        variant=resolved_variant(obj)
        g['variant']=variant;g['dimensions']=list(obj['size'])
        groups[-1].update({'objectType':kind,'variant':variant,'dimensions':list(obj['size'])})
        round_style=obj['style'] in ('rounded','round')
        edge=min(w,d,h)*(.12 if round_style else .025)
        def part(name,x,y,z,sx,sy,sz,mat=None,bevel=None):
            return box(name,(x,y,bottom+z),(sx,sy,sz),mat or m,g,edge if bevel is None else bevel)
        def leg(x,y,height):part('Leg',x,y,height/2,w*.035,d*.035,height,s,min(w,d,h)*.008)
        if obj.get('parts'):
            g['customParts']=True;groups[-1]['customParts']=True
            basis=Matrix(((1,0,0),(0,0,-1),(0,1,0)))
            for p in obj['parts']:
                pw,ph,pd=p['size'];pm=materials[p['material']];pos=xyz(p['position']);name=obj['id']+'__'+p['id']
                bevel=min(p['bevel'],min(p['size'])*.49)
                if p['shape']=='roundedBox':o=box(name,pos,(pw,pd,ph),pm,g,bevel)
                elif p['shape']=='cushion':o=sewn(name,pos,pw,ph,pd,pm,g,0)
                else:
                    o=cylinder(name,pos,pw/2,ph,pm,g,pd/pw)
                    o.modifiers['Rim'].width=bevel
                o.rotation_euler=(basis@Euler(p['rotation'],'XYZ').to_matrix()@basis.transposed()).to_euler('XYZ')
                o['partId']=p['id'];o['partShape']=p['shape']
        elif kind=='sofa':
            arm=min(w*.075,w/(max(obj['seats'],1)*4));seats=max(1,min(8,obj['seats']));usable=w-2*arm
            extended=variant.startswith(('chaise-','sectional-'))
            if extended:seats=max(2,seats)
            rd=d*(.53 if extended else 1);ry=(d-rd)/2
            if variant=='curved':
                def curved_band(name,xmin,xmax,offset,depth,zlo,zhi):
                    vv=[];ff=[];steps=40
                    for k in range(steps+1):
                        x=xmin+(xmax-xmin)*k/steps;cy=d*(.18-.32*(x/(w*.5))**2)+offset
                        vv.extend([(x,cy-depth/2,bottom+zlo),(x,cy+depth/2,bottom+zlo),(x,cy+depth/2,bottom+zhi),(x,cy-depth/2,bottom+zhi)])
                    for k in range(steps):
                        a=k*4
                        for j in range(4):ff.append((a+j,a+(j+1)%4,a+4+(j+1)%4,a+4+j))
                    ff.extend([(3,2,1,0),(steps*4,steps*4+1,steps*4+2,steps*4+3)])
                    mesh=bpy.data.meshes.new(name);mesh.from_pydata(vv,[],ff);mesh.update();o=bpy.data.objects.new(name,mesh);bpy.context.collection.objects.link(o);finish(o,name,m,g)
                    mod=o.modifiers.new('Curved upholstery edge','BEVEL');mod.width=min(h*.035,depth*.15);mod.segments=3
                    o.modifiers.new('Curved weighted normals','WEIGHTED_NORMAL')
                curved_band('Continuous curved base',-w/2,w/2,0,d*.70,h*.10,h*.38)
                curved_band('Continuous curved bench',-w*.47,w*.47,-d*.04,d*.68,h*.37,h*.55)
                curved_band('Continuous curved back',-w/2,w/2,d*.29,d*.18,h*.38,h)
                curved_band('Left curved arm',-w/2,-w*.43,-d*.025,d*.67,h*.35,h*.73)
                curved_band('Right curved arm',w*.43,w/2,-d*.025,d*.67,h*.35,h*.73)
            else:
                if variant!='modular':part('Upholstered base',0,ry,h*.23,usable*.99,rd*.94,h*.28)
                for i in range(seats):
                    x=-usable/2+(i+.5)*usable/seats;mw=usable/seats
                    if variant=='modular':part('Separate module plinth',x,ry,h*.23,mw*.96,rd*.94,h*.28,s)
                    part('Back frame',x,ry+rd*.40,h*.60,mw*.98,rd*.18,h*.80)
                    chaise_index=0 if variant.endswith('left') else seats-1
                    if not extended or i!=chaise_index:
                        part('Seat cushion',x,ry-rd*.08,h*.44,mw*.96,rd*.76,h*.19,bevel=min(h*.07,rd*.06))
                    sewn('Loose back cushion',(x,ry+rd*.25,bottom+h*.74),mw*.96,h*.49,rd*.20,m,g)
                for x in (-w/2+arm/2,w/2-arm/2):part('Straight arm',x,ry,h*.42,arm,rd,h*.68)
                if extended:
                    side=-1 if variant.endswith('left') else 1;cw=usable/seats;cx=side*(usable/2-cw/2)
                    part('Chaise extension base',cx,-d*.235,h*.23,cw,d*.47,h*.28)
                    part('Long chaise cushion',cx,-d*.045,h*.44,cw*.96,d*.88,h*.19,bevel=min(h*.07,d*.05))
                    if variant.startswith('sectional'):
                        part('Return outer back',side*(w/2-arm/2),-d*.22,h*.65,arm,d*.50,h*.70)
                        for j in range(2):
                            p=sewn('Return back cushion',(side*(w/2-arm*1.4),-d*(.10+j*.23),bottom+h*.73),d*.24,h*.46,arm*1.4,m,g)
                            p.rotation_euler.z=side*math.pi/2
            for x in (-w*.40,w*.40):
                for y in ((d*.08,d*.39) if extended else (-d*.25,d*.25)):leg(x,y,h*.13)
            if extended:
                for x in (cx-cw*.32,cx+cw*.32):leg(x,-d*.40,h*.13)
            for i,color in enumerate(obj['pillows']):
                pm=pillow_material(obj['id']+'__pillow_'+str(i),color)
                x=-usable*.40+usable*.80*(i/max(1,len(obj['pillows'])-1))
                sewn('Accent cushion',(x,ry-rd*.06,bottom+h*.69),min(usable*.42,h*.55),h*.48,rd*.19,pm,g,-.20)
        elif kind=='bed':
            part('Bed base',0,0,h*.20,w,d*.98,h*.30,s)
            part('Mattress and duvet',0,-d*.025,h*.43,w,d*.95,h*.23,bevel=min(h*.08,.10))
            if variant=='platform':
                part('Low platform head rail',0,d*.46,h*.33,w,d*.08,h*.40,s)
                part('Wide platform rim',0,0,h*.28,w*1.08,d,h*.07,s)
            else:
                part('Upholstered headboard',0,d*.46,h*.53,w,d*.09,h*.94,m,bevel=min(w,h)*.035)
                if variant=='tufted':
                    for row in range(3):
                        for col in range(6):
                            x=-w*.43+col*w*.172
                            part('Tufted padded panel',x,d*.403,h*(.53+row*.16),w*.168,d*.025,h*.15,m,bevel=h*.025)
                            sphere('Tuft button',(x,d*.381,bottom+h*(.53+row*.16)),(w*.009,d*.008,h*.009),s,g)
            for i in range(2):sewn('Sleeping pillow',((-w*.24 if i==0 else w*.24),d*.28,bottom+h*.68),w*.45,h*.40,d*.12,m,g,-.30)
            for i,color in enumerate(obj['pillows']):
                pm=pillow_material(obj['id']+'__pillow_'+str(i),color)
                x=(i-(len(obj['pillows'])-1)/2)*min(w*.25,.45)
                sewn('Decorative pillow',(x,d*.12,bottom+h*.67),w*.31,h*.33,d*.10,pm,g,-.18)
            part('Bed runner',0,-d*.25,h*.56,w,d*.25,h*.025,s,.008)
        elif kind=='table':
            if variant in ('round','oval'):
                cylinder('Round tabletop',(0,0,bottom+h*.96),w/2,h*.08,m,g,d/w)
                if variant=='oval':
                    for x in (-w*.26,w*.26):cylinder('Oval table pedestal',(x,0,bottom+h*.46),min(w,d)*.12,h*.88,s,g)
                else:cylinder('Pedestal',(0,0,bottom+h*.46),min(w,d)*.16,h*.88,s,g)
            elif variant=='nesting':
                for x,y,r,level in [(-w*.14,d*.10,w*.34,1),(w*.25,-d*.18,w*.25,.71)]:
                    cylinder('Nesting tabletop',(x,y,bottom+h*(level-.04)),r,h*.08,m,g,d/w)
                    for a in range(3):
                        angle=math.tau*a/3
                        px=x+r*.65*math.cos(angle);py=y+r*.65*d/w*math.sin(angle)
                        part('Nesting leg',px,py,h*(level-.08)/2,w*.027,d*.027,h*(level-.08),s)
            else:
                part('Tabletop',0,0,h*.96,w,d,h*.08)
                for x in (-w*.40,w*.40):
                    for y in (-d*.38,d*.38):leg(x,y,h*.92)
        elif kind=='chair':
            part('Chair seat',0,-d*.04,h*.46,w,d*.90,h*.12)
            back=part('Chair back',0,d*.35,h*.74,w,d*.14,h*.52)
            if variant=='lounge':
                back.rotation_euler.x=-.28
                seat=part('Lounge thick seat',0,-d*.08,h*.43,w*.87,d*.85,h*.20,bevel=h*.07);seat.rotation_euler.x=.08
            if variant in ('armchair','lounge'):
                for side in (-1,1):part('Upholstered chair arm',side*w*.44,0,h*.54,w*.12,d*.92,h*.25,bevel=min(w,d,h)*.04)
                sewn('Chair back pad',(0,d*.22,bottom+h*.74),w*.80,h*.45,d*.18,m,g,-.20 if variant=='lounge' else -.10)
            for x in (-w*.36,w*.36):
                for y in (-d*.33,d*.33):leg(x,y,h*.40)
        elif kind=='cabinet':
            doors=max(1,min(8,obj['seats']))
            offset=.14 if variant=='sideboard' else .07 if variant=='media' else 0
            bodyh=h*(1-offset)
            part('Cabinet back',0,d*.47,offset*h+bodyh*.5,w,d*.06,bodyh,s)
            for x in (-w*.48,w*.48):part('Cabinet side',x,0,offset*h+bodyh*.5,w*.04,d,bodyh,s)
            part('Cabinet bottom',0,0,offset*h+bodyh*.025,w,d,bodyh*.05,s)
            for i in range(doors):
                x=-w/2+(i+.5)*w/doors
                if variant=='media' and i==doors//2:
                    part('Open media shelf',x,0,h*.49,w/doors*.94,d*.94,h*.035,s)
                    for xx in (x-w/doors*.48,x+w/doors*.48):part('Media bay divider',xx,0,h*.52,w*.018,d*.94,h*.84,s)
                    continue
                dh=bodyh*.90;dz=offset*h+bodyh*.48
                part('Cabinet door',x,-d*.48,dz,w/doors*.97,d*.035,dh,m,.003)
                if variant=='kitchen':
                    part('Shaker inset panel',x,-d*.501,dz,w/doors*.80,d*.012,dh*.80,s,.002)
                    part('Upper drawer',x,-d*.505,h*.85,w/doors*.96,d*.025,h*.15,m,.002)
                part('Handle',x+w/doors*.32,-d*.523,dz,w*.008,d*.02,h*(.33 if variant=='wardrobe' else .13),s,.003)
            part('Cabinet top',0,0,h*.98,w*1.01,d*1.01,h*.04,m,.005)
            if offset:
                for x in (-w*.4,w*.4):
                    for y in (-d*.34,d*.34):leg(x,y,h*offset)
        elif kind=='tv':
            part('TV frame',0,0,h*.50,w,d,h,s,.012)
            part('TV screen',0,-d*.51,h*.50,w*.96,d*.025,h*.94,m,.003)
        elif kind=='rug':
            if round_style:cylinder('Round rug',(0,0,0),w/2,h,m,g,d/w)
            else:part('Rug',0,0,h*.5,w,d,h,m,min(h*.4,.01))
        elif kind=='plant':
            radius=min(w,d)*.27
            cylinder('Planter',(0,0,bottom+h*.18),radius,h*.36,s,g)
            for i in range(7):
                a=i*2.399;rr=min(w,d)*.23
                sphere('Foliage',(rr*math.cos(a),rr*math.sin(a),bottom+h*(.55+.28*(i%3)/2)),(w*.22,d*.22,h*.18),m,g)
        elif kind=='curtain':
            nx=64;nz=10;verts=[];faces=[];folds=max(4,min(22,round(w/.16)))
            for j in range(nz+1):
                for i in range(nx+1):
                    x=-w/2+w*i/nx;z=bottom+h*j/nz;y=min(d/2,.08)*math.cos(i/nx*math.tau*folds)
                    verts.append((x,y,z))
            for j in range(nz):
                for i in range(nx):a=j*(nx+1)+i;faces.append((a,a+1,a+nx+2,a+nx+1))
            mesh=bpy.data.meshes.new('Folded curtain');mesh.from_pydata(verts,[],faces);mesh.update()
            o=bpy.data.objects.new('Folded curtain',mesh);bpy.context.collection.objects.link(o);finish(o,o.name,m,g)
            for p in mesh.polygons:p.use_smooth=True
        elif kind=='lamp':
            if variant=='pendant':
                cylinder('Ceiling canopy',(0,0,bottom+h*.98),min(w,d)*.16,h*.04,s,g)
                cylinder('Pendant cord',(0,0,bottom+h*.66),min(w,d)*.012,h*.60,s,g)
                cylinder('Pendant shade',(0,0,bottom+h*.22),w/2,h*.44,m,g,d/w)
            else:
                cylinder('Lamp base',(0,0,bottom+h*.035),min(w,d)*.32,h*.07,s,g)
                cylinder('Lamp stem',(0,0,bottom+h*.45),min(w,d)*.025,h*.82,s,g)
                if variant=='globe':sphere('Opal globe',(0,0,bottom+h*.74),(w/2,d/2,h*.26),m,g)
                else:cylinder('Lamp shade',(0,0,bottom+h*.84),w/2,h*.32,m,g,d/w)
        elif kind=='box':part('Box',0,0,h*.5,w,d,h)
        else:raise ValueError('Unknown object type: '+str(kind))

        # Keep every family, including 2-cm fixtures, inside the requested
        # dimensions with a true central pivot; no absolute-size trim leaks.
        bpy.context.view_layer.update()
        children=list(g.children)
        depsgraph=bpy.context.evaluated_depsgraph_get()
        for child in children:
            if child.type=='MESH' and child.modifiers:
                child.data=bpy.data.meshes.new_from_object(child.evaluated_get(depsgraph),preserve_all_data_layers=True,depsgraph=depsgraph)
                child.modifiers.clear()
        corners=[c.matrix_basis@v.co for c in children if c.type=='MESH' for v in c.data.vertices]
        lo=Vector([min(p[i] for p in corners) for i in range(3)]);hi=Vector([max(p[i] for p in corners) for i in range(3)])
        extent=hi-lo;center=(lo+hi)/2
        fit=Matrix.Diagonal((w/max(extent.x,1e-8),d/max(extent.y,1e-8),h/max(extent.z,1e-8),1))@Matrix.Translation(-center)
        for child in children:
            if child.type=='MESH':
                child.data.transform(fit@child.matrix_basis);child.data.update();child.matrix_basis=Matrix.Identity(4)

    camera_spec=spec['camera'];loc=Vector(xyz(camera_spec['position']));target=Vector(xyz(camera_spec['target']))
    if (target-loc).length<.01:raise ValueError('Camera position and target coincide.')
    bpy.ops.object.camera_add(location=loc)
    cam=bpy.context.object;cam.name='ReferenceCamera';cam.data.name='ReferenceCamera'
    cam.rotation_euler=(target-loc).to_track_quat('-Z','Y').to_euler()
    cam.data.sensor_fit='VERTICAL';cam.data.sensor_height=24
    cam.data.lens=12/math.tan(math.radians(camera_spec['fov'])/2)
    cam.data.clip_start=.02;cam.data.clip_end=500;scene.camera=cam
    scene.world.use_nodes=True
    scene.world.node_tree.nodes['Background'].inputs['Color'].default_value=(.78,.85,1,1)
    scene.world.node_tree.nodes['Background'].inputs['Strength'].default_value=.12
    def light(loc,target,power,size,name='Interior bounce',height=None,color=(1,.95,.88)):
        data=bpy.data.lights.new(name,'AREA');data.energy=power;data.color=color
        data.shape='RECTANGLE' if height else 'DISK';data.size=size
        if height:data.size_y=height
        o=bpy.data.objects.new(name,data);bpy.context.collection.objects.link(o);o.location=loc
        o.rotation_euler=(Vector(target)-Vector(loc)).to_track_quat('-Z','Y').to_euler()
        o['presentationLight']=True
    # Window-sized emitters just inside the opening simulate diffuse daylight.
    # Pick the nearest room center to determine the inward-facing wall normal;
    # wall winding is not guaranteed by SceneSpec. Interior doors are not suns.
    centers=[Vector((sum(p[0] for p in r['polygon'])/len(r['polygon']),-sum(p[1] for p in r['polygon'])/len(r['polygon']),r['height']/2)) for r in spec['rooms']]
    lit_rooms=set()
    presentation_windows=[]
    for wall in spec['walls']:
        a=Vector((wall['start'][0],-wall['start'][1],0));b=Vector((wall['end'][0],-wall['end'][1],0))
        tangent=(b-a).normalized();normal=Vector((-tangent.y,tangent.x,0))
        room_index=min(range(len(centers)),key=lambda i:(centers[i]-(a+b)/2).length)
        if normal.dot(centers[room_index]-(a+b)/2)<0:normal=-normal
        for op in wall['openings']:
            if op.get('type')!='window':continue
            width=min(op['width'],max(0,(b-a).length-op['offset']))
            height=min(op['height'],max(0,wall['height']-op['bottom']))
            if width<=0 or height<=0:continue
            pos=a+tangent*(op['offset']+width/2)+Vector((0,0,op['bottom']+height/2))+normal*(wall['thickness']/2+.035)
            light(pos,pos+normal, min(1800,220*width*height),width,'Window daylight',height,(.86,.93,1))
            presentation_windows.append({'position':[pos.x,pos.z,-pos.y],'normal':[normal.x,0,-normal.y],'width':width,'height':height})
            lit_rooms.add(room_index)
    for room_index,room in enumerate(spec['rooms']):
        cx=sum(p[0] for p in room['polygon'])/len(room['polygon']);cy=-sum(p[1] for p in room['polygon'])/len(room['polygon'])
        area=abs(sum(room['polygon'][i][0]*room['polygon'][(i+1)%len(room['polygon'])][1]-room['polygon'][(i+1)%len(room['polygon'])][0]*room['polygon'][i][1] for i in range(len(room['polygon']))))/2
        # Gentle ceiling bounce retains readable shadows, with a stronger
        # fallback for rooms whose reference/spec contains no visible window.
        light((cx,cy,room['height']-.12),(cx,cy,0),max(45,min(400,area*(5 if room_index in lit_rooms else 13))),max(1,min(5,math.sqrt(area)*.65)))
    light(loc+Vector((0,0,.4)),target,25,3,'Camera fill',color=(1,1,1))
    bpy.context.view_layer.update()
    points=[o.matrix_world@Vector(p) for o in scene.objects if o.type=='MESH' for p in o.bound_box]
    p3=[(p.x,p.z,-p.y) for p in points]
    bounds={'min':[min(p[i] for p in p3) for i in range(3)],'max':[max(p[i] for p in p3) for i in range(3)]}
    scene['title']=str(spec.get('title','Editable scene'))[:300]
    scene['reconstruction']='Estimated geometry from SceneSpec; not a measured survey.'
    bpy.ops.object.select_all(action='DESELECT')
    for o in scene.objects:
        if o.type!='LIGHT':o.select_set(True)
    # Blender 4.5's image encoder creates mode-0700 TemporaryDirectory folders
    # that cannot be reopened under this Windows managed sandbox. Encode the
    # transient packed ORM images directly in the validated job folder instead.
    # Scope the adapter to this export and restore Blender's function afterward.
    from io_scene_gltf2.blender.exp.material import encode_image
    original_encoder=encode_image._encode_temp_image
    def job_image_encoder(tmp_image,file_format,export_settings):
        path=jobfile('_export_image.'+{'JPEG':'jpg','WEBP':'webp'}.get(file_format,'png'))
        tmp_image.filepath_raw=str(path);tmp_image.file_format=file_format
        try:
            if file_format in ('JPEG','WEBP'):tmp_image.save(quality=export_settings['gltf_image_quality'])
            else:tmp_image.save()
            return path.read_bytes()
        finally:
            if path.exists():path.unlink()
    encode_image._encode_temp_image=job_image_encoder
    try:
        bpy.ops.export_scene.gltf(filepath=str(jobfile('model.glb')),export_format='GLB',use_selection=True,export_extras=True,export_cameras=True,export_lights=False,export_apply=True)
    finally:
        encode_image._encode_temp_image=original_encoder
    raw=jobfile('model.glb').read_bytes();json_size=struct.unpack_from('<I',raw,12)[0]
    doc=json.loads(raw[20:20+json_size].decode('utf-8'));factors={m['name']:m for m in material_meta}
    doc['scenes'][doc.get('scene',0)].setdefault('extras',{})['roomstageLighting']={'windows':presentation_windows,'coordinateSystem':'Three.js Y-up','version':1}
    for m in doc.get('materials',[]):
        if m.get('name') in factors:
            pbr=m.setdefault('pbrMetallicRoughness',{});pbr['baseColorFactor']=factors[m['name']]['baseColorFactor']
            pbr['roughnessFactor']=factors[m['name']]['roughnessFactor']
    text=json.dumps(doc,separators=(',',':')).encode('utf-8');text+=b' '*((-len(text))%4);tail=raw[20+json_size:]
    jobfile('model.glb').write_bytes(struct.pack('<III',0x46546c67,2,20+len(text)+len(tail))+struct.pack('<II',len(text),0x4e4f534a)+text+tail)
    bpy.ops.wm.save_as_mainfile(filepath=str(jobfile('scene.blend')))
    meta={'title':spec.get('title',''),'bounds':bounds,'camera':camera_spec,'editableGroups':groups,'editableCount':len(groups),'materials':material_meta,'notes':notes+['Estimated dimensions; not a measured survey.','Illustrative fabric, wood and surface textures; not recovered from the photos.'],'coordinateSystem':'Three.js Y-up; object positions are centers; front is +Z','model':'model.glb','preview':'preview.png','blend':'scene.blend'}
    jobfile('scene-meta.json').write_text(json.dumps(meta,ensure_ascii=False,indent=2),encoding='utf-8')
    print(json.dumps({'status':'built','editableGroups':len(groups),'model':'model.glb'}))

if MODE == 'build':
    build()
else:
    if not scene.camera:raise ValueError('Build or load a scene before rendering.')
    bpy.ops.render.render(write_still=True)
    print(json.dumps({'status':'rendered','preview':'preview.png'}))
