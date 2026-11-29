import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {LocalBucket} from '../src/local-bucket.mjs';
import {makeApi} from '../src/api.mjs';
import {createProViewRoutes} from './pro-view-routes.mjs';
import {processJob} from './run.mjs';
import {reviewMcpCode} from './mcp-job.mjs';
const root=path.resolve('.'),dir=path.resolve('runtime/assisted-test-'+randomUUID());await fs.mkdir(dir,{recursive:true});
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aDRsAAAAASUVORK5CYII=','base64'),sha=createHash('sha256').update(png).digest('hex');
const owner='rs_session='+randomUUID(),stranger='rs_session='+randomUUID(),api=makeApi({BUCKET:new LocalBucket(path.join(dir,'bucket')),WORKER_TOKEN:'worker',OWNER_TEST_TOKEN:'owner'});
async function call(route,method='GET',body,headers={}){const h={Cookie:owner,...headers};if(body&&!Buffer.isBuffer(body)){h['Content-Type']='application/json';body=JSON.stringify(body);}const r=await api(new Request('https://roomstage.test'+route,{method,body,headers:h}));return {status:r.status,data:await r.json()};}
let viewDir,mcpDir;
try{
 const routes=createProViewRoutes({root:dir,generator:async({jobDir,referencePath,onProgress})=>{viewDir=jobDir;assert.deepEqual(await fs.readFile(referencePath),png);await onProgress({completed:2});const views=[];for(const id of ['left','right','elevated','detail']){const name='synthetic-'+id+'.png';await fs.writeFile(path.join(jobDir,name),png);views.push({name,path:path.join(jobDir,name),label:id,sourceSha256:sha,sha256:sha,generationId:'fixture-'+id});}return views;}});
 const request=(route,method='GET',body,cookie=owner)=>routes(new Request('http://127.0.0.1:3003'+route,{method,headers:{Cookie:cookie,'Content-Type':'image/png'},body}));
 assert.equal((await routes(new Request('https://public.test/api/pro/views',{method:'POST',body:png}))).status,403);
 const started=await request('/api/pro/views','POST',png);assert.equal(started.status,202);const generatedId=(await started.json()).id;
 assert.equal((await request('/api/pro/views/'+generatedId,'GET',undefined,stranger)).status,404);
 let record;for(let n=0;n<500;n++){record=await (await request('/api/pro/views/'+generatedId)).json();if(record.status!=='generating')break;await new Promise(r=>setTimeout(r,10));}
 assert.equal(record.status,'completed',record.error||record.stage);
 assert.equal(record.views.length,4);assert.equal(record.completed,4);assert.equal('path'in record.views[0],false);assert.equal('ownerHash'in record,false);
 assert.equal((await request(record.views[0].url)).status,200);
 assert.equal((await request(record.views[0].url,'GET',undefined,stranger)).status,404);
 const p=(await call('/api/projects','POST',{title:'Assisted fixture'})).data,prefix='/api/projects/'+p.id;
 await call(prefix+'/references','POST',png,{'Content-Type':'image/png'});
 assert.equal((await call(prefix+'/references?origin=generated&sourceSha256='+sha+'&generationId=test','POST',png,{'Content-Type':'image/png'})).status,403);
 assert.equal((await call(prefix+'/references?origin=generated&sourceSha256='+'0'.repeat(64)+'&generationId=test','POST',png,{'Content-Type':'image/png','X-Owner-Test':'owner'})).status,400);
 await call('/api/worker/heartbeat','POST',{publicKey:'fixture',engines:['spec','blender-mcp']},{Authorization:'Bearer worker'});
 assert.equal((await call(prefix+'/generate','POST',{provider:'codex-pro',model:'gpt-6-astra',referenceMode:'assisted','generationEngine':'blender-mcp'},{'X-Owner-Test':'owner'})).status,400);
 for(let i=0;i<5;i++)assert.equal((await call(prefix+'/references','POST',png,{'Content-Type':'image/png'})).status,201);
 assert.equal((await call(prefix+'/references','POST',png,{'Content-Type':'image/png'})).status,400);
 for(let i=0;i<4;i++)assert.equal((await call(prefix+'/references?origin=generated&sourceSha256='+sha+'&generationId=fixture-'+i,'POST',png,{'Content-Type':'image/png','X-Owner-Test':'owner'})).status,201);
 assert.equal((await call(prefix+'/references?origin=generated&sourceSha256='+sha+'&generationId=extra','POST',png,{'Content-Type':'image/png','X-Owner-Test':'owner'})).status,400);
 const queued=await call(prefix+'/generate','POST',{provider:'codex-pro',model:'gpt-6-astra',referenceMode:'assisted',generationEngine:'blender-mcp',reviewBeforeBuild:true},{'X-Owner-Test':'owner'});assert.equal(queued.status,202);assert.equal(queued.data.reviewBeforeBuild,false);
 const job=(await call('/api/worker/claim','POST',{}, {Authorization:'Bearer worker'})).data.job;assert.equal(job.references.length,10);assert.equal(job.referenceMode,'assisted');assert.equal(job.generationEngine,'blender-mcp');assert.equal(job.keyBox,null);assert.equal(job.references.filter(r=>r.hypothetical).length,4);
 const originalRefs=job.references.slice(0,1),updates=[],uploads=[];let builderCalls=0;
 const result=await processJob({...job,id:'mcp-fixture-'+randomUUID(),references:[originalRefs[0],job.references[6]]},{privateKey:null,proCheck:async()=>({available:true}),client:async(route,options)=>{if(options.method==='GET')return new Response(png);if(options.bytes)uploads.push(route.split('/').at(-1));if(options.json)updates.push(options.json);return {ok:true};},generator:async()=>{throw Error('Spec generator must not execute.');},builder:async()=>{throw Error('SceneSpec builder must not execute.');},mcpBuilder:async args=>{builderCalls++;mcpDir=args.jobDir;assert.equal(args.references[1].origin,'generated');assert.equal(args.imagePaths.length,2);await args.onProgress({stage:'fixture MCP'});for(const name of ['model.glb','preview.png','scene.blend'])await fs.writeFile(path.join(args.jobDir,name),png);return {metadata:{bounds:{min:[0,0,0],max:[4,3,4]},camera:{position:[1,1,1],target:[2,1,2]},editableObjects:[{}]},usage:{provider:'codex-pro',subscription:true,mode:'direct-blender-mcp'},notes:['Fixture synthetic hypotheses']};}});
 assert.equal(result.engine,'blender-mcp');assert.equal(builderCalls,1);assert.deepEqual(uploads,['model.glb','preview.png','scene.blend']);assert.equal(updates.at(-1).status,'completed');assert.equal(updates.at(-1).usage[0].subscription,true);
 const denied=await reviewMcpCode({code:'import subprocess',jobDir:dir,runJson:async input=>{assert.match(input.prompt,/import subprocess/);return {allow:false,reason:'External process'};}});assert.equal(denied.allow,false);
 const workerPrefix='/api/worker/jobs/'+job.id,workerHeaders={Authorization:'Bearer worker','X-Job-Lease':job.lease};
 assert.equal((await call(workerPrefix+'/update','POST',{status:'failed',error:'Delivery failed',errorCode:'BLENDER_FAILED'},workerHeaders)).status,200);
 assert.equal((await call(workerPrefix+'/recover','POST',{references:job.references})).status,401);
 assert.equal((await call(workerPrefix+'/recover','POST',{references:[]},{Authorization:'Bearer worker'})).status,409);
 const recovered=await call(workerPrefix+'/recover','POST',{references:job.references},{Authorization:'Bearer worker'});assert.equal(recovered.status,200);assert.notEqual(recovered.data.lease,job.lease);
 assert.equal((await call('/api/worker/claim','POST',{}, {Authorization:'Bearer worker'})).data.job,null);
 assert.equal((await call(workerPrefix+'/assets/model.glb','PUT',png,workerHeaders)).status,409);
 const recoveredHeaders={Authorization:'Bearer worker','X-Job-Lease':recovered.data.lease};
 await call(workerPrefix+'/assets/model.glb','PUT',Buffer.from('glTF'),recoveredHeaders);
 assert.equal((await call(workerPrefix+'/update','POST',{status:'completed',scene:{bounds:{min:[0,0,0],max:[4,3,4]}},notes:['Visual review still needs revision.']},recoveredHeaders)).status,200);
 const saved=(await call(prefix)).data;assert.equal(saved.status,'completed');assert.equal(saved.error,null);assert.equal(saved.errorCode,null);assert.match(saved.notes[0],/needs revision/);
 assert.equal((await call(prefix,'GET',undefined,{Cookie:stranger})).status,403);
 assert.equal((await call(workerPrefix+'/recover','POST',{references:job.references},{Authorization:'Bearer worker'})).status,409);
 console.log('PASS: private loopback image jobs; owner isolation; photo provenance; 6 originals + 4 hypotheses; Pro-only assisted MCP; no key or SceneSpec fallback.');
}finally{
 for(const target of [dir,mcpDir].filter(Boolean)){assert.ok(path.resolve(target).startsWith(path.resolve('runtime')+path.sep));await fs.rm(target,{recursive:true,force:true});}
}
