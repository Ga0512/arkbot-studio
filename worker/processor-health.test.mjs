import assert from'node:assert/strict';import{processorHealth}from'./processor-health.mjs';
const healthy={workerOnline:true,workerEngines:['blender-mcp','blender-mcp-api']};
const common={siteUrl:'https://example.test',fetchImpl:async()=>new Response(JSON.stringify(healthy)),localPort:async()=>true,env:{ARKBOT_OPENAI_API_KEY:'not-printed'}};
const report=await processorHealth({...common,publicMode:true});assert.equal(report.ready,true);assert.equal(report.apiKeyConfigured,true);assert.equal(JSON.stringify(report).includes('not-printed'),false);
assert.equal((await processorHealth({...common,fetchImpl:async()=>new Response(JSON.stringify({...healthy,workerOnline:false}))})).ready,false);
assert.equal((await processorHealth({...common,localPort:async()=>false})).ready,false);
assert.equal((await processorHealth({...common,publicMode:true,fetchImpl:async()=>new Response(JSON.stringify({workerOnline:true,workerEngines:['blender-mcp']}))})).ready,false);
await assert.rejects(processorHealth({...common,siteUrl:'http://remote.test'}),/HTTPS/);
console.log('PASS: processor health checks live engine heartbeat and local singleton lock, separates public capability, and never returns provider credentials. No service or model calls.');
