import fs from 'node:fs/promises';import path from 'node:path';import net from 'node:net';import{fileURLToPath}from'node:url';import{startBrokeredBlender}from'../worker/blender-broker.mjs';import{blenderCommand}from'../worker/mcp-client.mjs';import{finalizeShowcaseMetadata}from'./showcase-metadata.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),id=process.argv[2];if(!['classroom','barcelona-pavilion'].includes(id))throw Error('Use classroom or barcelona-pavilion.');const job=path.join(root,'runtime/jobs/landing-showcase-20261124',id);await fs.mkdir(job,{recursive:true});
const port=await new Promise((resolve,reject)=>{const s=net.createServer();s.once('error',reject);s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>resolve(p));});});
const owned=await startBrokeredBlender(job,{port,env:{ARKBOT_BLENDER_BROKER_DIR:path.join(root,'runtime/blender-broker')}});if(!owned)throw Error('Private Blender broker required.');
const state={id,job,port,pid:owned.pid,startedAt:new Date().toISOString()};await fs.writeFile(path.join(job,'pipeline.json'),JSON.stringify(state,null,2));
try{
 await fs.rm(path.join(job,'texture-optimization.json'),{force:true});
 const source=await fs.readFile(path.join(root,'scripts/prepare-showcase-assets.py'),'utf8');const result=await blenderCommand('execute_code',{code:source+'\nprepare_showcase('+JSON.stringify(job.replaceAll('\\','/'))+', '+JSON.stringify(id)+')\n'},port);await fs.writeFile(path.join(job,'mcp-result.json'),JSON.stringify(result,null,2));console.log(JSON.stringify({id,mcpStatus:result.status}));
 if(result.status!=='success'||!result.result?.result?.includes('SHOWCASE_READY'))throw Error('Showcase preparation did not finish. Inspect the private MCP result.');
 console.log(JSON.stringify(await finalizeShowcaseMetadata(job,id)));
}finally{await owned.stop();console.log('Owned showcase Blender stopped.');}
