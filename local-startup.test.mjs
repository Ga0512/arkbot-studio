import assert from 'node:assert/strict';
import {startLocalWorker} from './worker/run-local.mjs';
const config={siteUrl:'https://hosted.example',workerToken:'test-worker-capability',ownerTestToken:'test-owner-capability'};
let selected;const marker={online:true};
assert.equal(await startLocalWorker({port:3006,config,start:async value=>{selected=value;return marker;}}),marker);
assert.equal(selected.siteUrl,'http://127.0.0.1:3006');assert.equal(selected.workerToken,config.workerToken);assert.equal(config.siteUrl,'https://hosted.example','the hosted operator configuration is preserved');
for(const port of [0,1023,65536,NaN,3004.5,'3004'])await assert.rejects(startLocalWorker({port,config,start:async()=>{throw Error('Must not start');}}),/local website port/);
console.log('PASS: owner launcher targets loopback even with hosted operator configuration, preserves credentials/configuration, rejects invalid ports and starts no real service.');
