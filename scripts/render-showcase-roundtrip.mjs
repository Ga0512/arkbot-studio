import fs from 'node:fs/promises';
import path from 'node:path';
import net from 'node:net';
import {startBrokeredBlender} from '../worker/blender-broker.mjs';
import {blenderCommand} from '../worker/mcp-client.mjs';
import {finalizeShowcaseMetadata} from './showcase-metadata.mjs';
const id=process.argv[2];
if(!['classroom','barcelona-pavilion'].includes(id))throw Error('Choose an approved showcase source.');
const job=path.resolve('runtime/jobs/landing-showcase-20261124',id);
const port=await new Promise(resolve=>{const server=net.createServer();server.listen(0,'127.0.0.1',()=>{const port=server.address().port;server.close(()=>resolve(port));});});
const owned=await startBrokeredBlender(job,{port,env:{ARKBOT_BLENDER_BROKER_DIR:path.resolve('runtime/blender-broker')}});
try {
  const source=await fs.readFile(new URL('./render-showcase-roundtrip.py',import.meta.url),'utf8');
  const result=await blenderCommand('execute_code',{code:source+'\nrender_showcase_roundtrip('+JSON.stringify(job.replaceAll('\\','/'))+')\n'},port);
  await fs.writeFile(path.join(job,'roundtrip-mcp-result.json'),JSON.stringify(result,null,2));
  console.log(JSON.stringify({id,status:result.status,result:result.result?.result?.slice(-500)}));
  if(result.status!=='success'||!result.result?.result?.includes('SHOWCASE_ROUNDTRIP_READY'))throw Error('GLB verification did not finish.');
  console.log(JSON.stringify(await finalizeShowcaseMetadata(job,id)));
} finally {await owned.stop();}
