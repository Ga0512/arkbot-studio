import {FURNITURE_CATALOG,variantsFor,variantForObject} from '../public/furniture-catalog.mjs';
const vector=n=>({type:'array',items:{type:'number',minimum:-100,maximum:100},minItems:n,maxItems:n});
const object=(properties,required=Object.keys(properties))=>({type:'object',properties,required,additionalProperties:false});
export const SCENE_SCHEMA=object({
  title:{type:'string'},notes:{type:'array',items:{type:'string'}},
  materials:{type:'array',items:object({id:{type:'string'},label:{type:'string'},color:{type:'string',pattern:'^#[0-9a-fA-F]{6}$'},roughness:{type:'number'},role:{type:'string',enum:['wall','floor','ceiling','fabric','wood','stone','metal','glass','accentGreen','accentTerra','decor','curtain','rug']},texture:{type:'string',enum:['none','wood','fabric','stone','plaster']}})},
  rooms:{type:'array',items:object({id:{type:'string'},name:{type:'string'},polygon:{type:'array',items:vector(2)},height:{type:'number'},floorMaterial:{type:'string'},wallMaterial:{type:'string'}})},
  walls:{type:'array',items:object({id:{type:'string'},start:vector(2),end:vector(2),height:{type:'number'},thickness:{type:'number'},material:{type:'string'},openings:{type:'array',items:object({type:{type:'string',enum:['door','window']},offset:{type:'number'},width:{type:'number'},height:{type:'number'},bottom:{type:'number'}})}})},
  objects:{type:'array',items:object({id:{type:'string'},name:{type:'string'},type:{type:'string',enum:['sofa','bed','table','chair','cabinet','tv','rug','plant','curtain','box','lamp']},position:vector(3),size:vector(3),rotation:{type:'number'},material:{type:'string'},secondaryMaterial:{type:'string'},seats:{type:'integer'},pillows:{type:'array',items:{type:'string',pattern:'^#[0-9a-fA-F]{6}$'}},style:{type:'string',enum:['straight','rounded','round','plain']}})},
  camera:object({position:vector(3),target:vector(3),fov:{type:'number'}})
});
// Keep the model's structured-output contract aligned with runtime geometry
// limits, including thin rugs and panels that are legitimately below 2 cm.
SCENE_SCHEMA.properties.title.maxLength=200;
Object.assign(SCENE_SCHEMA.properties.notes,{maxItems:20,items:{type:'string',maxLength:1000}});
for(const [key,max]of [['materials',80],['rooms',16],['walls',120],['objects',160]])SCENE_SCHEMA.properties[key].maxItems=max;
for(const key of ['materials','rooms','walls','objects'])Object.assign(SCENE_SCHEMA.properties[key].items.properties.id,{pattern:'^[a-zA-Z0-9_-]{1,80}$',maxLength:80});
SCENE_SCHEMA.properties.materials.items.properties.label.maxLength=200;
SCENE_SCHEMA.properties.materials.minItems=1;SCENE_SCHEMA.properties.rooms.minItems=1;
Object.assign(SCENE_SCHEMA.properties.materials.items.properties.roughness,{minimum:0,maximum:1});
const roomProps=SCENE_SCHEMA.properties.rooms.items.properties;Object.assign(roomProps.height,{minimum:1.8,maximum:8});Object.assign(roomProps.polygon,{minItems:3,maxItems:30});
const wallProps=SCENE_SCHEMA.properties.walls.items.properties;Object.assign(wallProps.height,{minimum:.1,maximum:8});Object.assign(wallProps.thickness,{minimum:.02,maximum:1});wallProps.openings.maxItems=10;
for(const [key,min,max]of [['offset',0,100],['width',.1,12],['height',.1,8],['bottom',0,8]])Object.assign(wallProps.openings.items.properties[key],{minimum:min,maximum:max});
const furnitureProps=SCENE_SCHEMA.properties.objects.items.properties;
const partVector=(minimum,maximum)=>({type:'array',items:{type:'number',minimum,maximum},minItems:3,maxItems:3});
const partProperties={
  id:{type:'string',pattern:'^[a-zA-Z0-9_-]{1,80}$',maxLength:80},
  shape:{type:'string',enum:['roundedBox','cushion','cylinder','rod']},
  position:partVector(-30,30),size:partVector(.002,30),rotation:partVector(-7,7),
  material:{type:'string',description:'ID of an existing scene material.'},bevel:{type:'number',minimum:0,maximum:1}
};
// Legacy scenes omit parts. An empty list uses the furniture template.
// JSON Schema bounds each list; validateScene also enforces the scene-wide sum.
furnitureProps.parts={type:'array',minItems:0,maxItems:48,items:object(partProperties),description:'Optional local furniture pieces, in meters and XYZ radians. At most 600 pieces across the entire scene. Omit or use [] for the furniture template.'};
furnitureProps.variant={type:'string',enum:['default',...new Set(FURNITURE_CATALOG.map(v=>v.id))],description:'Furniture shape. Sofa: straight, chaise-left/right, sectional-left/right, curved, modular. Bed: upholstered/platform/tufted. Table: rectangular/round/oval/nesting. Chair: dining/armchair/lounge. Cabinet: sideboard/media/kitchen/wardrobe. Lamp: floor/pendant/globe. Other types: default. Left/right seen from front.'};
SCENE_SCHEMA.properties.objects.items.required.push('variant');
furnitureProps.size.items={type:'number',minimum:.002,maximum:30};Object.assign(furnitureProps.rotation,{minimum:-7,maximum:7});Object.assign(furnitureProps.seats,{minimum:1,maximum:8});furnitureProps.pillows.maxItems=12;
Object.assign(SCENE_SCHEMA.properties.camera.properties.fov,{minimum:25,maximum:100});
const allowedTypes=new Set(SCENE_SCHEMA.properties.objects.items.properties.type.enum);
const partKeys=Object.keys(partProperties),partShapes=new Set(partProperties.shape.enum);
const finite=(n,min,max)=>typeof n==='number'&&Number.isFinite(n)&&n>=min&&n<=max;
function validateParts(parts,materialIds,objectIndex){
  if(!Array.isArray(parts)||parts.length>48)throw Error('Invalid parts: objects['+objectIndex+'].parts (maximum 48).');
  const ids=new Set();
  const vec=(value,min,max)=>Array.isArray(value)&&value.length===3&&Array.from(value).every(number=>finite(number,min,max));
  for(const [index,part]of parts.entries()){
    if(!part||typeof part!=='object'||Array.isArray(part)||partKeys.some(key=>!Object.hasOwn(part,key))||Object.keys(part).some(key=>!partKeys.includes(key)))throw Error('Incomplete or unknown part: objects['+objectIndex+'].parts['+index+'].');
    const invalid=typeof part.id!=='string'||!/^[a-zA-Z0-9_-]{1,80}$/.test(part.id)||ids.has(part.id)?'id':!partShapes.has(part.shape)?'shape':!vec(part.position,-30,30)?'position':!vec(part.size,.002,30)?'size':!vec(part.rotation,-7,7)?'rotation':!materialIds.has(part.material)?'material':!finite(part.bevel,0,1)?'bevel':null;
    if(invalid)throw Error('Invalid part: objects['+objectIndex+'].parts['+index+'].'+invalid);
    ids.add(part.id);
  }
}
export function validateScene(input){
  if(typeof input?.title!=='string'||input.title.length>200||!Array.isArray(input.notes)||input.notes.length>20||input.notes.some(n=>typeof n!=='string'||n.length>1000))throw Error('Invalid title or notes.');
  if(!input||typeof input!=='object'||!Array.isArray(input.rooms)||!input.rooms.length||input.rooms.length>16)throw Error('The scene must contain 1 to 16 rooms.');
  if(!Array.isArray(input.materials)||input.materials.length>80||!input.materials.length)throw Error('Invalid materials.');
  if(!Array.isArray(input.walls)||input.walls.length>120||!Array.isArray(input.objects)||input.objects.length>160)throw Error('Cena maior que o limite.');
  const ids=new Set(),materialNames=new Set();const id=(value,names=ids)=>{if(typeof value!=='string'||!/^[a-zA-Z0-9_-]{1,80}$/.test(value)||value.endsWith('__ceiling')||names.has(value))throw Error('Invalid or duplicate ID.');names.add(value);return value;};
  const materialIds=new Set(input.materials.map(m=>m.id));
  for(const m of input.materials){id(m.id,materialNames);if(!/^#[a-fA-F0-9]{6}$/.test(m.color)||!finite(m.roughness,0,1)||typeof m.label!=='string'||m.label.length>200||!SCENE_SCHEMA.properties.materials.items.properties.role.enum.includes(m.role))throw Error('Invalid material.');if(!SCENE_SCHEMA.properties.materials.items.properties.texture.enum.includes(m.texture))throw Error('Textura desconhecida.');}
  const vec=(v,n)=>Array.isArray(v)&&v.length===n&&v.every(x=>finite(x,-100,100));
  for(const r of input.rooms){id(r.id);if(!Array.isArray(r.polygon)||r.polygon.length<3||r.polygon.length>30||!r.polygon.every(p=>vec(p,2))||!finite(r.height,1.8,8)||!materialIds.has(r.floorMaterial)||!materialIds.has(r.wallMaterial))throw Error('Invalid room floor plan.');}
  for(const w of input.walls){id(w.id);if(!vec(w.start,2)||!vec(w.end,2)||Math.hypot(w.start[0]-w.end[0],w.start[1]-w.end[1])<.05||!finite(w.height,.1,8)||!finite(w.thickness,.02,1)||!materialIds.has(w.material)||!Array.isArray(w.openings)||w.openings.length>10)throw Error('Invalid wall.');for(const o of w.openings)if(!['door','window'].includes(o.type)||!finite(o.offset,0,100)||!finite(o.width,.1,12)||!finite(o.height,.1,8)||!finite(o.bottom,0,8))throw Error('Invalid opening.');}
  let totalParts=0;
  for(const [i,o]of input.objects.entries()){id(o.id);const invalid=!allowedTypes.has(o.type)?'type':!vec(o.position,3)?'position':!Array.isArray(o.size)||o.size.length!==3||!o.size.every(x=>finite(x,.002,30))?'size':!finite(o.rotation,-7,7)?'rotation':!materialIds.has(o.material)?'material':!materialIds.has(o.secondaryMaterial)?'secondaryMaterial':!Number.isInteger(o.seats)||o.seats<1||o.seats>8?'seats':!Array.isArray(o.pillows)||o.pillows.length>12||o.pillows.some(c=>!/^#[a-fA-F0-9]{6}$/.test(c))?'pillows':null;if(invalid)throw Error('Invalid furniture: objects['+i+'].'+invalid);if(o.variant!==undefined&&o.variant!=='default'&&!variantsFor(o.type).some(v=>v.id===o.variant))throw Error('Incompatible variant: objects['+i+'].variant');o.variant=variantForObject(o);
    if(o.parts!==undefined){validateParts(o.parts,materialIds,i);totalParts+=o.parts.length;if(totalParts>600)throw Error('The scene exceeds the limit of 600 furniture parts.');}
  }
  if(!input.camera||!vec(input.camera.position,3)||!vec(input.camera.target,3)||!finite(input.camera.fov,25,100))throw Error('Invalid camera.');
  return input;
}
