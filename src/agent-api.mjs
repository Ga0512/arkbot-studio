import {listObjects} from './storage-list.mjs';
import {validAgentCatalog,validateAgentActions} from '../public/agent-catalog.mjs';
import {sceneRevisionFiles} from './scene-revision.mjs';
import {releaseReservation,settleCredits} from './billing.mjs';
const allowedFiles=['baseline.glb','model.glb','preview.png','scene.blend'];
export async function agentApi({request,url,path,bucket,ownerHash,ownerHashes=new Set([ownerHash]),respond,project,owns,read,write,random,workerAuth,requirePublicAccount=()=>{},reservePlatform,reservePaidCredits,billing,stripeReady=false,authenticated=false}){
 const enqueue=path.match(/^\/api\/projects\/([a-f0-9-]{36})\/agent$/),poll=path.match(/^\/api\/agent\/([a-f0-9-]{36})(?:\/(baseline\.glb|model\.glb|preview\.png|scene\.blend))?$/),work=path.match(/^\/api\/worker\/agent\/([a-f0-9-]{36})\/(request|baseline\.glb|model\.glb|preview\.png|scene\.blend|update)$/);
 const output=r=>({id:r.id,status:['queued','processing'].includes(r.status)?'thinking':r.status,stage:r.stage,projectId:r.projectId,fingerprint:r.fingerprint,error:r.error||null,usage:r.usage||null,...(r.result||{})});
 const worker=()=>read(bucket,'system/worker.json');
 const releaseActive=async r=>{const k='agent-active/'+r.ownerHash+'.json',lock=await read(bucket,k);if(lock?.data.id===r.id)await write(bucket,k,{id:r.id,until:0},lock.etag);};
 if(enqueue&&request.method==='POST'){
  requirePublicAccount();
  const {data:p}=await project(enqueue[1]);if(!owns(p))return respond({error:'Only the owner can edit this space.'},403);if(p.status!=='completed')return respond({error:'Complete the space before editing it.'},409);ownerHash=p.ownerHash;
  const w=(await worker())?.data;if(!w||Date.now()-w.lastSeen>90000||!w.engines?.includes('blender-mcp-api'))return respond({error:'The AI edit processor is offline.'},503);
  let form,data,baseline;try{if(Number(request.headers.get('Content-Length')||0)>47*1024*1024)throw Error('Scene too large.');form=await request.formData();const raw=form.get('request');if(typeof raw!=='string'||raw.length>1000000)throw Error('Invalid request.');data=JSON.parse(raw);const glb=new FormData();glb.set('model',form.get('scene'));baseline=(await sceneRevisionFiles(glb))[0];}catch{return respond({error:'Upload the current self-contained GLB, up to 45 MB.'},400);}
  if(data.projectId!==p.id||typeof data.message!=='string'||!data.message.trim()||data.message.length>2000||!validAgentCatalog(data.catalog)||! /^[a-f0-9]{64}$/.test(data.fingerprint||''))return respond({error:'Send a valid scene and a message of up to 2,000 characters.'},400);
  if(!Array.isArray(data.history)||data.history.length>12||data.history.some(x=>!['user','assistant'].includes(x.role)||typeof x.text!=='string'||x.text.length>3000))return respond({error:'Invalid conversation history.'},400);
  if(data.image&&(typeof data.image!=='string'||data.image.length>800000||! /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(data.image)))return respond({error:'Invalid scene preview.'},400);
  const platform=data.provider==='platform';if(!['openai','platform'].includes(data.provider)||data.model!=='gpt-6-astra')return respond({error:'AI editing requires GPT-6 Astra with your API key or ArkBot.'},400);
  if(platform&&!w.platform?.enabled)return respond({error:'ArkBot-funded editing is not configured.'},503);if(platform&&!authenticated)return respond({error:'Sign in and choose an active credit plan to edit with ArkBot.'},401);
  if(platform&&data.keyBox||!platform&&(!data.keyBox||!['wrappedKey','iv','ciphertext'].every(k=>typeof data.keyBox[k]==='string'&&data.keyBox[k].length<4096)))return respond({error:'Connect your API key or choose ArkBot.'},400);
  const activeKey='agent-active/'+ownerHash+'.json',active=await read(bucket,activeKey);if(active?.data.until>Date.now())return respond({error:'Wait for your current edit to finish.'},409);
  const id=random();if(!await write(bucket,activeKey,{id,until:Date.now()+20*60*1000},active?.etag??null))return respond({error:'Another edit was just submitted.'},409);
  let billingReservation=null;try{
   if(platform){const paidSubscription=Boolean(stripeReady&&billing?.planKey&&billing.periodEnd*1000>Date.now());if(paidSubscription){if(billing.status!=='active')throw Object.assign(Error('Your subscription is not active. Update its payment method or choose another plan.'),{status:402});const reserved=await reservePaidCredits('edit-'+id,'edit',6);billingReservation={id:'edit-'+id,credits:reserved.creditsReserved,maxUsd:5,reservationUsd:6};}else await reservePlatform(Math.min(1000,w.platform.dailyLimit||0));}
   const record={id,ownerHash,projectId:p.id,fingerprint:data.fingerprint,status:'queued',stage:'Queued for GPT-6 Astra',provider:data.provider,model:data.model,keyBox:platform?null:data.keyBox,message:data.message.trim(),catalog:data.catalog,history:data.history,image:data.image||null,createdAt:new Date().toISOString(),billingReservation};
   await bucket.put('agent-files/'+id+'/baseline.glb',baseline.bytes,{httpMetadata:{contentType:'model/gltf-binary'}});await write(bucket,'agent-jobs/'+id+'.json',record);await write(bucket,'agent-queue/'+id+'.json',{id});await write(bucket,'agent-project/'+p.id+'/'+id+'.json',{id});return respond(output(record),202);
  }catch(error){if(billingReservation)await releaseReservation(bucket,{owner:ownerHash,id:billingReservation.id}).catch(()=>{});await releaseActive({id,ownerHash});throw error;}
 }
 if(poll&&request.method==='GET'){
  const r=(await read(bucket,'agent-jobs/'+poll[1]+'.json'))?.data;if(!r)return respond({error:'Conversation not found.'},404);
  let current;try{current=await project(r.projectId);}catch{return respond({error:'Conversation not found.'},404);}if(!owns(current.data))return respond({error:'Conversation not found.'},404);
  if(poll[2]){if(r.status!=='completed'||r.result?.mode!=='blender-mcp')return respond({error:'Edit file unavailable.'},404);const f=await bucket.get('agent-files/'+r.id+'/'+poll[2]);if(!f)return respond({error:'File not found.'},404);return new Response(f.body,{headers:{'Content-Type':poll[2].endsWith('.glb')?'model/gltf-binary':poll[2].endsWith('.png')?'image/png':'application/octet-stream','Cache-Control':'private,no-store'}});}
  if(r.status==='processing'&&r.leaseUntil<Date.now())return respond({...output(r),status:'failed',error:'The processor disconnected. Your scene was preserved; this edit will not be repeated automatically.'});return respond(output(r));
 }
 if(path==='/api/worker/agent/claim'&&request.method==='POST'){
  if(!workerAuth())return respond({error:'Unauthorized.'},401);
  for(const item of(await listObjects(bucket,{prefix:'agent-queue/',limit:100})).objects){const id=item.key.split('/').pop().replace('.json',''),e=await read(bucket,'agent-jobs/'+id+'.json');if(!e){await bucket.delete(item.key);continue;}const r=e.data;
   if(r.status==='processing'){if(r.leaseUntil>Date.now())continue;r.status='failed';r.error='The edit processor disconnected. The operation was not repeated.';if(r.billingReservation){r.billingSettlement=await settleCredits(bucket,{owner:r.ownerHash,id:r.billingReservation.id,usage:r.usage});delete r.billingReservation;}delete r.keyBox;delete r.lease;delete r.leaseUntil;if(await write(bucket,'agent-jobs/'+id+'.json',r,e.etag)){await bucket.delete(item.key);await releaseActive(r);}continue;}
   if(r.status!=='queued'){await bucket.delete(item.key);continue;}
   const p=(await read(bucket,'projects/'+r.projectId+'.json'))?.data;if(!p||p.ownerHash!==r.ownerHash){delete r.keyBox;r.status='failed';r.error='The original space is unavailable.';await write(bucket,'agent-jobs/'+id+'.json',r,e.etag);await bucket.delete(item.key);await releaseActive(r);continue;}
   r.status='processing';r.stage='Astra is analyzing the current scene';r.lease=random();r.leaseUntil=Date.now()+20*60*1000;if(await write(bucket,'agent-jobs/'+id+'.json',r,e.etag))return respond({job:{id,lease:r.lease,kind:'agent-edit'}});
  }return respond({job:null});
 }
 if(work){
  if(!workerAuth())return respond({error:'Unauthorized.'},401);const e=await read(bucket,'agent-jobs/'+work[1]+'.json'),r=e?.data;if(!r||r.status!=='processing'||request.headers.get('X-Job-Lease')!==r.lease||r.leaseUntil<Date.now())return respond({error:'Invalid edit lease.'},409);
  const action=work[2];if(action==='request'&&request.method==='GET')return respond(r);
  if(allowedFiles.includes(action)){if(request.method==='GET'&&action==='baseline.glb'){const f=await bucket.get('agent-files/'+r.id+'/'+action);return new Response(f.body,{headers:{'Content-Type':'model/gltf-binary'}});}if(request.method==='PUT'&&action!=='baseline.glb'){if(Number(request.headers.get('Content-Length')||0)>50*1024*1024)return respond({error:'Edit file too large.'},413);await bucket.put('agent-files/'+r.id+'/'+action,request.body,{httpMetadata:{contentType:action.endsWith('.glb')?'model/gltf-binary':action.endsWith('.png')?'image/png':'application/octet-stream'}});return respond({ok:true});}}
  if(action==='update'&&request.method==='POST'){
   const raw=await request.text();if(raw.length>1000000)return respond({error:'Edit result too large.'},413);const data=JSON.parse(raw);if(data.usage!==undefined)r.usage=data.usage;r.stage=String(data.stage||r.stage).slice(0,160);r.leaseUntil=Date.now()+20*60*1000;
   if(['completed','failed'].includes(data.status)){r.status=data.status;if(r.status==='failed')r.error=String(data.error||'The edit was not completed. Your scene was preserved.').slice(0,400);else{const result=data.result;if(!result||typeof result.reply!=='string'||result.reply.length>3000||!['blender-mcp','blender-noop',undefined].includes(result.mode)||!Array.isArray(result.actions)||result.actions.length>32)return respond({error:'Invalid edit result.'},400);if(result.mode==='blender-mcp'&&!await bucket.head('agent-files/'+r.id+'/model.glb'))return respond({error:'Updated model missing.'},409);try{validateAgentActions(r.catalog,result.actions);}catch{return respond({error:'Invalid scene edit actions.'},400);}r.result={model:'gpt-6-astra',reply:result.reply,actions:result.actions,...(result.mode?{mode:result.mode}:{}),...(Array.isArray(result.changedObjects)?{changedObjects:result.changedObjects.filter(x=>typeof x==='string').slice(0,100)}:{}),...(result.audit&&typeof result.audit==='object'?{audit:result.audit}:{})};if(result.mode==='blender-mcp')Object.assign(r.result,{sceneUrl:'/api/agent/'+r.id+'/model.glb',baselineUrl:'/api/agent/'+r.id+'/baseline.glb',previewUrl:'/api/agent/'+r.id+'/preview.png',blendUrl:'/api/agent/'+r.id+'/scene.blend'});}delete r.keyBox;delete r.lease;delete r.leaseUntil;}
   if(['completed','failed'].includes(r.status)&&r.billingReservation){r.billingSettlement=await settleCredits(bucket,{owner:r.ownerHash,id:r.billingReservation.id,usage:data.usage||r.usage});delete r.billingReservation;}
   if(!await write(bucket,'agent-jobs/'+r.id+'.json',r,e.etag))return respond({error:'Edit changed.'},409);if(['completed','failed'].includes(r.status)){await bucket.delete('agent-queue/'+r.id+'.json');await releaseActive(r);}return respond({ok:true});
  }return respond({error:'Operation unavailable.'},405);
 }
 return null;
}
