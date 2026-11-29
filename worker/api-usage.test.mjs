import assert from 'node:assert/strict';
import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';
import {createApiUsageMeter,tokenUsage,apiBudget} from './api-usage.mjs';
import {createOpenAIClient} from './openai-client.mjs';
import {buildApiMcpJob} from './api-mcp-job.mjs';
const dir=await fs.mkdtemp(path.join(os.tmpdir(),'arkbot-usage-'));
try{
 const u={input_tokens:1000,input_tokens_details:{cached_tokens:200},output_tokens:100,output_tokens_details:{reasoning_tokens:80}};
 assert.equal(tokenUsage(u,'gpt-6-astra').estimateUsd,.0132);
 assert.equal(tokenUsage({...u,input_tokens:300000},'gpt-6-astra').estimateUsd,(299800*10+200)*2/1e6+100*75/1e6);
 assert.equal(tokenUsage(u,'unknown').estimateUsd,null);assert.equal(tokenUsage({input_tokens:1,output_tokens:1,input_tokens_details:{cached_tokens:2}},'gpt-6-astra'),null);
 assert.throws(()=>apiBudget({ARKBOT_GENERATION_TOKEN_BUDGET_USD:'0'}),/budget/);assert.equal(apiBudget({},'edit'),5);
 const snapshots=[],meter=createApiUsageMeter({jobDir:dir,budgetUsd:.01,onSnapshot:s=>snapshots.push(s)});let requests=0;
 const client=createOpenAIClient({key:'never-write-this-key',...meter,fetchImpl:async()=>{requests++;return new Response(JSON.stringify({id:'r1',model:'gpt-6-astra',status:'incomplete',usage:u}));}});
 await assert.rejects(()=>client({model:'gpt-6-astra'}),/did not complete/);
 assert.equal(meter.snapshot().responses,1);assert.equal(meter.snapshot().complete,true);
 await assert.rejects(()=>client({model:'gpt-6-astra'}),e=>e.code==='API_BUDGET_REACHED');assert.equal(requests,1);
 const log=await fs.readFile(path.join(dir,'api-usage.jsonl'),'utf8');assert.ok(!log.includes('never-write-this-key'));assert.equal(snapshots.at(-1).estimatedTokenCostUsd,.0132);
 const uncertain=createApiUsageMeter({jobDir:dir,budgetUsd:1});const id=await uncertain.beforeRequest();await uncertain.onRequestError({requestId:id});assert.equal(uncertain.snapshot().complete,false);await assert.rejects(uncertain.beforeRequest,e=>e.code==='API_USAGE_UNCERTAIN');
 const duplicate=createApiUsageMeter({jobDir:dir,budgetUsd:1});const rid=await duplicate.beforeRequest();await duplicate.onUsage(u,'gpt-6-astra',{requestId:rid});await duplicate.onUsage(u,'gpt-6-astra',{requestId:rid});assert.equal(duplicate.snapshot().responses,1);
 await assert.rejects(()=>buildApiMcpJob({key:'private',jobDir:dir,onUsageSnapshot:s=>snapshots.push(s)},{fetchImpl:async()=>new Response(JSON.stringify({id:'meter-fixture',model:'gpt-6-astra',status:'completed',usage:u,output:[{type:'message',content:[{type:'output_text',text:'{"allow":true}'}]}]})),build:async({runJson})=>{await runJson({cwd:dir,prompt:'Test',outputSchema:{type:'object',properties:{allow:{type:'boolean'}},required:['allow'],additionalProperties:false}});throw Error('Later visual failure');}}),e=>e.apiUsage.responses===1&&e.apiUsage.estimatedTokenCostUsd===.0132);
 console.log('PASS: durable failed/incomplete API accounting, cached/reasoning and long-context pricing, budget admission, uncertain charges stop new calls, callback deduplication and credential exclusion. No provider calls.');
}finally{await fs.rm(dir,{recursive:true,force:true});}
