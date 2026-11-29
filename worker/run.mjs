import {apiBudget} from './api-usage.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {generateKeyPairSync,privateDecrypt,constants,createDecipheriv,createPublicKey,randomUUID} from 'node:crypto';
import net from 'node:net';
import {validateScene} from './scene-schema.mjs';
import {applySceneConstraints} from './scene-constraints.mjs';
import {generateSpec} from './providers.mjs';
import {buildInBlender,blenderCommand} from './mcp-client.mjs';
import {localProHealth,proFailure} from './pro-health.mjs';
import {imageSize} from './image-size.mjs';
import {buildProMcpJob} from './mcp-job.mjs';
import {buildApiMcpJob} from './api-mcp-job.mjs';
import {jobCredentials,platformFunding} from './funding.mjs';
import {processAgentJob} from './agent-worker.mjs';
import {publicApiWorkerAllowed} from './blender-process.mjs';
import {describeReference} from './reference-inputs.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
export async function loadConfig(){if(process.env.ARKBOT_SITE_URL||process.env.ARKBOT_WORKER_TOKEN){const url=new URL(process.env.ARKBOT_SITE_URL);if(url.protocol!=='https:'&&!(url.protocol==='http:'&&['localhost','127.0.0.1'].includes(url.hostname)))throw Error('Use an HTTPS site URL or loopback HTTP.');if(!process.env.ARKBOT_WORKER_TOKEN)throw Error('Set the processor worker token.');return{siteUrl:url.origin,workerToken:process.env.ARKBOT_WORKER_TOKEN};}return JSON.parse(await fs.readFile(path.join(root,'runtime/config.json'),'utf8'));}
export async function cleanupJob(dir){
  const jobsRoot=path.resolve(root,'runtime/jobs'),target=path.resolve(dir),relative=path.relative(jobsRoot,target);
  if(!relative||relative==='..'||relative.startsWith('..'+path.sep)||path.isAbsolute(relative))throw Error('Invalid cleanup directory.');
  try{if((await fs.lstat(target)).isSymbolicLink())throw Error('The job directory cannot be a symbolic link.');await fs.rm(target,{recursive:true,force:true,maxRetries:5,retryDelay:300});return true;}catch(error){if(error.code==='ENOENT')return true;if(!['EBUSY','EPERM','ENOTEMPTY'].includes(error.code))throw error;console.error('Temporary cleanup deferred',path.basename(target));const timer=setTimeout(()=>cleanupJob(target).catch(()=>{}),15000);timer.unref();return false;}
}
export async function workerKeys(){
  const dir=path.join(root,'runtime');await fs.mkdir(dir,{recursive:true});
  let privateKey,publicKey;try{privateKey=await fs.readFile(path.join(dir,'worker-private.pem'),'utf8');}catch(error){if(error.code!=='ENOENT')throw error;({privateKey}=generateKeyPairSync('rsa',{modulusLength:2048,publicKeyEncoding:{type:'spki',format:'pem'},privateKeyEncoding:{type:'pkcs8',format:'pem'}}));await fs.writeFile(path.join(dir,'worker-private.pem'),privateKey,{mode:0o600,flag:'wx'});}
  publicKey=createPublicKey(privateKey).export({type:'spki',format:'pem'});await fs.writeFile(path.join(dir,'worker-public.pem'),publicKey);
  return {privateKey,publicKey};
}
export function unsealKey(box,privateKey){const aes=privateDecrypt({key:privateKey,oaepHash:'sha256',padding:constants.RSA_PKCS1_OAEP_PADDING},Buffer.from(box.wrappedKey,'base64'));const data=Buffer.from(box.ciphertext,'base64');const decipher=createDecipheriv('aes-256-gcm',aes,Buffer.from(box.iv,'base64'));decipher.setAuthTag(data.subarray(-16));return Buffer.concat([decipher.update(data.subarray(0,-16)),decipher.final()]).toString('utf8');}
export function makeClient(config,fetchImpl=fetch){return async function call(route,{method='POST',json,bytes,mime,lease}={}){const response=await fetchImpl(config.siteUrl+route,{method,headers:{Authorization:'Bearer '+config.workerToken,...(lease?{'X-Job-Lease':lease}:{}),...(json?{'Content-Type':'application/json'}:bytes?{'Content-Type':mime||'application/octet-stream'}:{})},body:json?JSON.stringify(json):bytes,signal:AbortSignal.timeout(120000)});if(!response.ok)throw Object.assign(Error('ArkBot server: '+response.status),{status:response.status});return method==='GET'?response:response.json();};}
export async function processJob(job,{client,privateKey,builder=buildInBlender,generator=generateSpec,proCheck=localProHealth,mcpBuilder=buildProMcpJob,apiMcpBuilder=buildApiMcpJob,env=process.env}){
  if(!/^[a-zA-Z0-9_-]{1,80}$/.test(job.id))throw Error('Invalid job.');
  const dir=path.join(root,'runtime/jobs',job.id+'--'+randomUUID());await fs.mkdir(dir,{recursive:true});const prefix='/api/worker/jobs/'+job.id,lease=job.lease;
  const update=json=>client(prefix+'/update',{json,lease});let key,latestUsage,phase='connection';
  try{
    if(job.provider==='codex-pro'){const pro=await proCheck();if(!pro.available)throw Object.assign(Error(pro.message),{code:pro.code,publicMessage:true});}
    phase='references';
    const images=[];for(const ref of job.references){if(!/^[a-f0-9-]+\.(jpg|png|webp)$/.test(ref.name))throw Error('Invalid reference.');const response=await client(prefix+'/references/'+ref.name,{method:'GET',lease});const file=path.join(dir,ref.name);await fs.writeFile(file,new Uint8Array(await response.arrayBuffer()));images.push(file);}
    const photoIndex=job.references.findIndex(reference=>reference.kind!=='floorplan'),dimensions=photoIndex>=0?imageSize(await fs.readFile(images[photoIndex])):null;
    const referenceAspect=dimensions&&dimensions.aspect>=.25&&dimensions.aspect<=4?dimensions.aspect:1.5;
    const credentials=jobCredentials(job,{privateKey,unseal:unsealKey,env});key=credentials.key;delete job.keyBox;
    let spec;const usage=job.phase==='build'&&Array.isArray(job.usage)?[...job.usage]:[];
    const settings={reconstructionMode:job.reconstructionMode||'faithful',reviewApproved:job.reviewApproved===true,ceilingHeight:job.ceilingHeight};
    const referenceDescriptions=job.references.map(describeReference);
    if(job.generationEngine==='blender-mcp'){
      if(!['codex-pro','openai','platform'].includes(job.provider)||job.model!=='gpt-6-astra')throw Error('Direct MCP requires GPT-6 Astra.');
      phase='blender';let operations=0;
      const build=job.provider==='codex-pro'?mcpBuilder:apiMcpBuilder;
      const result=await build({jobDir:dir,references:job.references,imagePaths:images,measure:job.referenceMeasure,depthMode:job.depthMode||'cloud',qualityTier:job.qualityTier||'high',...(job.provider==='codex-pro'?{}:{key,fundingMode:credentials.fundingMode,tokenBudgetUsd:job.tokenBudgetUsd??job.billingReservation?.maxUsd??apiBudget(env),onUsageSnapshot:async snapshot=>{latestUsage=snapshot;await update({usage:[snapshot]});}}),allowReviewCandidate:true,onProgress:async progress=>update({stage:progress.stage,progress:Math.min(90,20+(++operations)*2)})});
      phase='upload';await update({stage:'Preparing the editable tour and photo comparison',progress:94});
      for(const [name,mime] of [['model.glb','model/gltf-binary'],['preview.png','image/png'],['scene.blend','application/octet-stream']])await client(prefix+'/assets/'+name,{method:'PUT',bytes:await fs.readFile(path.join(dir,name)),mime,lease});
      const meta=result.metadata;await update({status:result.status==='needs_review'?'needs_review':'completed',scene:{bounds:meta.bounds,camera:meta.camera,editableObjects:Array.isArray(meta.editableObjects)?meta.editableObjects.length:meta.editableObjects||0},usage:[result.usage],notes:result.notes,qualityReview:result.qualityReview});
      return {status:result.status==='needs_review'?'needs_review':'completed',engine:'blender-mcp'};
    }
    const analyze=async(attempt,previous=null)=>{
      await update({stage:attempt?'Reviewing the model against your references':'Interpreting photos and floor plan',progress:attempt?60:18});phase='analysis';
      const result=await generator({provider:job.provider,model:job.model,key,imagePaths:attempt?[...images,path.join(dir,'preview.png')]:images,cwd:dir,measure:job.referenceMeasure,previous,attempt,referenceDescriptions,reconstructionMode:settings.reconstructionMode,ceilingHeight:settings.ceilingHeight,referenceAspect});
      phase='scene';usage.push(result.usage);return applySceneConstraints(result.spec,{...settings,approvedScene:previous});
    };
    const buildAndRender=async(attempt)=>{
      phase='scene';validateScene(spec);await fs.writeFile(path.join(dir,'spec.json'),JSON.stringify(spec));
      phase='blender';await update({stage:'Building geometry and materials in Blender',progress:attempt?75:35});await builder(dir,'build',{referenceAspect});
      phase='render';await update({stage:attempt?'Rendering the final image in high quality':'Rendering a preview for review',progress:attempt?85:45});await builder(dir,'render',{quality:attempt?'high':'preview',referenceAspect});
    };
    if(job.phase==='build'){
      if(!job.reviewApproved||!job.draftScene)throw Error('The floor plan must be approved before building.');
      phase='scene';spec=validateScene(structuredClone(job.draftScene));await buildAndRender(0);
      spec=await analyze(1,spec);await buildAndRender(1);
    }else{
      spec=await analyze(0);
      if(job.reviewBeforeBuild){await update({status:'awaiting_review',draftScene:spec,usage});return {status:'awaiting_review'};}
      await buildAndRender(0);spec=await analyze(1,spec);await buildAndRender(1);
    }
    phase='upload';
    await update({stage:'Preparing your tour and editable files',progress:94});
    for(const [name,mime] of [['model.glb','model/gltf-binary'],['preview.png','image/png'],['scene.blend','application/octet-stream']])await client(prefix+'/assets/'+name,{method:'PUT',bytes:await fs.readFile(path.join(dir,name)),mime,lease});
    const meta=JSON.parse(await fs.readFile(path.join(dir,'scene-meta.json'),'utf8'));
    await update({status:'completed',scene:{bounds:meta.bounds,camera:meta.camera,editableObjects:meta.editableCount},usage,notes:spec.notes});
    return {status:'completed'};
  }catch(error){let errorCode='GENERATION_FAILED',message='Reconstruction was not completed. Your references have been preserved.';
    if(error.publicMessage){message=error.message;errorCode=/^[A-Z_]{1,60}$/.test(error.code||'')?error.code:'PROVIDER_FAILED';}
    else if(job.provider==='codex-pro'&&phase==='analysis'){const pro=proFailure(error);message=pro.message;errorCode=pro.code;}
    else if(phase==='scene'){message='The model returned an invalid scene. Images have been preserved; try resuming generation.';errorCode='SCENE_INVALID';console.error('Scene validation',job.id,error.message);}
    else if(['blender','render'].includes(phase)){message='Blender did not complete building or rendering. Check that the 3D processor is connected.';errorCode='BLENDER_FAILED';}
    console.error('Generation failed',job.id,phase,errorCode);
    await update({status:'failed',error:message,errorCode,...(error.apiUsage||latestUsage?{usage:[error.apiUsage||latestUsage]}:{})}).catch(()=>{});throw error;
  }finally{key=null;if(job.generationEngine!=='blender-mcp')await cleanupJob(dir);}
}
export async function startWorker(config=undefined){config||=await loadConfig();const instance=net.createServer(socket=>socket.destroy());await new Promise((resolve,reject)=>{instance.once('error',reject);instance.listen(9882,'127.0.0.1',resolve);});let keys;try{keys=await workerKeys();}catch(error){instance.close();throw error;}const client=makeClient(config);let stopped=false,busy=false,online=false;
  const heartbeat=async()=>{try{const engines=[];try{await blenderCommand('get_scene_info');engines.push('spec');}catch{}try{await fs.access(process.env.BLENDER_PATH||path.join(root,'../.local-tools/blender-4.5.9-windows-x64/blender.exe'));engines.push('blender-mcp');if(publicApiWorkerAllowed(config.siteUrl))engines.push('blender-mcp-api');}catch{}if(!engines.length)throw Error('No Blender engine available.');const funding=platformFunding();online=true;await client('/api/worker/heartbeat',{json:{id:'arkbot-blender',publicKey:keys.publicKey,engines,platform:{enabled:funding.enabled&&engines.includes('blender-mcp-api'),dailyLimit:funding.dailyLimit}}});}catch{online=false;}};
  const tick=async()=>{if(stopped||busy||!online)return;busy=true;try{let edit;try{edit=await client('/api/worker/agent/claim',{json:{}});}catch(error){if(error.status!==404)throw error;}if(edit?.job){await processAgentJob(edit.job,{client,privateKey:keys.privateKey,unseal:unsealKey,root:path.join(root,'runtime/jobs')});return;}const {job}=await client('/api/worker/claim',{json:{}});if(job){console.log('Building space',job.id);const result=await processJob(job,{client,privateKey:keys.privateKey});console.log(result?.status==='awaiting_review'?'Floor plan awaiting review':'Space completed',job.id);}}catch{console.error('A generation or query failed. Keys and images are not logged.');}finally{busy=false;}};
  await heartbeat();const h=setInterval(heartbeat,30000),t=setInterval(tick,5000);await tick();return {stop(){stopped=true;clearInterval(h);clearInterval(t);instance.close();},get online(){return online;}};
}
if(typeof process!=='undefined'&&process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))startWorker().then(()=>console.log('ArkBot processor started. Keep this session and Blender open.')).catch(()=>{console.error('Could not start. Check runtime/config.json.');process.exitCode=1;});
