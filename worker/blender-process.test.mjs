import assert from'node:assert/strict';import{blenderEnvironment,publicApiWorkerAllowed}from'./blender-process.mjs';
const safe=blenderEnvironment('/jobs/private',{PATH:'/bin',ARKBOT_OPENAI_API_KEY:'secret',ARKBOT_WORKER_TOKEN:'secret',HF_TOKEN:'secret',AWS_SECRET_ACCESS_KEY:'secret',BLENDER_MCP_ADDON:'/app/addon.py'});
assert.equal(safe.PATH,'/bin');assert.equal(safe.BLENDER_MCP_ADDON,'/app/addon.py');for(const field of ['ARKBOT_OPENAI_API_KEY','ARKBOT_WORKER_TOKEN','HF_TOKEN','AWS_SECRET_ACCESS_KEY'])assert.equal(safe[field],undefined);
assert.equal(publicApiWorkerAllowed('https://example.test',{}),false);assert.equal(publicApiWorkerAllowed('http://127.0.0.1:3004',{}),true);assert.equal(publicApiWorkerAllowed('http://127.0.0.1.evil.test:3004',{}),false);
console.log('PASS: Blender child environment excludes provider/processor/cloud credentials, uses job-local home, and a personal workstation does not advertise a public API worker by default.');
