import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {makeApi} from '../src/api.mjs';
import {LocalBucket} from '../src/local-bucket.mjs';
const dir=path.resolve('runtime/repair-publication-test-'+randomUUID());await fs.mkdir(dir,{recursive:true});
const bucket=new LocalBucket(dir),api=makeApi({BUCKET:bucket,WORKER_TOKEN:'worker-test',OWNER_TEST_TOKEN:'operator-test'}),id=randomUUID();
const record={id,status:'completed',provider:'codex-pro',generationEngine:'blender-mcp',revision:0,notes:[],references:[]};
const sha=b=>createHash('sha256').update(b).digest('hex');
const json=Buffer.from(JSON.stringify({asset:{version:'2.0'},meshes:[{primitives:[]}]}).padEnd(128,' ')),glb=Buffer.alloc(20+json.length);glb.writeUInt32LE(0x46546c67);glb.writeUInt32LE(2,4);glb.writeUInt32LE(glb.length,8);glb.writeUInt32LE(json.length,12);glb.writeUInt32LE(0x4e4f534a,16);json.copy(glb,20);
const headers={Authorization:'Bearer worker-test','X-Owner-Test':'operator-test'};
const call=(method='GET',body,auth=headers)=>api(new Request('https://test.local/api/worker/jobs/'+id+'/repair',{method,headers:auth,body}));
function form(extra={}){const f=new FormData();f.set('metadata',JSON.stringify({expectedSceneRevision:null,expectedRevision:0,baselineSha256:sha(glb),notes:['Focused correction; remaining room limitations recorded.'],...extra}));f.set('model',new Blob([glb]),'model.glb');f.set('preview',new Blob([Buffer.from([137,80,78,71,13,10,26,10])]),'preview.png');f.set('blend',new Blob(['BLENDER-test']),'scene.blend');return f;}
try{
 await bucket.put('projects/'+id+'.json',JSON.stringify(record));await bucket.put('results/'+id+'/model.glb',glb);
 assert.equal((await call('GET',undefined,{})).status,401);assert.equal((await call('GET',undefined,{Authorization:headers.Authorization})).status,403);assert.equal((await call('GET',undefined,{'X-Owner-Test':'operator-test'})).status,401);
 assert.equal((await(await call()).json()).baselineSha256,sha(glb));assert.equal((await call('POST',form({baselineSha256:'wrong'}))).status,409);
 await bucket.put('projects/'+id+'.json',JSON.stringify({...record,edits:{objects:[{name:'changed'}]}}));assert.equal((await call('POST',form())).status,409);await bucket.put('projects/'+id+'.json',JSON.stringify(record));
 const saved=await call('POST',form());assert.equal(saved.status,200);const revision=(await saved.json()).sceneRevision;assert.ok(revision);assert.deepEqual(Buffer.from(await(await bucket.get('results/'+id+'/model.glb')).arrayBuffer()),glb);
 assert.equal((await call('POST',form())).status,409);assert.ok(await bucket.head('results/'+id+'/versions/'+revision+'/scene.blend'));
 console.log('PASS: local operator repair requires both private capabilities; changed geometry/saved edits/stale revisions rejected; original assets retained and new version committed atomically.');
}finally{assert.ok(dir.startsWith(path.resolve('runtime')+path.sep));await fs.rm(dir,{recursive:true,force:true});}
