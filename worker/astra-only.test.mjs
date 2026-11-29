import assert from 'node:assert/strict';
import {ASTRA_MODEL,requireAstraModel,probePro} from './pro-client.mjs';
assert.equal(requireAstraModel('gpt-6-astra'),ASTRA_MODEL);
for(const model of ['gpt-6.2-astra','gpt-6.1-sol','claude-fable-5-2',undefined,null,'auto'])assert.throws(()=>requireAstraModel(model),error=>error.code==='ASTRA_MODEL_REQUIRED');
await assert.rejects(probePro({model:'gpt-6.1-sol'}),error=>error.code==='ASTRA_MODEL_REQUIRED');
console.log('PASS: explicit Astra-only model guard; alternate models rejected before connection or generation.');
