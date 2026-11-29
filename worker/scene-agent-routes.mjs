import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {planSceneEdit} from './scene-agent.mjs';
import {imageSize} from './image-size.mjs';
import {editSceneWithMcp,validateGlb} from './scene-agent-mcp.mjs';
const hash=v=>createHash('sha256').update(v).digest('hex');
const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','Cache-Control':'private, no-store'}});
const output=r=>({id:r.id,status:r.status,stage:r.stage,projectId:r.projectId,fingerprint:r.fingerprint,error:r.error||null,...(r.result||{})});
export function validCatalog(c){
 if(!c||!Array.isArray(c.objects)||!c.objects.length||c.objects.length>600||JSON.stringify(c).length>55000)return false;
 const ids=new Set();for(const o of c.objects){if(!/^o\d{1,3}$/.test(o.id)||ids.has(o.id)||typeof o.name!=='string'||o.name.length>250||!['floor','wall','ceiling','furniture','window','door','rug'].includes(o.kind))return false;ids.add(o.id);
  for(const field of ['position','rotation','dimensions'])if(!Array.isArray(o[field])||o[field].length!==3||o[field].some(n=>!Number.isFinite(n)||Math.abs(n)>1000))return false;
  if(!Array.isArray(o.materials)||o.materials.length>150||o.materials.some(m=>!/^m\d{1,3}$/.test(m.id)||typeof m.name!=='string'||m.name.length>250||!/^#[a-f\d]{6}$/i.test(m.color)))return false;
 }return true;
}
/** Loopback-only agent, with browser-session ownership. Never installed in the public Worker. */
export function createSceneAgentRoutes({root,authorizeProject,planner=planSceneEdit,mcpEditor=editSceneWithMcp}){
 const jobs=path.join(root,'runtime/jobs'),active=new Map(),records=new Map();
 const save=r=>fs.writeFile(path.join(jobs,r.id,'agent-request.json'),JSON.stringify(r,null,2));
 return async request=>{
  const url=new URL(request.url),match=url.pathname.match(/^\/api\/pro\/agent(?:\/([a-f0-9-]{36})(?:\/(baseline\.glb|model\.glb|preview\.png|scene\.blend))?)?$/),session=request.headers.get('Cookie')?.match(/(?:^|;\s*)rs_session=([a-f0-9-]{36})(?=;|$)/)?.[1];
  if(url.protocol!=='http:'||!['127.0.0.1','localhost'].includes(url.hostname)||request.headers.get('Origin')&&request.headers.get('Origin')!==url.origin)return json({error:'The Pro agent is available only in the local test.'},403);
  if(!match)return json({error:'Operation not found.'},404);if(!session)return json({error:'Open your space before starting a conversation.'},401);
  const ownerHash=hash(session);
  if(request.method==='POST'&&!match[1]){
   if(active.has(ownerHash))return json({error:'Wait for the current reply before sending another message.'},409);
   let data,scene;try{if(request.headers.get('Content-Type')?.startsWith('multipart/form-data')){const form=await request.formData(),raw=form.get('request');if(typeof raw!=='string'||raw.length>1000000)return json({error:'Pedido muito grande.'},413);data=JSON.parse(raw);const file=form.get('scene');if(!file||file.size>45*1024*1024)return json({error:'Upload the current scene, up to 45 MB.'},400);scene=Buffer.from(await file.arrayBuffer());validateGlb(scene);}else{const raw=await request.text();if(raw.length>1000000)return json({error:'The uploaded view is too large.'},413);data=JSON.parse(raw);}}catch{return json({error:'Invalid request or GLB scene.'},400);}
   if(typeof data.message!=='string'||!data.message.trim()||data.message.length>2000)return json({error:'Send a message of up to 2,000 characters.'},400);
   if(!validCatalog(data.catalog))return json({error:data.catalog?.objects?.length===0?'No editable objects were found in this scene. Reload the page to load the latest editor.':'Could not prepare the objects in this scene. Reload the page and try again.',code:'INVALID_SCENE_CATALOG'},400);
   if(!/^(?:[a-f0-9-]{36}|demo:[a-z0-9-]{1,80})$/.test(data.projectId)||! /^[a-f0-9]{64}$/.test(data.fingerprint||''))return json({error:'Could not identify the scene version. Reload the page and try again.'},400);
   if(!Array.isArray(data.history)||data.history.length>12||data.history.some(m=>!['user','assistant'].includes(m.role)||typeof m.text!=='string'||m.text.length>3000))return json({error:'Invalid history.'},400);
   if(!await authorizeProject(data.projectId,request))return json({error:'This space is not available for editing in this session.'},403);
   let image;if(data.image){if(typeof data.image!=='string'||data.image.length>800000||!/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(data.image))return json({error:'Invalid view.'},400);image=Buffer.from(data.image.split(',')[1],'base64');if(!imageSize(image))return json({error:'Invalid view.'},400);}
   // Ownership lookup awaits I/O: recheck and reserve before the next await.
   if(active.has(ownerHash))return json({error:'Wait for the current reply before sending another message.'},409);
   const id=randomUUID(),dir=path.join(jobs,id),imagePaths=[];active.set(ownerHash,id);
   const record={id,ownerHash,projectId:data.projectId,fingerprint:data.fingerprint,status:'thinking',stage:'GPT-6 Astra is analyzing your scene',createdAt:new Date().toISOString()};
   try{await fs.mkdir(dir,{recursive:true});if(image){const file=path.join(dir,'current-view.jpg');await fs.writeFile(file,image);imagePaths.push(file);}if(scene)await fs.writeFile(path.join(dir,'baseline.glb'),scene);await save(record);records.set(id,record);}catch(error){active.delete(ownerHash);throw error;}
   const run=async()=>{let result=await planner({jobDir:dir,message:data.message.trim(),catalog:data.catalog,history:data.history,imagePaths});if(result.blenderRequest){if(!scene)throw Object.assign(Error('Reload the page and send again to include your scene in Blender MCP.'),{publicMessage:true});result=await mcpEditor({jobDir:dir,request:result.blenderRequest,catalog:data.catalog,imagePaths,onProgress:async p=>{record.stage=p.stage;await save(record);}});if(result.mode==='blender-mcp'){result.sceneUrl=`/api/pro/agent/${id}/model.glb`;result.baselineUrl=`/api/pro/agent/${id}/baseline.glb`;result.previewUrl=`/api/pro/agent/${id}/preview.png`;result.blendUrl=`/api/pro/agent/${id}/scene.blend`;}}return result;};
   void run().then(async result=>{record.status='completed';record.stage='Resposta pronta';record.result=result;await save(record);},async error=>{record.status='failed';record.stage='The agent did not complete this change';record.error=error.publicMessage?error.message:'Pro/Blender MCP could not complete the change. Your scene has been preserved. Try again.';await save(record);}).catch(()=>{}).finally(()=>active.delete(ownerHash));
   return json(output(record),202);
  }
  if(request.method!=='GET'||!match[1])return json({error:'Operation unavailable.'},405);
  let record=records.get(match[1]);if(!record)try{record=JSON.parse(await fs.readFile(path.join(jobs,match[1],'agent-request.json'),'utf8'));}catch{}
  if(!record||record.ownerHash!==ownerHash)return json({error:'Conversation not found.'},404);
  if(match[2]){if(record.status!=='completed'||record.result?.mode!=='blender-mcp')return json({error:'File unavailable.'},404);let bytes;try{bytes=await fs.readFile(path.join(jobs,record.id,match[2]));}catch{return json({error:'File unavailable.'},404);}return new Response(bytes,{headers:{'Content-Type':match[2].endsWith('.glb')?'model/gltf-binary':match[2].endsWith('.png')?'image/png':'application/octet-stream','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});}
  if(record.status==='thinking'&&!active.has(ownerHash))return json({...output(record),status:'failed',error:'The connector restarted. Your scene is preserved; send your message again.'});
  return json(output(record));
 };
}
