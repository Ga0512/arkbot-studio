import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {startWorker} from './run.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
export async function startLocalWorker({port=3004,config,start=startWorker}={}){
 if(!Number.isInteger(port)||port<1024||port>65535)throw Error('Use a local website port between 1024 and 65535.');
 config||=JSON.parse(await fs.readFile(path.join(root,'runtime/config.json'),'utf8'));
 // The private launcher must not inherit the online operator URL from config.
 return start({...config,siteUrl:'http://127.0.0.1:'+port});
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const index=process.argv.indexOf('--port'),port=index<0?3004:Number(process.argv[index+1]);
 startLocalWorker({port}).then(()=>console.log('Private local processor started.')).catch(()=>{console.error('Could not start the local processor. Check the site, launcher and processor port.');process.exitCode=1;});
}
