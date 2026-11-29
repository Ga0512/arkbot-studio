import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
export const apiTokenRates=Object.freeze({input:10,cached:1,cacheWrite:12.5,output:50,per:1e6,checked:'2026-11-28',source:'https://developers.openai.com/api/docs/models/gpt-6-astra'});
const failure=(message,code)=>Object.assign(Error(message),{code,publicMessage:true});
export function tokenUsage(value,model){
 const input=value?.input_tokens,output=value?.output_tokens,cached=value?.input_tokens_details?.cached_tokens??0,write=value?.input_tokens_details?.cache_write_tokens??0,reasoning=value?.output_tokens_details?.reasoning_tokens??0;
 if(![input,output,cached,write,reasoning].every(n=>Number.isSafeInteger(n)&&n>=0)||cached+write>input||reasoning>output)return null;
 const known=/^gpt-6-astra(?:-\d{4}-\d{2}-\d{2})?$/.test(model||''),long=input>272000;
 const estimateUsd=known?((input-cached-write)*10+cached+write*12.5)*(long?2:1)/1e6+output*50*(long?1.5:1)/1e6:null;
 return {input,output,cached,cacheWrite:write,reasoning,estimateUsd,longContext:long};
}
export function apiBudget(env=process.env,kind='generation'){
 const raw=env[kind==='edit'?'ARKBOT_EDIT_TOKEN_BUDGET_USD':'ARKBOT_GENERATION_TOKEN_BUDGET_USD'];
 const value=raw===undefined?(kind==='edit'?5:25):Number(raw);
 if(!Number.isFinite(value)||value<=0||value>1000)throw failure('The processor token budget is not configured correctly.','API_BUDGET_INVALID');
 return value;
}
// This stops NEW requests at the threshold. A request already in flight can
// exceed it; cloud/compute charges and missing provider usage are not estimated.
export function createApiUsageMeter({jobDir,budgetUsd,onSnapshot=async()=>{}}){
 const events=[],requests=new Map();let pending=Promise.resolve();
 const snapshot=()=>({provider:'openai',subscription:false,accountingVersion:1,requests:requests.size,responses:events.filter(e=>e.type==='response').length,complete:events.every(e=>e.type!=='error'&&!(e.type==='response'&&e.tokens?.estimateUsd==null))&&[...requests.values()].every(r=>r.finished),estimatedTokenCostUsd:events.reduce((sum,e)=>sum+(e.tokens?.estimateUsd||0),0),budgetUsd,budgetPolicy:'Stop new requests at the estimated token threshold; in-flight usage may exceed it. Cloud and compute excluded.',rates:apiTokenRates});
 const save=async event=>{events.push(event);pending=pending.then(async()=>{await fs.appendFile(path.join(jobDir,'api-usage.jsonl'),JSON.stringify(event)+'\n',{mode:0o600});await fs.writeFile(path.join(jobDir,'api-usage.json'),JSON.stringify(snapshot(),null,2),{mode:0o600});await onSnapshot(snapshot());});await pending;};
 return {snapshot,
  async beforeRequest(){const s=snapshot();if(requests.size&&!s.complete)throw failure('Provider usage is incomplete. Further API calls were stopped; the scene was preserved.','API_USAGE_UNCERTAIN');if(s.estimatedTokenCostUsd>=budgetUsd)throw failure('The token spending threshold was reached. Further API calls were stopped; existing files were preserved.','API_BUDGET_REACHED');const requestId=randomUUID();requests.set(requestId,{finished:false});await save({type:'start',requestId,at:new Date().toISOString()});return requestId;},
  async onUsage(usage,model,{requestId,responseId,status}={}){if(!requests.has(requestId)||requests.get(requestId).finished)return;requests.get(requestId).finished=true;await save({type:'response',requestId,responseId:typeof responseId==='string'?responseId.slice(0,200):null,model:String(model||'').slice(0,100),status:String(status||'').slice(0,40),tokens:tokenUsage(usage,model),at:new Date().toISOString()});},
  async onRequestError({requestId}={}){if(!requests.has(requestId)||requests.get(requestId).finished)return;requests.get(requestId).finished=true;await save({type:'error',requestId,usageUnknown:true,at:new Date().toISOString()});}
 };
}
