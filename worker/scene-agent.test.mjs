import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import * as THREE from '../public/vendor/build/three.module.js';
import {sceneCatalog,validateAgentActions,applySceneActions} from '../public/agent-scene.mjs';
import {planSceneEdit} from './scene-agent.mjs';
import {createSceneAgentRoutes} from './scene-agent-routes.mjs';
import {normalizeSceneSemantics} from '../public/scene-semantics.mjs';
import {validCatalog} from './scene-agent-routes.mjs';
// Astra's newer exports mark parents with semanticGroup, without editable flags.
// They must produce a nonempty chat catalog without exposing the whole architecture as furniture.
const exported=new THREE.Group(),architecture=new THREE.Group(),media=new THREE.Group();
architecture.name='Architecture';architecture.userData.semanticGroup='Architecture';
media.name='Media wall and cabinetry';media.userData.semanticGroup=media.name;
const floor=new THREE.Mesh(new THREE.BoxGeometry(4,.1,6));floor.name='Floor';architecture.add(floor);
const tv=new THREE.Mesh(new THREE.BoxGeometry(1.4,.8,.05));tv.name='TV glass screen';media.add(tv);exported.add(architecture,media);
normalizeSceneSemantics(exported);normalizeSceneSemantics(exported);
const editable=[];exported.traverse(n=>{if(n.userData.editable)editable.push(n);});
assert.equal(editable.length,2);assert.equal(architecture.userData.editable,undefined);assert.equal(floor.userData.kind,'floor');assert.equal(media.userData.kind,'furniture');
const exportedCatalog=sceneCatalog(editable);assert.ok(validCatalog(exportedCatalog));assert.ok(exportedCatalog.objects.some(o=>o.name===media.name));
const wall=new THREE.Mesh(new THREE.BoxGeometry(4,3,.15),new THREE.MeshStandardMaterial({color:'#eee8df'}));wall.name='Wall';wall.userData.kind='wall';
const sofa=new THREE.Group();sofa.name='Sofa';sofa.userData.kind='furniture';
for(const [name,color]of [['Fabric','#d9ccb0'],['Pillow','#35674c']]){const m=new THREE.Mesh(new THREE.BoxGeometry(2,1,1),new THREE.MeshStandardMaterial({name,color}));m.position.y=.5;sofa.add(m);}
const objects=[wall,sofa],catalog=sceneCatalog(objects,{selected:sofa});
const color={type:'color',objectId:'o1',materialIds:['m1'],color:'#b96d50'};
applySceneActions(objects,[color]);assert.equal(sofa.children[1].material.color.getHexString(),'b96d50');assert.equal(sofa.children[0].material.color.getHexString(),'d9ccb0');
const original=wall.material.color.getHexString();assert.throws(()=>applySceneActions(objects,[{...color,objectId:'o0',materialIds:['m0']},{type:'move',objectId:'o0',position:[2,0,0]}]));assert.equal(wall.material.color.getHexString(),original,'invalid batch must not partially recolor a wall');
assert.throws(()=>validateAgentActions(catalog,[{...color,materialIds:['made-up']} ]));assert.throws(()=>validateAgentActions(catalog,[{type:'move',objectId:'o1',position:[NaN,0,0]}]));
applySceneActions(objects,[{type:'resize',objectId:'o1',dimensions:[3,2,1]}]);assert.ok(Math.abs(new THREE.Box3().setFromObject(sofa).min.y)<1e-6);assert.deepEqual(sceneCatalog(objects).objects[1].dimensions,[3,2,1]);
const root=await fs.mkdtemp(path.join(os.tmpdir(),'roomstage-agent-'));await fs.mkdir(path.join(root,'runtime/jobs'),{recursive:true});
try{
 let resolve;let calls=0;const planner=async()=>{calls++;return await new Promise(r=>resolve=r);};
 const handler=createSceneAgentRoutes({root,authorizeProject:async id=>id==='demo:test-room',planner});
 const session=randomUUID(),other=randomUUID(),body={projectId:'demo:test-room',message:'Mude a almofada',catalog,history:[],fingerprint:'a'.repeat(64)};
 const request=(route,method='GET',data,cookie=session,origin='http://127.0.0.1:3004')=>handler(new Request('http://127.0.0.1:3004/api/pro/agent'+route,{method,headers:{Cookie:'rs_session='+cookie,Origin:origin,'Content-Type':'application/json'},...(data?{body:JSON.stringify(data)}:{})}));
 assert.equal((await request('','POST',body,session,'https://attacker.test')).status,403);
 assert.equal((await request('','POST',{...body,projectId:randomUUID()})).status,403);
 const empty=await request('','POST',{...body,catalog:{objects:[]}});assert.equal(empty.status,400);assert.equal((await empty.json()).code,'INVALID_SCENE_CATALOG');
 const badMessage=await request('','POST',{...body,message:'x'.repeat(2001)});assert.equal(badMessage.status,400);assert.match((await badMessage.json()).error,/2.000/);
 const exportedJob=await request('','POST',{...body,catalog:exportedCatalog});assert.equal(exportedJob.status,202);resolve({reply:'Cena reconhecida.',actions:[],model:'gpt-6-astra'});await new Promise(r=>setTimeout(r,20));calls=0;
 const concurrent=await Promise.all([request('','POST',body),request('','POST',body)]);assert.deepEqual(concurrent.map(r=>r.status).sort(),[202,409]);const job=await concurrent.find(r=>r.status===202).json();
 assert.equal((await request('','POST',body)).status,409);assert.equal((await request('/'+job.id,'GET',null,other)).status,404);
 resolve({reply:'Cor pronta.',actions:[color],model:'gpt-6-astra'});await new Promise(r=>setTimeout(r,20));const completed=await (await request('/'+job.id)).json();assert.equal(completed.status,'completed');assert.equal(completed.fingerprint,body.fingerprint);assert.equal(completed.model,'gpt-6-astra');assert.equal(calls,1);
 await planSceneEdit({jobDir:path.join(root,'runtime/jobs',job.id),message:'Troque a almofada',catalog,history:[{role:'user',text:'Mantenha o sofá.'}],planner:async input=>{assert.ok(input.prompt.includes('Mantenha o sofá'));return {reply:'Almofada ajustada.',actions:[color]};}});
 await assert.rejects(planSceneEdit({jobDir:path.join(root,'runtime/jobs',job.id),message:'Mude',catalog,planner:async()=>({reply:'Mudei',actions:[{...color,objectId:'fake'}]})}));
}finally{await fs.rm(root,{recursive:true,force:true});}
console.log('PASS: scene-agent targeted materials, atomic batches, resize floor contact, Pro-only planner, conversation context, session ownership, CSRF, concurrent jobs and revision propagation. No model calls.');
