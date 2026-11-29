import assert from'node:assert/strict';import fs from'node:fs/promises';import path from'node:path';import{randomUUID}from'node:crypto';
import{brokerHealth,startBrokeredBlender,sendBrokerRequest}from'./blender-broker.mjs';
const runtime=path.resolve('runtime');await fs.mkdir(runtime,{recursive:true});const root=await fs.mkdtemp(path.join(runtime,'broker-test-')),directory=path.join(root,'runtime/blender-broker'),jobDir=path.join(root,'runtime/jobs/private');
try{
 await fs.mkdir(directory,{recursive:true});await fs.mkdir(jobDir,{recursive:true});const health={protocol:1,pid:123,lastSeen:new Date().toISOString()};await fs.writeFile(path.join(directory,'health.json'),JSON.stringify(health));
 assert.ok(await brokerHealth(directory));assert.equal(await brokerHealth(directory,{now:()=>Date.now()+20000}),null);
 assert.equal(await startBrokeredBlender(jobDir,{env:{}}),null);
 await assert.rejects(startBrokeredBlender(jobDir,{env:{ARKBOT_BLENDER_BROKER_DIR:directory},platform:'linux'}),/private Windows/);
 const calls=[],handleId=randomUUID();const options={root,platform:'win32',env:{ARKBOT_BLENDER_BROKER_DIR:directory},port:54321,request:async(dir,value,transport)=>{assert.equal(dir,directory);assert.equal(transport.timeoutMs,value.action==='start'?300000:20000);calls.push(value);return value.action==='start'?{pid:5000,port:54321,handleId}:{ok:true};}};
 const process=await startBrokeredBlender(jobDir,options);assert.equal(process.brokered,true);assert.equal(process.port,54321);assert.deepEqual(Object.keys(calls[0]).sort(),['action','jobDir','port']);await process.stop();await process.stop();assert.equal(calls.length,2);assert.equal(calls[1].handleId,handleId);
 let stopAttempts=0;const retryProcess=await startBrokeredBlender(jobDir,{...options,request:async(dir,value)=>{if(value.action==='start')return{pid:5000,port:54321,handleId};if(++stopAttempts===1)throw Error('Temporary local transport failure.');return{ok:true};}});await assert.rejects(retryProcess.stop(),/Temporary/);await Promise.all([retryProcess.stop(),retryProcess.stop()]);assert.equal(stopAttempts,2);
 await assert.rejects(startBrokeredBlender(root,options),/runtime\/jobs/);await assert.rejects(startBrokeredBlender(jobDir,{...options,port:0}),/port/);
 await fs.writeFile(path.join(directory,'health.json'),JSON.stringify({...health,lastSeen:'2000-01-01T00:00:00Z'}));await assert.rejects(startBrokeredBlender(jobDir,options),/offline/);
 await fs.writeFile(path.join(directory,'capability'),'test-local-capability-012345678901234567890');await fs.mkdir(path.join(directory,'responses'),{recursive:true});await fs.mkdir(path.join(directory,'requests'),{recursive:true});
 const request=sendBrokerRequest(directory,{action:'stop',handleId},{timeoutMs:2000});let pending;
 for(let i=0;i<100;i++){const files=await fs.readdir(path.join(directory,'requests'));const name=files.find(n=>n.endsWith('.json'));if(name){pending=JSON.parse(await fs.readFile(path.join(directory,'requests',name),'utf8'));break;}await new Promise(r=>setTimeout(r,5));}
 assert.equal(pending.action,'stop');assert.ok(pending.token.length>32);await fs.writeFile(path.join(directory,'responses',pending.id+'.json'),JSON.stringify({id:pending.id,ok:true}));await request;assert.deepEqual(await fs.readdir(path.join(directory,'requests')),[]);assert.deepEqual(await fs.readdir(path.join(directory,'responses')),[]);
 console.log('PASS: private Windows broker confines jobs, rejects stale health/invalid ports/platforms, passes no executable/code, stops only the owned handle, and correlates authenticated file requests. No processes or models launched.');
}finally{assert.ok(root.startsWith(runtime+path.sep));await fs.rm(root,{recursive:true,force:true,maxRetries:4,retryDelay:100});}
