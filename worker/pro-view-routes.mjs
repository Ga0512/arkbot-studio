import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {generateProViews} from './pro-images.mjs';
import {imageSize} from './image-size.mjs';

const json=(data,status=200,cookie='')=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store',...(cookie?{'Set-Cookie':`rs_session=${cookie}; HttpOnly; SameSite=Lax; Path=/; Max-Age=31536000`}:{})}});
const digest=value=>createHash('sha256').update(value).digest('hex');
const cookieOf=request=>request.headers.get('Cookie')?.match(/(?:^|;\s*)rs_session=([a-f0-9-]{36})(?=;|$)/)?.[1];
const visible=record=>({id:record.id,status:record.status,completed:record.status==='completed'?record.views.length:record.completed||0,total:4,stage:record.stage,error:record.error||null,views:record.views.map(v=>({name:v.name,label:v.label,origin:'generated',hypothetical:true,sourceSha256:v.sourceSha256,sha256:v.sha256,generationId:v.generationId,url:`/api/pro/views/${record.id}/${v.name}`}))});

/** Loopback-only routes, installed in dev-server, never in the public Worker. */
export function createProViewRoutes({root,generator=generateProViews}){
 const jobs=path.join(root,'runtime/jobs'),active=new Map();
 const save=async record=>{
  const file=path.join(jobs,record.id,'view-request.json');
  for(let attempt=0;attempt<12;attempt++){
   try{await fs.writeFile(file+'.tmp',JSON.stringify(record,null,2));await fs.rename(file+'.tmp',file);return;}
   catch(error){if(!['EBUSY','EPERM','EACCES'].includes(error.code)||attempt===11)throw error;await new Promise(resolve=>setTimeout(resolve,25*(attempt+1)));}
  }
 };
 return async request=>{
  const url=new URL(request.url),match=url.pathname.match(/^\/api\/pro\/views(?:\/([a-f0-9-]{36})(?:\/(synthetic-(?:left|right|elevated|detail)\.(?:png|jpg|webp)))?)?$/);
  if(url.protocol!=='http:'||!['127.0.0.1','localhost'].includes(url.hostname)||(request.headers.get('Origin')&&request.headers.get('Origin')!==url.origin))return json({error:'Use the local test to generate with your subscription.'},403);
  if(!match)return json({error:'Operation unavailable.'},404);
  const session=cookieOf(request),ownerHash=session?digest(session):null;
  if(request.method==='POST'&&!match[1]){
   const bytes=Buffer.from(await request.arrayBuffer()),mime=request.headers.get('Content-Type')?.split(';')[0],ext={'image/jpeg':'jpg','image/png':'png','image/webp':'webp'}[mime];
   if(!ext||bytes.length<24||bytes.length>10*1024*1024||!imageSize(bytes))return json({error:'Use a valid JPG, PNG or WebP photo up to 10 MB.'},400);
   if([...active.values()].some(r=>r.ownerHash===ownerHash))return json({error:'Views are already being generated in this session.'},409);
   const nextSession=session||randomUUID(),id=randomUUID(),dir=path.join(jobs,id);await fs.mkdir(dir,{recursive:true});
   const source=path.join(dir,'reference.'+ext);await fs.writeFile(source,bytes);
   const record={id,ownerHash:digest(nextSession),status:'generating',stage:'Preparing four auxiliary views with your Pro',views:[],sourceSha256:digest(bytes),createdAt:new Date().toISOString()};
   active.set(id,record);await save(record);
   // Capture errors on the task itself; no retry, no API-key fallback and no 3D build.
   void generator({jobDir:dir,referencePath:source,timeoutMs:240000,onProgress:async progress=>{record.stage=`Gerando vista ${progress.completed+1} de 4`;record.completed=progress.completed;await save(record);}}).then(async views=>{record.views=views;record.status='completed';record.stage='Review the four hypotheses before using them for reconstruction';await save(record);},async error=>{record.status='failed';record.stage='The views were not completed';record.error=error.publicMessage?error.message:'Pro view generation was not completed. Your photo has been preserved. No paid API was used.';await save(record);}).catch(()=>{}).finally(()=>active.delete(id));
   return json(visible(record),202,session?'':nextSession);
  }
  if(!match[1]||!session)return json({error:'Views not found.'},404);
  let record;try{record=JSON.parse(await fs.readFile(path.join(jobs,match[1],'view-request.json'),'utf8'));}catch{return json({error:'Views not found.'},404);}
  if(record.ownerHash!==ownerHash)return json({error:'Views not found.'},404);
  if(request.method!=='GET')return json({error:'Operation unavailable.'},405);
  if(match[2]){
   if(!record.views.some(v=>v.name===match[2]))return json({error:'Image not found.'},404);
   const bytes=await fs.readFile(path.join(jobs,record.id,match[2])),mime=match[2].endsWith('.png')?'image/png':match[2].endsWith('.jpg')?'image/jpeg':'image/webp';
   return new Response(bytes,{headers:{'Content-Type':mime,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
  }
  if(record.status==='generating'&&!active.has(record.id)){record.status='failed';record.error='The connector restarted. Your photo has been preserved; generate the views again if needed.';}
  return json(visible(record));
 };
}
