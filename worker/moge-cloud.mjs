import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {imageSize} from './image-size.mjs';

export const MOGE_HOST='https://ruicheng-moge-2.hf.space';
const settings={model:'Ruicheng/moge-2-vitl-normal',maxSize:1024,resolution:'High',applyMask:true,removeEdge:true};
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const writeJson=(file,data)=>fs.writeFile(file,JSON.stringify(data,null,2));
const publicError=(message,code='MOGE_UNAVAILABLE')=>Object.assign(Error(message),{publicMessage:true,code});
const required=['pointcloud.ply','pointcloud.glb','depth-preview.png'];
const validFov=n=>Number.isFinite(n)&&n>5&&n<175;
function localFile(root,file){const r=path.relative(root,file);return r&&r!=='..'&&!r.startsWith('..'+path.sep)&&!path.isAbsolute(r);}
function cloudUrl(value){const u=new URL(value,MOGE_HOST);if(u.origin!==MOGE_HOST||u.username||u.password||!u.pathname.startsWith('/gradio_api/file='))throw Error('Unexpected MoGe artifact URL.');return u;}
export function mogePlyInfo(bytes){
 const at=bytes.indexOf(Buffer.from('end_header\n'));if(at<0||at>8192)throw Error('Invalid MoGe PLY header.');
 const header=bytes.subarray(0,at+11).toString(),count=Number(header.match(/element vertex (\d+)/)?.[1]);
 if(!header.startsWith('ply\nformat binary_little_endian 1.0\n')||!count||count>4000000||/element (?!vertex)/.test(header))throw Error('Expected a bounded binary point cloud.');
 const widths={float:4,float32:4,double:8,float64:8,uchar:1,uint8:1,char:1,int8:1,short:2,ushort:2,int16:2,uint16:2,int:4,uint:4,int32:4,uint32:4};let stride=0;
 for(const line of header.split('\n').filter(l=>l.startsWith('property '))){const[,type]=line.split(' ');if(!widths[type])throw Error('Unsupported PLY property.');stride+=widths[type];}
 for(const axis of ['x','y','z'])if(!new RegExp('property (float|float32) '+axis+'\\n').test(header))throw Error('Missing PLY coordinates.');
 if(bytes.length!==at+11+count*stride)throw Error('Truncated PLY.');return {points:count,stride};
}
async function inspectArtifacts(dir){
 const bytes=await Promise.all(required.map(name=>fs.readFile(path.join(dir,name))));
 const ply=mogePlyInfo(bytes[0]),g=bytes[1];if(g.length<24||g.readUInt32LE(0)!==0x46546c67||g.readUInt32LE(4)!==2||g.readUInt32LE(8)!==g.length)throw Error('Invalid cloud GLB.');
 const dimensions=imageSize(bytes[2]);if(!dimensions)throw Error('Invalid depth preview.');
 return {...ply,dimensions,files:Object.fromEntries(required.map((name,i)=>[name,{bytes:bytes[i].length,sha256:hash(bytes[i])}]))};
}
/** Download only provider-returned artifacts. No inference, backprojection, or PLY generation locally. */
export async function downloadMogeFile(item,destination,{fetchImpl=fetch}={}){
 const url=cloudUrl(item?.url),probe=new URL(url);probe.searchParams.set('range','first4096');
 const first=await fetchImpl(probe.href,{headers:{Range:'bytes=0-4095'},redirect:'error',signal:AbortSignal.timeout(30000)});
 if(!first.ok)throw Error('MoGe artifact HTTP '+first.status);const head=Buffer.from(await first.arrayBuffer());
 if(first.status!==206){if(head.length>80*1024*1024)throw Error('MoGe artifact is too large.');await fs.writeFile(destination,head);return;}
 const total=Number(first.headers.get('Content-Range')?.split('/')[1]);if(!total||total>80*1024*1024)throw Error('Invalid MoGe artifact size.');
 const bytes=Buffer.alloc(total),step=256*1024;let index=0;
 const workers=Array.from({length:4},async()=>{for(;;){const a=index++*step;if(a>=total)return;const z=Math.min(total-1,a+step-1),part=new URL(url);part.searchParams.set('range',a+'-'+z);const r=await fetchImpl(part.href,{headers:{Range:'bytes='+a+'-'+z},redirect:'error',signal:AbortSignal.timeout(30000)}),b=Buffer.from(await r.arrayBuffer());if(r.status!==206||b.length!==z-a+1||r.headers.get('Content-Range')!=='bytes '+a+'-'+z+'/'+total)throw Error('Incomplete MoGe artifact transfer.');b.copy(bytes,a);}});
 for(const result of await Promise.allSettled(workers))if(result.status==='rejected')throw result.reason;
 await fs.writeFile(destination,bytes);
}
async function readResult(eventId,dir,{fetchImpl,onProgress}){
 const response=await fetchImpl(MOGE_HOST+'/gradio_api/call/run/'+eventId,{redirect:'error',signal:AbortSignal.timeout(240000)});if(!response.ok)throw Error('MoGe result HTTP '+response.status);
 let buffer='',events='';const decoder=new TextDecoder();let lastProgress=Date.now();
 for await(const chunk of response.body){buffer+=decoder.decode(chunk,{stream:true});let at;
  while((at=buffer.indexOf('\n\n'))>=0){const event=buffer.slice(0,at);buffer=buffer.slice(at+2);events+=event+'\n\n';if(events.length>2000000)throw Error('MoGe event stream too large.');
   const kind=event.match(/^event: (.+)$/m)?.[1],data=event.split('\n').filter(s=>s.startsWith('data: ')).map(s=>s.slice(6)).join('\n');
   if(kind==='error'){await writeJson(path.join(dir,'cloud-error.json'),{eventId,error:data.slice(0,1200)});throw Error('MoGe demo rejected this request.');}
   if(kind==='complete'){const result=JSON.parse(data);await writeJson(path.join(dir,'result.json'),result);return result;}
   if(Date.now()-lastProgress>15000){lastProgress=Date.now();await onProgress({stage:'MoGe-2 is estimating depth in the cloud'});}
  }
 }
 throw Error('MoGe stream ended before completion.');
}
/** One remote submission per cached image. Interrupted downloads resume without another inference. */
export async function runMogeCloud({imagePath,outputDir,fetchImpl=fetch,onProgress=async()=>{}}){
 await fs.mkdir(outputDir,{recursive:true});let result;
 try{result=JSON.parse(await fs.readFile(path.join(outputDir,'result.json'),'utf8'));}catch{}
 if(!result){
  let request;try{request=JSON.parse(await fs.readFile(path.join(outputDir,'request.json'),'utf8'));}catch{}
  if(!request){
   try{await fs.access(path.join(outputDir,'submission-pending.json'));throw publicError('The previous MoGe submission was not acknowledged. It will not be repeated automatically.');}catch(error){if(error.code!=='ENOENT')throw error;}
   const bytes=await fs.readFile(imagePath),mime={'.jpg':'image/jpeg','.jpeg':'image/jpeg','.png':'image/png','.webp':'image/webp'}[path.extname(imagePath).toLowerCase()];if(!mime||!imageSize(bytes)||bytes.length>15*1024*1024)throw Error('Invalid source photograph.');
   const form=new FormData();form.set('files',new Blob([bytes],{type:mime}),path.basename(imagePath));
   const upload=await fetchImpl(MOGE_HOST+'/gradio_api/upload',{method:'POST',body:form,redirect:'error',signal:AbortSignal.timeout(30000)});if(!upload.ok)throw Error('MoGe upload HTTP '+upload.status);const files=await upload.json();if(typeof files[0]!=='string')throw Error('MoGe upload returned no file.');
   const data=[{path:files[0],orig_name:path.basename(imagePath),mime_type:mime,meta:{_type:'gradio.FileData'}},settings.maxSize,settings.resolution,settings.applyMask,settings.removeEdge];
   await writeJson(path.join(outputDir,'submission-pending.json'),{startedAt:new Date().toISOString()});
   const response=await fetchImpl(MOGE_HOST+'/gradio_api/call/run',{method:'POST',body:JSON.stringify({data}),headers:{'Content-Type':'application/json'},redirect:'error',signal:AbortSignal.timeout(30000)});if(!response.ok){await fs.rm(path.join(outputDir,'submission-pending.json'),{force:true});throw Error('MoGe submission HTTP '+response.status);}request=await response.json();if(!/^[a-f0-9]{32}$/.test(request.event_id||''))throw Error('Invalid MoGe request ID.');await writeJson(path.join(outputDir,'request.json'),request);await fs.rm(path.join(outputDir,'submission-pending.json'),{force:true});
  }
  if(!/^[a-f0-9]{32}$/.test(request.event_id||''))throw Error('Invalid cached MoGe request ID.');
  result=await readResult(request.event_id,outputDir,{fetchImpl,onProgress});
 }
 if(result[0]===null&&Array.isArray(result[4]))result=result.slice(1);
 const ply=result[3]?.find(file=>file.orig_name==='pointcloud.ply'||file.path?.endsWith('/pointcloud.ply'));if(!ply||!result[2]?.url||!result[0]?.url)throw Error('MoGe returned incomplete geometry.');
 await onProgress({stage:'Downloading MoGe-2 PLY and depth'});
 for(const [item,name]of [[ply,'pointcloud.ply'],[result[2],'pointcloud.glb'],[result[0],'depth-preview.png']]){
  let valid=false;try{const bytes=await fs.readFile(path.join(outputDir,name));if(name.endsWith('.ply')){mogePlyInfo(bytes);valid=true;}else if(name.endsWith('.glb'))valid=bytes.length>=24&&bytes.readUInt32LE(0)===0x46546c67&&bytes.readUInt32LE(4)===2&&bytes.readUInt32LE(8)===bytes.length;else valid=Boolean(imageSize(bytes));}catch{}
  if(!valid)await downloadMogeFile(item,path.join(outputDir,name),{fetchImpl});
 }
 const fovText=result.filter(v=>typeof v==='string').join('\n'),horizontalFov=Number(fovText.match(/Horizontal FOV:\s*([\d.]+)/)?.[1]),verticalFov=Number(fovText.match(/Vertical FOV:\s*([\d.]+)/)?.[1]);
 if(![horizontalFov,verticalFov].every(validFov))throw Error('MoGe returned invalid camera estimates.');
 return {...await inspectArtifacts(outputDir),horizontalFov,verticalFov};
}
export function mogePhotoIndices(references){return references.flatMap((r,i)=>r.kind!=='floorplan'&&r.origin!=='generated'?[i]:[]);}
export async function prepareMogeReferences({jobDir,references,imagePaths,cacheRoot,onProgress=async()=>{},runner=runMogeCloud}){
 if(references.length!==imagePaths.length||references.length>10)throw Error('Invalid depth reference list.');
 const indices=mogePhotoIndices(references);if(!indices.length)return {status:'skipped',reason:'no-original-photographs',views:[]};
 cacheRoot||=path.join(path.dirname(path.dirname(jobDir)),'moge-cache');
 const views=[],depthDir=path.join(jobDir,'moge');await fs.mkdir(depthDir,{recursive:true});
 for(const index of indices){
  const file=await fs.realpath(imagePaths[index]),jobRoot=await fs.realpath(jobDir);if(!localFile(jobRoot,file))throw Error('Depth source must be inside the current job.');
  const bytes=await fs.readFile(file),sourceSha256=hash(bytes),cacheKey=hash(JSON.stringify({sourceSha256,...settings})),cached=path.join(cacheRoot,cacheKey),target=path.join(depthDir,'view-'+index);let info;
  await onProgress({stage:'Cloud MoGe-2: photo '+(views.length+1)+' de '+indices.length});
  try{const saved=JSON.parse(await fs.readFile(path.join(cached,'complete.json'),'utf8')),actual=await inspectArtifacts(cached);if(saved.sourceSha256===sourceSha256&&JSON.stringify(saved.settings)===JSON.stringify(settings)&&JSON.stringify(saved.files)===JSON.stringify(actual.files)&&[saved.horizontalFov,saved.verticalFov].every(validFov))info={...actual,horizontalFov:saved.horizontalFov,verticalFov:saved.verticalFov};}catch{}
  if(!info){try{info=await runner({imagePath:file,outputDir:cached,onProgress});await writeJson(path.join(cached,'complete.json'),{sourceSha256,settings,...info});}catch(error){if(error.publicMessage)throw error;throw publicError('The free MoGe-2 service could not complete depth estimation for this photo. References have been preserved. Try again later.');}}
  await fs.mkdir(target,{recursive:true});for(const name of required)await fs.copyFile(path.join(cached,name),path.join(target,name));
  views.push({referenceIndex:index,sourceName:references[index].name,sourceSha256,room:references[index].room||'',frame:'independent-camera-opengl',units:'estimated-metres',...info,ply:path.join(target,'pointcloud.ply'),glb:path.join(target,'pointcloud.glb'),depthPreview:path.join(target,'depth-preview.png')});
 }
 const manifest={status:'ready',model:settings.model,provider:MOGE_HOST,aligned:false,views};await writeJson(path.join(depthDir,'manifest.json'),manifest);return manifest;
}
