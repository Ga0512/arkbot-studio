import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {cameraPosesFromOmegaGlb} from './hybrid-camera-geometry.mjs';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const allowed=new Set(['https://huggingface.co','https://facebook-vggt-omega.hf.space','https://ruicheng-moge-2.hf.space']);
export function authenticatedDemoFetch(token,fetchImpl=fetch){return async(input,options={})=>{
 const url=new URL(typeof input==='string'||input instanceof URL?input:input.url);
 if(!allowed.has(url.origin)||url.username||url.password)throw Error('The token can only be sent to the official Hugging Face test services.');
 const headers=new Headers(options.headers);
 headers.set('Authorization','Bearer '+token);headers.set('X-HF-Authorization','Bearer '+token);
 return fetchImpl(input,{...options,headers,redirect:'error'});
};}
export function redactCloudError(value,token){return String(value).split(token).join('[redacted]').replace(/hf_[A-Za-z0-9]{8,}/g,'[redacted]');}
async function readToken(){let text='';for await(const chunk of process.stdin){text+=chunk;if(text.length>16000)throw Error('Invalid token input.');}let token;try{token=JSON.parse(text.trim()).token?.trim();}catch{}if(!/^hf_[A-Za-z0-9]{10,}$/.test(token||''))throw Error('Enter a valid Hugging Face access token.');return token;}
async function main(){
 if(!process.argv.includes('--token-stdin'))throw Error('Use scripts/test-hybrid-cloud.ps1 for hidden token entry.');
 let token=await readToken();const nativeFetch=globalThis.fetch,previousSession=process.env.ARKBOT_HYBRID_SESSION_ROOT;let session;
 try{
  const authenticated=authenticatedDemoFetch(token,nativeFetch);
  const account=await authenticated('https://huggingface.co/api/whoami-v2',{signal:AbortSignal.timeout(20000)});
  if(!account.ok)throw Error('Hugging Face did not accept this token (HTTP '+account.status+'). No images were sent.');
  console.log('Hugging Face token verified. Token stays in process memory.');
  const testsRoot=path.join(root,'runtime/hybrid-auth-tests'),index=process.argv.indexOf('--resume');
  session=index>=0?path.resolve(process.argv[index+1]||''):path.join(testsRoot,new Date().toISOString().replace(/[:.]/g,'-'));
  const relative=path.relative(testsRoot,session);if(!relative||relative.startsWith('..')||path.isAbsolute(relative))throw Error('Resume folder must be inside runtime/hybrid-auth-tests.');
  await fs.mkdir(session,{recursive:true});
  console.log('Test folder: '+session);console.log('Inference runs only in cloud demos. No paid inference endpoint is used.');
  process.env.ARKBOT_HYBRID_SESSION_ROOT=session;globalThis.fetch=authenticated;
  let previewExists=false;try{await fs.access(path.join(session,'poses/vggt-registered.glb'));previewExists=true;}catch{}
  if(previewExists)console.log('Reusing the completed VGGT output. No new VGGT generation or refused prediction-file request.');
  else{await import(pathToFileURL(path.join(root,'runtime/test-hybrid-poses.mjs')));if(process.exitCode)throw Error('Cloud pose inference did not complete. The submitted request is recorded in this folder.');}
  const access=JSON.parse(await fs.readFile(path.join(session,'poses/raw-prediction-access.json'),'utf8'));
  if(access.status!==200){
   const poses=cameraPosesFromOmegaGlb(await fs.readFile(path.join(session,'poses/vggt-registered.glb')));
   const prepared=JSON.parse(await fs.readFile(path.join(session,'poses/update_gallery_on_upload-result.json'),'utf8'));
   const names=prepared[2].map(x=>x.image?.orig_name);if(JSON.stringify(names)!==JSON.stringify(['view-0.png','view-1.png','view-2.png']))throw Error('Could not verify the source-image order of the camera markers.');
   poses.poses.forEach((pose,i)=>pose.sourceName=names[i]);await fs.writeFile(path.join(session,'poses/camera-poses-from-export.json'),JSON.stringify(poses,null,2));
   console.log('Recovered '+poses.poses.length+' relative poses from the already exported camera geometry. Lens calibration is not embedded; scale is still relative.');
  }
  await import(pathToFileURL(path.join(root,'runtime/test-hybrid-moge.mjs')));
  if(process.exitCode)throw Error('MoGe depth inference did not complete. Its request IDs have been preserved for resuming.');
  await fs.writeFile(path.join(session,'status.json'),JSON.stringify({status:'cloud-outputs-ready',alignmentValidated:false,paidEndpointUsed:false},null,2));
  console.log('Cloud camera/depth outputs are ready. They still require alignment and geometric quality review.');
 }catch(error){const message=redactCloudError(error.message,token);if(session)await fs.writeFile(path.join(session,'status.json'),JSON.stringify({status:'stopped',message,alignmentValidated:false},null,2));console.error(message);if(session)console.error('Resume this folder: '+session);process.exitCode=1;
 }finally{globalThis.fetch=nativeFetch;if(previousSession===undefined)delete process.env.ARKBOT_HYBRID_SESSION_ROOT;else process.env.ARKBOT_HYBRID_SESSION_ROOT=previousSession;token='';}
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(()=>{console.error('Could not start the hidden-token cloud test.');process.exitCode=1;});
