import assert from 'node:assert/strict';import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';import {randomUUID,createHash} from 'node:crypto';
import {makeApi} from './src/api.mjs';import {LocalBucket} from './src/local-bucket.mjs';import {candidateReviewMarkup} from './public/candidate-review.mjs';
const root=await fs.mkdtemp(path.join(os.tmpdir(),'arkbot-candidate-')),bucket=new LocalBucket(root),cookie=randomUUID(),other=randomUUID(),id=randomUUID(),lease='job-lease',ownerHash=createHash('sha256').update(cookie).digest('hex');
const api=makeApi({BUCKET:bucket,WORKER_TOKEN:'worker',ARKBOT_REQUIRE_ACCOUNT:'0'});
const call=async(route,{method='GET',body,worker=false,session=cookie}={})=>{const r=await api(new Request('https://test.example'+route,{method,headers:{Cookie:'rs_session='+session,Origin:'https://test.example',...(worker?{Authorization:'Bearer worker','X-Job-Lease':lease}:{}),...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined}));return {status:r.status,data:r.headers.get('content-type')?.includes('json')?await r.json():null};};
try{
 await bucket.put('projects/'+id+'.json',JSON.stringify({id,ownerHash,status:'processing',lease,references:[],title:'Room',createdAt:new Date().toISOString(),progress:70}));await bucket.put('results/'+id+'/model.glb','candidate');await bucket.put('queue/'+id+'.json',JSON.stringify({id}));
 const usage={estimatedTokenCostUsd:4,complete:true};await call('/api/worker/jobs/'+id+'/update',{method:'POST',worker:true,body:{usage:[usage]}});
 assert.equal((await call('/api/worker/jobs/'+id+'/update',{method:'POST',worker:true,body:{status:'needs_review',scene:{bounds:{},camera:{}},qualityReview:{summary:'Sofa needs review'},usage:[usage]}})).status,200);
 let p=(await call('/api/projects/'+id)).data;assert.equal(p.status,'needs_review');assert.equal(p.published,false);assert.equal(p.usage[0].estimatedTokenCostUsd,4);assert.equal(await bucket.head('queue/'+id+'.json'),null);
 assert.equal((await call('/api/projects/'+id,{session:other})).status,403);assert.equal((await call('/api/projects/'+id+'/visibility',{method:'POST',body:{published:true}})).status,409);
 assert.equal((await call('/api/projects/'+id+'/accept-candidate',{method:'POST',session:other,body:{}})).status,403);
 const accepted=await call('/api/projects/'+id+'/accept-candidate',{method:'POST',body:{}});assert.equal(accepted.status,200);p=accepted.data;assert.equal(p.status,'completed');assert.equal(p.published,false);assert.equal(p.reviewAcceptance.automatedStatus,'needs_revision');assert.equal(p.qualityReview.summary,'Sofa needs review');assert.equal((await call('/api/projects/'+id+'/accept-candidate',{method:'POST',body:{}})).status,409);
 const escape=x=>String(x).replaceAll('<','&lt;').replaceAll('"','&quot;');assert.ok(!candidateReviewMarkup({qualityReview:{summary:'<script>bad</script>'},scene:{thumbnail:'/preview.png'}},escape).includes('<script>'));
 const draft=randomUUID();await bucket.put('projects/'+draft+'.json',JSON.stringify({id:draft,ownerHash,status:'draft',references:[{name:randomUUID()+'.png',kind:'photo',origin:'uploaded'}],createdAt:new Date().toISOString()}));
 await call('/api/worker/heartbeat',{method:'POST',worker:true,body:{publicKey:'test-key',engines:['blender-mcp-api'],platform:{enabled:false}}});
 const generation={provider:'openai',model:'gpt-6-astra',generationEngine:'blender-mcp',keyBox:{wrappedKey:'sealed',iv:'sealed',ciphertext:'sealed'}};
 assert.equal((await call('/api/projects/'+draft+'/generate',{method:'POST',body:{...generation,depthMode:'invalid'}})).status,400);
 assert.equal((await call('/api/projects/'+draft+'/generate',{method:'POST',body:{...generation,depthMode:'photo-only'}})).status,202);
 const claim=await call('/api/worker/claim',{method:'POST',worker:true,body:{}});assert.equal(claim.data.job.depthMode,'photo-only');
 console.log('PASS: private review candidate delivery, usage preservation, dequeue, cross-account denial, sharing blocked before explicit owner acceptance, unchanged automated verdict and escaped review UI.');
}finally{await fs.rm(root,{recursive:true,force:true});}
