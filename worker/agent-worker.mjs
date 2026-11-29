import fs from'node:fs/promises';import path from'node:path';import{randomUUID}from'node:crypto';
import{planSceneEdit}from'./scene-agent.mjs';import{editSceneWithMcp}from'./scene-agent-mcp.mjs';import{reviewMcpCode}from'./mcp-job.mjs';import{runAstraMcp}from'./astra-mcp.mjs';import{runApiJson,openAstraApiSession}from'./openai-client.mjs';import{jobCredentials}from'./funding.mjs';
import {createApiUsageMeter,apiBudget} from './api-usage.mjs';
export async function processAgentJob(job,{client,privateKey,unseal,env=process.env,fetchImpl,planner=planSceneEdit,editor=editSceneWithMcp,root=path.resolve('runtime/jobs')}={}){
 if(!/^[a-f0-9-]{36}$/.test(job.id))throw Error('Invalid edit ID');
 const dir=path.join(root,'api-edit-'+job.id+'--'+randomUUID()),prefix='/api/worker/agent/'+job.id,lease=job.lease,update=json=>client(prefix+'/update',{json,lease});await fs.mkdir(dir,{recursive:true});let key,meter;
 try{
  const data=await(await client(prefix+'/request',{method:'GET',lease})).json(),credentials=jobCredentials(data,{privateKey,unseal,env});key=credentials.key;meter=createApiUsageMeter({jobDir:dir,budgetUsd:data.billingReservation?.maxUsd??apiBudget(env,'edit'),onSnapshot:usage=>update({usage})});
  const baseline=await client(prefix+'/baseline.glb',{method:'GET',lease});await fs.writeFile(path.join(dir,'baseline.glb'),new Uint8Array(await baseline.arrayBuffer()));
  const imagePaths=[];if(data.image){const p=path.join(dir,'current-view.jpg');await fs.writeFile(p,Buffer.from(data.image.split(',')[1],'base64'));imagePaths.push(p);}
  const apiOptions={key,fetchImpl,beforeRequest:meter.beforeRequest,onUsage:meter.onUsage,onRequestError:meter.onRequestError};
  const runJson=args=>runApiJson(args,apiOptions),codeReview=args=>reviewMcpCode({...args,runJson});
  let result=await planner({jobDir:dir,message:data.message,catalog:data.catalog,history:data.history,imagePaths,planner:runJson});
  if(result.blenderRequest){result=await editor({jobDir:dir,request:result.blenderRequest,catalog:data.catalog,imagePaths,reviewCode:codeReview,runMcp:args=>runAstraMcp({...args,openSession:handler=>openAstraApiSession(handler,apiOptions)}),onProgress:p=>update({stage:p.stage})});
   if(result.mode==='blender-mcp')for(const[name,mime]of[['model.glb','model/gltf-binary'],['scene.blend','application/octet-stream'],['preview.png','image/png']])await client(prefix+'/'+name,{method:'PUT',bytes:await fs.readFile(path.join(dir,name)),mime,lease});
  }
  await update({status:'completed',stage:'Your edit is ready',result,usage:meter.snapshot()});return {status:'completed',kind:'agent-edit'};
 }catch(error){await update({status:'failed',usage:meter?.snapshot(),error:error.publicMessage?error.message:'The API/Blender processor did not complete the edit. Your original scene was preserved.'}).catch(()=>{});throw error;}finally{key=null;}
}
