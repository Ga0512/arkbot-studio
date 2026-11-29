import net from 'node:net';
import path from 'node:path';
import {realpath} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
export function blenderCommand(type,params={},port=9881){return new Promise((resolve,reject)=>{
  const socket=net.connect({host:'127.0.0.1',port});let body='';
  const timer=setTimeout(()=>socket.destroy(Error('Blender did not respond in time.')),240000);
  socket.on('connect',()=>socket.write(JSON.stringify({type,params})));
  socket.on('data',chunk=>{body+=chunk.toString();if(body.length>8e6)return socket.destroy(Error('Resposta Blender muito grande.'));let parsed;try{parsed=JSON.parse(body);}catch{return;}clearTimeout(timer);socket.end();if(parsed.status==='error')reject(Error(parsed.message||'Blender error.'));else resolve(parsed);});
  socket.on('error',error=>{clearTimeout(timer);reject(error);});socket.on('end',()=>{clearTimeout(timer);if(!body)reject(Error('Blender desconectado.'));});
});}
export async function buildInBlender(jobDir,mode='build',{quality='preview',referenceAspect=1.5}={}){
  const jobs=await realpath(path.join(root,'runtime/jobs')),dir=await realpath(jobDir);
  const relative=path.relative(jobs,dir);if(!relative||relative.startsWith('..')||path.isAbsolute(relative)||!['build','render'].includes(mode)||!['preview','high'].includes(quality)||!Number.isFinite(referenceAspect)||referenceAspect<.25||referenceAspect>4)throw Error('Invalid working directory or quality setting.');
  const builder=path.join(root,'worker/scene-builder.py');
  // Only fixed trusted Python is sent over MCP. Model output stays in spec.json.
  return blenderCommand('execute_code',{code:`import runpy\nrunpy.run_path(${JSON.stringify(builder.replaceAll('\\','/'))}, init_globals={"JOB_DIR": ${JSON.stringify(dir.replaceAll('\\','/'))}, "MODE": ${JSON.stringify(mode)}, "RENDER_QUALITY": ${JSON.stringify(quality)}, "REFERENCE_ASPECT": ${JSON.stringify(referenceAspect)}})\nprint("ROOMSTAGE_OK")`});
}
