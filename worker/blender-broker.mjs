import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';
const projectRoot=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));

export async function brokerHealth(directory,{now=Date.now}={}){
 try{const health=JSON.parse(await fs.readFile(path.join(directory,'health.json'),'utf8'));return health.protocol===1&&Number.isInteger(health.pid)&&health.pid>0&&now()-Date.parse(health.lastSeen)<10000&&now()>=Date.parse(health.lastSeen)?health:null;}catch{return null;}
}

export async function sendBrokerRequest(directory,request,{timeoutMs=75000}={}){
 const id=randomUUID(),token=(await fs.readFile(path.join(directory,'capability'),'utf8')).trim();
 if(!/^[A-Za-z0-9+/_=-]{32,256}$/.test(token))throw Error('Invalid local Blender broker capability.');
 const target=path.join(directory,'requests',id+'.json'),responseFile=path.join(directory,'responses',id+'.json');
 await fs.mkdir(path.dirname(target),{recursive:true});const temporary=target+'.tmp';
 await fs.writeFile(temporary,JSON.stringify({...request,id,token}),{flag:'wx'});await fs.rename(temporary,target);
 const until=Date.now()+timeoutMs;
 try{while(Date.now()<until){try{const response=JSON.parse(await fs.readFile(responseFile,'utf8'));if(response.id!==id)throw Error('Blender broker returned a mismatched request.');if(!response.ok)throw Error(response.error||'Blender broker rejected the request.');return response;}catch(error){if(error.code!=='ENOENT')throw error;}await pause(150);}throw Error('The local Blender broker did not respond. Check runtime/blender-broker/broker.stderr.log.');}
 finally{await fs.rm(target,{force:true}).catch(()=>{});await fs.rm(responseFile,{force:true}).catch(()=>{});}
}

/** A narrowly scoped local Windows launcher; never a public code-execution service. */
export async function startBrokeredBlender(jobDir,{port,env=process.env,root=projectRoot,platform=process.platform,request=sendBrokerRequest}={}){
 if(!env.ARKBOT_BLENDER_BROKER_DIR)return null;
 if(platform!=='win32')throw Error('The PowerShell Blender broker is only for private Windows testing.');
 const expected=path.resolve(root,'runtime/blender-broker'),directory=await fs.realpath(env.ARKBOT_BLENDER_BROKER_DIR);
 if(directory.toLowerCase()!==expected.toLowerCase())throw Error('Use the project-local Blender broker directory.');
 const jobs=await fs.realpath(path.join(root,'runtime/jobs')),job=await fs.realpath(jobDir),relative=path.relative(jobs,job);
 if(!relative||relative==='..'||relative.startsWith('..'+path.sep)||path.isAbsolute(relative))throw Error('The broker only accepts private runtime/jobs directories.');
 for(let current=path.resolve(jobDir);current!==path.resolve(jobs);current=path.dirname(current))if((await fs.lstat(current)).isSymbolicLink())throw Error('Linked job directories cannot use the Blender broker.');
 if(!Number.isInteger(port)||port<1024||port>65535)throw Error('Invalid Blender broker port.');
 if(!await brokerHealth(directory))throw Error('The local Blender broker is offline. Run scripts/start-blender-broker.ps1.');
 const started=await request(directory,{action:'start',jobDir:job,port},{timeoutMs:300000});
 if(!Number.isInteger(started.pid)||started.pid<1||started.port!==port||! /^[a-f0-9-]{36}$/.test(started.handleId||''))throw Error('Invalid Blender broker startup result.');
 let stopped=false,stopping;
 return {port,pid:started.pid,brokered:true,async stop(){if(stopped)return;if(stopping)return stopping;stopping=request(directory,{action:'stop',handleId:started.handleId},{timeoutMs:20000}).then(()=>{stopped=true;}).finally(()=>{stopping=null;});return stopping;}};
}
