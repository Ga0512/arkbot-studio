import assert from 'node:assert/strict';
import http from 'node:http';
import {createHash} from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {ASTRA_MODEL,REQUESTED_ASTRA_MODEL,requireAstraModel,requireAstraSelection,confirmAstraAvailable,probePro,runProJson,openAstraToolSession} from './pro-client.mjs';
import {runAstraMcp} from './astra-mcp.mjs';
import {reviewAstraArtifacts,visualCriteria} from './visual-quality.mjs';

assert.equal(ASTRA_MODEL,'gpt-6-astra','the product default stays unchanged');
assert.equal(requireAstraSelection(REQUESTED_ASTRA_MODEL),'gpt-6.2-astra');
assert.throws(()=>requireAstraModel(REQUESTED_ASTRA_MODEL),e=>e.code==='ASTRA_MODEL_REQUIRED');
assert.equal(requireAstraModel(REQUESTED_ASTRA_MODEL,REQUESTED_ASTRA_MODEL),REQUESTED_ASTRA_MODEL);
for(const model of ['gpt-6.1-sol','gpt-6.3-astra',null,'auto'])assert.throws(()=>requireAstraSelection(model));
let pages=0;
await confirmAstraAvailable({request:async(method,params)=>{assert.equal(method,'model/list');pages++;return params.cursor?{data:[{model:REQUESTED_ASTRA_MODEL}]}:{data:[{id:ASTRA_MODEL}],nextCursor:'page2'};}},REQUESTED_ASTRA_MODEL);
assert.equal(pages,2,'the requested ID is found across model/list pages');
await assert.rejects(confirmAstraAvailable({request:async()=>({data:[{id:ASTRA_MODEL}]})},REQUESTED_ASTRA_MODEL),e=>e.code==='ASTRA_UNAVAILABLE');

