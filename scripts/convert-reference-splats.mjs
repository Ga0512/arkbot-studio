import fs from 'node:fs/promises';
import path from 'node:path';
import net from 'node:net';
import {fileURLToPath} from 'node:url';
import {randomUUID,createHash} from 'node:crypto';
import {startBrokeredBlender} from '../worker/blender-broker.mjs';
import {blenderCommand} from '../worker/mcp-client.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const job=path.join(root,'runtime/jobs','hero-splats-'+randomUUID());
await fs.mkdir(job,{recursive:true});
await fs.copyFile(path.join(root,'public/preview/launch-quality/moge-pointcloud.ply'),path.join(job,'source.ply'));
await fs.copyFile(path.join(root,'public/preview/launch-quality/ply-alignment.json'),path.join(job,'ply-alignment.json'));
const port=await new Promise((resolve,reject)=>{const s=net.createServer();s.once('error',reject);s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>resolve(p));});});
const owned=await startBrokeredBlender(job,{port,env:{ARKBOT_BLENDER_BROKER_DIR:path.join(root,'runtime/blender-broker')}});
if(!owned)throw Error('The private Blender broker is required.');
await fs.writeFile(path.join(job,'pipeline.json'),JSON.stringify({port,pid:owned.pid,method:'fixed-conversion-through-blender-mcp',startedAt:new Date().toISOString()},null,2));
console.log(JSON.stringify({job,port}));
try{
 const source=await fs.readFile(path.join(root,'scripts/convert-reference-splats.py'),'utf8');
 const result=await blenderCommand('execute_code',{code:source+'\nconvert_reference_splats('+JSON.stringify(job.replaceAll('\\','/'))+')\n'},port);
 await fs.writeFile(path.join(job,'mcp-result.json'),JSON.stringify(result,null,2));
 if(!result.result?.result?.includes('ARKBOT_SPLATS_READY:'))throw Error('Point-to-Gaussian conversion did not finish.');
 const report=JSON.parse(await fs.readFile(path.join(job,'conversion.json'),'utf8'));
 report.converterSourceSha256=createHash('sha256').update(source).digest('hex');
 await fs.writeFile(path.join(job,'conversion.json'),JSON.stringify(report,null,2));
 console.log(JSON.stringify({job,sourcePoints:report.sourcePointCount,full:report.outputs.full,mobile:report.outputs.mobile,seconds:report.elapsedSeconds}));
}finally{await owned.stop();console.log('Owned conversion Blender stopped.');}
