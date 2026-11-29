import fs from 'node:fs/promises';import path from 'node:path';import net from 'node:net';import{fileURLToPath}from'node:url';
import{brokerHealth}from'./blender-broker.mjs';import{localProHealth}from'./pro-health.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
function loopbackPort(port){return new Promise(resolve=>{const socket=net.connect({host:'127.0.0.1',port});socket.setTimeout(1000);socket.once('connect',()=>{socket.destroy();resolve(true);});socket.once('error',()=>resolve(false));socket.once('timeout',()=>{socket.destroy();resolve(false);});});}
export async function processorHealth({siteUrl,publicMode=false,pro=false,fetchImpl=fetch,env=process.env,localPort=loopbackPort,proProbe=localProHealth}={}){
 if(!siteUrl){siteUrl=env.ARKBOT_SITE_URL;if(!siteUrl){const config=JSON.parse(await fs.readFile(path.join(root,'runtime/config.json'),'utf8'));siteUrl=config.siteUrl;}}
 const url=new URL(siteUrl);if(url.protocol!=='https:'&&!(url.protocol==='http:'&&['127.0.0.1','localhost'].includes(url.hostname)))throw Error('Use HTTPS or a loopback site for the health probe.');
 const response=await fetchImpl(url.origin+'/api/config',{signal:AbortSignal.timeout(10000)});if(!response.ok)throw Error('Site readiness returned HTTP '+response.status+'.');const config=await response.json();
 const checks={processorLock:await localPort(9882),processorOnline:config.workerOnline===true,blenderEngine:(config.workerEngines||[]).includes(publicMode?'blender-mcp-api':'blender-mcp')};
 if(pro){checks.proConnected=(await proProbe()).available===true;if(process.platform==='win32')checks.privateLauncher=Boolean(await brokerHealth(env.ARKBOT_BLENDER_BROKER_DIR||path.join(root,'runtime/blender-broker')));}
 return {ready:Object.values(checks).every(Boolean),siteUrl:url.origin,mode:publicMode?'public-api':pro?'private-pro':'processor',checks,apiKeyConfigured:Boolean(env.ARKBOT_OPENAI_API_KEY),publicApiRequiresDedicatedLinuxWorker:publicMode};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){try{const report=await processorHealth({publicMode:process.argv.includes('--public'),pro:process.argv.includes('--pro')});console.log(JSON.stringify(report));if(!report.ready)process.exitCode=1;}catch(error){console.error('Processor readiness failed: '+error.message);process.exitCode=1;}}
