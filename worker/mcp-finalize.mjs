import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {blenderCommand} from './mcp-client.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');

export function inspectRoomGlb(bytes){
 if(bytes.length<20||bytes.readUInt32LE(0)!==0x46546c67||bytes.readUInt32LE(16)!==0x4e4f534a)throw Error('Invalid room GLB.');
 const data=JSON.parse(bytes.subarray(20,20+bytes.readUInt32LE(12)).toString('utf8').trim());
 if(data.scenes?.length!==1||(data.scene!==undefined&&data.scene!==0))throw Error('Room export contains extra scenes.');
 if(!data.meshes?.length)throw Error('Room export has no mesh.');
 if(data.cameras?.length||data.extensions?.KHR_lights_punctual?.lights?.length)throw Error('Reference cameras or lights entered the room export.');
 if((data.buffers||[]).some(b=>b.uri)||(data.images||[]).some(i=>i.bufferView===undefined))throw Error('Room textures and buffers must be embedded.');
 if((data.nodes||[]).some(n=>n.extras?.moge_reference_only||/^MOGE_/i.test(n.name||''))||(data.meshes||[]).some(m=>(m.primitives||[]).some(p=>p.mode===0)))throw Error('Reference guides entered the room export.');
 return{scenes:1,meshes:data.meshes?.length||0,images:data.images?.length||0,bytes:bytes.length};
}

/** Trusted fixed source through the same Blender MCP; no model/API call. */
export async function finalizeMcpRoom({jobDir,port,onProgress=async()=>{},command=blenderCommand,width=1200,samples=16,render=true}){
 const jobs=await fs.realpath(path.join(root,'runtime/jobs')),dir=await fs.realpath(jobDir),relative=path.relative(jobs,dir);
 if(!relative||relative==='..'||relative.startsWith('..'+path.sep)||path.isAbsolute(relative))throw Error('Delivery requires a private job directory.');
 if(!Number.isInteger(width)||width<400||width>1600||!Number.isInteger(samples)||samples<4||samples>64)throw Error('Invalid delivery render settings.');
 const source=await fs.readFile(new URL('./delivery-finalizer.py',import.meta.url),'utf8');
 let notes;try{const old=JSON.parse(await fs.readFile(path.join(dir,'metadata.json'),'utf8'));if(Array.isArray(old.notes))notes=old.notes.filter(n=>typeof n==='string').slice(0,30);}catch(error){if(error.code!=='ENOENT')throw error;}
 const started=Date.now(),phases=render?['prepare','structure','preview','walk-left','walk-right','roundtrip']:['prepare'];
 for(const phase of phases){await onProgress({stage:phase==='prepare'?'Saving the native scene, calculating camera metadata and exporting the room':'Rendering delivery evidence: '+phase});
  const code=source+'\ndeliver_room('+JSON.stringify(dir.replaceAll('\\','/'))+', '+JSON.stringify(phase)+', width='+width+', samples='+samples+', notes='+JSON.stringify(notes||null).replace(/^null$/,'None')+')\n';
  const result=await command('execute_code',{code},port),output=result.result?.result||'';
  if(!output.includes(phase==='prepare'?'ARKBOT_DELIVERY_READY:':'ARKBOT_DELIVERY_RENDER:'+phase))throw Error('Blender did not finish delivery phase '+phase+'.');
 }
 const glb=inspectRoomGlb(await fs.readFile(path.join(dir,'model.glb'))),metadata=JSON.parse(await fs.readFile(path.join(dir,'metadata.json'),'utf8'));
 if(!metadata.camera?.intrinsics||!metadata.bounds?.min||!metadata.bounds?.max)throw Error('Fixed room delivery metadata is incomplete.');
 const report={...glb,engine:'fixed-blender-mcp',sourceSha256:createHash('sha256').update(source).digest('hex'),elapsedMs:Date.now()-started,modelCalls:0,rendered:render,browserVisuallyChecked:false};
 await fs.writeFile(path.join(dir,'delivery-report.json'),JSON.stringify(report,null,2));return{metadata,report};
}
