import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {makeApi} from './src/api.mjs';
import {LocalBucket} from './src/local-bucket.mjs';
const dir=path.resolve('runtime/scene-revision-test-'+randomUUID());await fs.mkdir(dir,{recursive:true});
const bucket=new LocalBucket(dir),api=makeApi({BUCKET:bucket}),session=randomUUID(),id=randomUUID(),share=randomUUID();
const doc=Buffer.from(JSON.stringify({asset:{version:'2.0'},meshes:[{primitives:[]}],nodes:[{mesh:0}]}).padEnd(128,' ')),glb=Buffer.alloc(20+doc.length);glb.writeUInt32LE(0x46546c67,0);glb.writeUInt32LE(2,4);glb.writeUInt32LE(glb.length,8);glb.writeUInt32LE(doc.length,12);glb.writeUInt32LE(0x4e4f534a,16);doc.copy(glb,20);
const record={id,title:'Editable room',ownerHash:createHash('sha256').update(session).digest('hex'),status:'completed',references:[],scene:{bounds:{min:[0,0,0],max:[4,3,5]}},revision:0,createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),shareId:share,published:true,edits:{objects:[]}};
await bucket.put('projects/'+id+'.json',JSON.stringify(record));await bucket.put('results/'+id+'/model.glb','original');await bucket.put('results/'+id+'/preview.png','original-preview');
function form(expected=null,bytes=glb){const data=new FormData();data.set('metadata',JSON.stringify({expectedSceneRevision:expected}));data.set('model',new Blob([bytes],{type:'model/gltf-binary'}),'model.glb');return data;}
const put=(body,cookie=session)=>api(new Request('https://roomstage.test/api/projects/'+id+'/scene',{method:'PUT',headers:{Cookie:'rs_session='+cookie,Origin:'https://roomstage.test'},body}));
try{
 assert.equal((await put(form(),randomUUID())).status,403);
 assert.equal((await put(form(null,Buffer.from('bad')))).status,400);
 const saved=await put(form());assert.equal(saved.status,200);const state=await saved.json();assert.ok(state.sceneRevision);
 const after=await(await bucket.get('projects/'+id+'.json')).json();assert.equal(after.assetRevision,state.sceneRevision);assert.equal(after.edits,null);
 assert.equal(await new Response((await bucket.get('results/'+id+'/model.glb')).body).text(),'original','previous geometry remains recoverable');
 const view=await api(new Request('https://roomstage.test/api/projects/'+id+'/assets/model.glb?share='+share,{headers:{Cookie:'rs_session='+randomUUID()}}));assert.equal(view.status,200);assert.deepEqual(Buffer.from(await view.arrayBuffer()),glb);
 const preview=await api(new Request('https://roomstage.test/api/projects/'+id+'/assets/preview.png',{headers:{Cookie:'rs_session='+session}}));assert.equal(await preview.text(),'original-preview');
 const owned=await(await api(new Request('https://roomstage.test/api/projects/'+id,{headers:{Cookie:'rs_session='+session}}))).json();assert.ok(owned.scene.glb.includes('v='+state.sceneRevision));
 assert.equal((await put(form())).status,409,'stale geometry base cannot overwrite the new version');
 const concurrent=await Promise.all([put(form(state.sceneRevision)),put(form(state.sceneRevision))]);assert.deepEqual(concurrent.map(r=>r.status).sort(),[200,409]);
 assert.equal((await api(new Request('https://roomstage.test/api/pro/agent'))).status,404);
}finally{const relative=path.relative(path.resolve('runtime'),dir);assert.ok(relative.startsWith('scene-revision-test-')&&!relative.includes(path.sep));await fs.rm(dir,{recursive:true,force:true});}
console.log('PASS: owner-only geometry commits, atomic version switch, stale/concurrent protection, previous mesh retained, shared model update, preview fallback and Pro route privacy.');