const jobsRoot=path.resolve('runtime/jobs');await fs.mkdir(jobsRoot,{recursive:true});
const job=await fs.mkdtemp(path.join(jobsRoot,'model-selection-test-'));
const calls=[],sockets=new Set();let returnedOverride;
const server=http.createServer();
// Local protocol fixture: no provider, account credentials or Blender connection.
server.on('upgrade',(request,socket)=>{
  sockets.add(socket);socket.on('close',()=>sockets.delete(socket));
  const accept=createHash('sha1').update(request.headers['sec-websocket-key']+'258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: '+accept+'\r\n\r\n');
  const send=value=>{const data=Buffer.from(JSON.stringify(value)),header=Buffer.alloc(data.length<126?2:4);header[0]=0x81;header[1]=data.length<126?data.length:126;if(data.length>=126)header.writeUInt16BE(data.length,2);socket.write(Buffer.concat([header,data]));};
  let buffer=Buffer.alloc(0);
  socket.on('data',chunk=>{
    buffer=Buffer.concat([buffer,chunk]);
    while(buffer.length>=2){let length=buffer[1]&127,offset=2;if(length===126){if(buffer.length<4)return;length=buffer.readUInt16BE(2);offset=4;}if(length===127)throw Error('Unexpected oversized test frame.');if(buffer.length<offset+4+length)return;const mask=buffer.subarray(offset,offset+4),data=Buffer.from(buffer.subarray(offset+4,offset+4+length));for(let i=0;i<data.length;i++)data[i]^=mask[i%4];buffer=buffer.subarray(offset+4+length);const message=JSON.parse(data.toString());if(message.id===undefined)continue;calls.push(message);let result={};
      if(message.method==='account/read')result={account:{type:'chatgpt',planType:'pro'}};
      if(message.method==='model/list')result={data:[{id:ASTRA_MODEL},{id:REQUESTED_ASTRA_MODEL}]};
      if(message.method==='thread/start')result={thread:{id:'offline-thread'},model:returnedOverride||message.params.model};
      if(message.method==='turn/start')result={turn:{id:'offline-turn'}};
      send({id:message.id,result});
      if(message.method==='turn/start')setTimeout(()=>{if(!socket.destroyed)send({method:'turn/completed',params:{threadId:'offline-thread',turn:{id:'offline-turn',status:'completed',items:[{type:'agentMessage',phase:'final_answer',text:'{"ok":true}'}]}}});},5);
    }
  });
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
try{
  const tokenFile=path.join(job,'test.capability');await fs.writeFile(tokenFile,'offline-test-capability-012345678901234567890');
  const config={endpoint:'ws://127.0.0.1:'+server.address().port,tokenFile,model:REQUESTED_ASTRA_MODEL};
  await fs.writeFile(path.join(job,'reference.png'),'offline reference bytes');
  const probe=await probePro(config);assert.equal(probe.model,REQUESTED_ASTRA_MODEL);assert.equal(probe.available,true);
  const input={prompt:'Return JSON.',cwd:job,imagePaths:['reference.png'],outputSchema:{type:'object',properties:{ok:{type:'boolean'}}}};
  assert.deepEqual(await runProJson(input,config),{ok:true});
  const mcp=await runAstraMcp({jobDir:job,prompt:'Offline tool-session selection check.',referencePath:path.join(job,'reference.png'),model:REQUESTED_ASTRA_MODEL,openSession:(handler,overrides)=>openAstraToolSession(handler,{...config,...overrides})});
  assert.equal(mcp.model,REQUESTED_ASTRA_MODEL);
  const proof=JSON.parse(await fs.readFile(path.join(job,'model-proof.json'),'utf8'));assert.equal(proof.model,REQUESTED_ASTRA_MODEL);assert.equal(proof.reasoningEffort,'high');
  const starts=calls.filter(call=>call.method==='thread/start');assert.equal(starts.length,2);for(const start of starts){assert.equal(start.params.model,REQUESTED_ASTRA_MODEL);assert.equal(start.params.config.model_reasoning_effort,'high');}
  returnedOverride=ASTRA_MODEL;
  const previousTurns=calls.filter(call=>call.method==='turn/start').length;
  await assert.rejects(runProJson(input,config),e=>e.code==='ASTRA_MODEL_REQUIRED');
  await assert.rejects(runAstraMcp({jobDir:job,prompt:'Must reject substitution.',referencePath:path.join(job,'reference.png'),model:REQUESTED_ASTRA_MODEL,openSession:(handler,overrides)=>openAstraToolSession(handler,{...config,...overrides})}),e=>e.code==='ASTRA_MODEL_REQUIRED');
  assert.equal(calls.filter(call=>call.method==='turn/start').length,previousTurns,'a returned-ID mismatch never starts generation');
  await assert.rejects(runAstraMcp({model:'gpt-6.3-astra'}),e=>e.code==='ASTRA_MODEL_REQUIRED');
  await fs.writeFile(path.join(job,'model.glb'),'offline model');await fs.writeFile(path.join(job,'preview.png'),'offline render');
  const report=await reviewAstraArtifacts({jobDir:job,model:REQUESTED_ASTRA_MODEL,referenceNames:['reference.png'],renderNames:['preview.png'],runJson:async()=>({criteria:Object.fromEntries(visualCriteria.map(key=>[key,{pass:true,evidence:'Offline test evidence.'}])),findings:[],uncertainties:[],summary:'Offline test.'})});
  assert.equal(report.reviewerModel,REQUESTED_ASTRA_MODEL);assert.equal(report.reasoningEffort,'high');
  await assert.rejects(reviewAstraArtifacts({model:'unknown'}),e=>e.code==='ASTRA_MODEL_REQUIRED');
}finally{
  for(const socket of sockets)socket.destroy();await new Promise(resolve=>server.close(resolve));
  if(!path.resolve(job).startsWith(jobsRoot+path.sep))throw Error('Invalid test cleanup path.');await fs.rm(job,{recursive:true,force:true});
}
console.log('PASS: explicit 6.2 selection survives Pro probe, JSON and MCP sessions, exact returned-ID checks, high-effort proof and review labels; legacy default unchanged. Offline fixture only.');
