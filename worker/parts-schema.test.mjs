import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {SCENE_SCHEMA,validateScene} from './scene-schema.mjs';
import {applySceneConstraints} from './scene-constraints.mjs';
import {providerSceneSchema} from './providers.mjs';

const fixture=JSON.parse(await fs.readFile(new URL('./fixtures/testspec.json',import.meta.url),'utf8'));
assert.equal(SCENE_SCHEMA.properties.objects.items.required.includes('parts'),false);assert.equal(providerSceneSchema('codex-pro').properties.objects.items.required.includes('parts'),true);assert.equal(SCENE_SCHEMA.properties.objects.items.required.includes('parts'),false);
const part=(overrides={})=>({id:'seat_piece',shape:'cushion',position:[0,.25,0],size:[.7,.15,.6],rotation:[0,0,0],material:fixture.materials[0].id,bevel:.08,...overrides});
const sceneWithParts=parts=>{const scene=structuredClone(fixture);scene.objects[0].parts=parts;return scene;};
const rejects=(change,pattern)=>{const scene=sceneWithParts([part()]);change(scene.objects[0].parts,scene);assert.throws(()=>validateScene(scene),pattern);};

const objectsSchema=SCENE_SCHEMA.properties.objects.items,partsSchema=objectsSchema.properties.parts;
assert.ok(!objectsSchema.required.includes('parts'));
assert.equal(partsSchema.maxItems,48);assert.equal(partsSchema.minItems,0);assert.equal(partsSchema.items.additionalProperties,false);
assert.deepEqual([...partsSchema.items.required].sort(),['bevel','id','material','position','rotation','shape','size']);
assert.deepEqual(partsSchema.items.properties.shape.enum,['roundedBox','cushion','cylinder','rod']);
assert.equal(validateScene(structuredClone(fixture)).objects[0].parts,undefined);
assert.deepEqual(validateScene(sceneWithParts([])).objects[0].parts,[]);
for(const shape of partsSchema.items.properties.shape.enum)validateScene(sceneWithParts([part({shape})]));
validateScene(sceneWithParts([part({position:[-30,0,30],size:[.002,30,.01],rotation:[-7,0,7],bevel:0}),part({id:'max_bevel',bevel:1})]));
const sameIds=sceneWithParts([part()]);sameIds.objects[1].parts=[part()];validateScene(sameIds);

for(const id of ['', 'x'.repeat(81),'../piece','piece with space','peça','<script>'])rejects(parts=>{parts[0].id=id;},/\.id/);
rejects(parts=>parts.push(part()),/\.id/);
for(const shape of ['box','mesh','eval','',null])rejects(parts=>{parts[0].shape=shape;},/\.shape/);
for(const key of partsSchema.items.required)rejects(parts=>{delete parts[0][key];},/Incomplete/);
rejects(parts=>{parts[0].script='anything';},/unknown part/);
rejects(parts=>{const inherited=Object.create({bevel:.1});Object.assign(inherited,parts[0]);delete inherited.bevel;parts[0]=inherited;},/Incomplete/);
for(const value of [null,{},'piece'])assert.throws(()=>validateScene(sceneWithParts(value)),/Invalid parts/);
for(const value of [null,[],5])assert.throws(()=>validateScene(sceneWithParts([value])),/Incomplete or unknown part/);
for(const [key,values]of [
  ['position',[[31,0,0],[-30.001,0,0],[0,0],[0,0,0,0],[0,NaN,0],[0,Infinity,0],['0',0,0],new Array(3)]],
  ['size',[[0,1,1],[.001,1,1],[30.001,1,1],[-1,1,1],[1,1],[1,1,NaN]]],
  ['rotation',[[7.001,0,0],[-7.001,0,0],[0,NaN,0],[0,Infinity,0],[0,0],['0',0,0]]],
  ['bevel',[-.01,1.01,NaN,Infinity,'0',null]],
  ['material',['not_a_scene_material',null,1,{}]]
])for(const value of values)rejects(parts=>{parts[0][key]=value;},new RegExp('\\.'+key));

const maxObject=sceneWithParts(Array.from({length:48},(_,index)=>part({id:'piece_'+index})));
validateScene(maxObject);maxObject.objects[0].parts.push(part({id:'piece_49'}));assert.throws(()=>validateScene(maxObject),/maximum 48/);
const maxScene=structuredClone(fixture);maxScene.objects=Array.from({length:13},(_,index)=>({...structuredClone(fixture.objects[0]),id:'parts_fixture_'+index,parts:Array.from({length:index<12?48:24},(_,piece)=>part({id:'piece_'+piece}))}));
validateScene(maxScene);assert.equal(maxScene.objects.reduce((sum,object)=>sum+object.parts.length,0),600);
maxScene.objects[12].parts.push(part({id:'piece_25'}));assert.throws(()=>validateScene(maxScene),/600 furniture parts/);

const approved=sceneWithParts([part({material:'part_only_material'})]);
approved.materials.push({...structuredClone(fixture.materials[0]),id:'part_only_material'});approved.objects[2].parts=[];validateScene(approved);
const approvedBefore=structuredClone(approved);
const candidate=structuredClone(approved);candidate.objects[0].parts=[part({id:'replacement',position:[5,5,5],size:[2,2,2],shape:'rod',rotation:[1,2,3],bevel:.7})];candidate.objects[1].parts=[part()];candidate.objects[2].parts=[part()];candidate.materials=candidate.materials.filter(material=>material.id!=='part_only_material');candidate.objects.push({...structuredClone(candidate.objects[0]),id:'extra_furniture'});
for(const reconstructionMode of ['faithful','proposal']){
  const constrained=applySceneConstraints(candidate,{approvedScene:approved,reviewApproved:true,reconstructionMode});
  assert.deepEqual(constrained.objects[0].parts,approvedBefore.objects[0].parts);
  assert.equal(Object.hasOwn(constrained.objects[1],'parts'),false);
  assert.deepEqual(constrained.objects[2].parts,[]);
  assert.deepEqual(constrained.objects.map(object=>object.id),approved.objects.map(object=>object.id));
  assert.ok(constrained.materials.some(material=>material.id==='part_only_material'));
  assert.notEqual(constrained.objects[0].parts,approved.objects[0].parts);
  constrained.objects[0].parts[0].position[0]=9;assert.deepEqual(approved,approvedBefore);
}
const beforeApproval=applySceneConstraints(candidate,{approvedScene:approved,reviewApproved:false,reconstructionMode:'faithful'});
assert.equal(beforeApproval.objects[0].parts[0].id,'replacement');
console.log('PASS: optional legacy-compatible furniture parts; strict finite geometry and material references; per-object IDs; 48/600 resource bounds; approved parts/absence frozen and required materials restored.');
