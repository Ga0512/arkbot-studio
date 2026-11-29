const fields=['inputTokens','cachedInputTokens','cacheWriteInputTokens','outputTokens','reasoningOutputTokens','totalTokens'];
export const standardRates={input:10,cachedInput:1,cacheWriteInput:12.5,output:50,currency:'USD',perTokens:1_000_000,source:'https://developers.openai.com/api/docs/models/gpt-6-astra',checked:'2026-11-21'};
export function normalizeUsage(value){
 if(!value||!['inputTokens','outputTokens','totalTokens'].every(k=>Number.isSafeInteger(value[k])&&value[k]>=0))return null;
 const result=Object.fromEntries(fields.map(k=>[k,Number.isSafeInteger(value[k])&&value[k]>=0?value[k]:0]));
 if(result.cachedInputTokens+result.cacheWriteInputTokens>result.inputTokens||result.reasoningOutputTokens>result.outputTokens)return null;
 return result;
}
export function estimatedStandardCost(tokens){
 if(!tokens)return null;
 // Reasoning is a subset of output, and cached input a subset of input. Never bill either twice.
 const ordinary=tokens.inputTokens-tokens.cachedInputTokens-tokens.cacheWriteInputTokens;
 return (ordinary*standardRates.input+tokens.cachedInputTokens*standardRates.cachedInput+tokens.cacheWriteInputTokens*standardRates.cacheWriteInput+tokens.outputTokens*standardRates.output)/standardRates.perTokens;
}
export function createUsageLedger(){
 const threads=new Map(),responses=new Map();
 return {
  record(role,message){const p=message.params||{};if(!p.threadId)return;
   if(message.method==='thread/tokenUsage/updated'){
    const usage=normalizeUsage(p.tokenUsage?.total);if(!usage)return;const old=threads.get(p.threadId);
    if(!old||usage.totalTokens>=old.tokens.totalTokens)threads.set(p.threadId,{role,tokens:usage,updates:(old?.updates||0)+1,peakRequestInput:Math.max(old?.peakRequestInput||0,p.tokenUsage?.last?.inputTokens||0)});
   }else if(message.method==='rawResponse/completed'&&p.responseId){const usage=normalizeUsage(p.usage);if(usage)responses.set(p.responseId,{threadId:p.threadId,role,tokens:usage});}
  },
  snapshot(){const roles={};for(const [threadId,item]of threads){const row=roles[item.role]??={threads:0,usageUpdates:0,peakRequestInput:0,...Object.fromEntries(fields.map(k=>[k,0]))};row.threads++;row.usageUpdates+=item.updates;row.peakRequestInput=Math.max(row.peakRequestInput,item.peakRequestInput);for(const key of fields)row[key]+=item.tokens[key];}
   const totals=Object.fromEntries(fields.map(k=>[k,Object.values(roles).reduce((s,r)=>s+r[k],0)]));
   return {available:threads.size>0,source:'thread/tokenUsage/updated cumulative totals; snapshots replaced, not added',threadCount:threads.size,exactResponseEvents:responses.size,roles,totals:threads.size?totals:null,standardApiEstimateUsd:threads.size?estimatedStandardCost(totals):null,contextThresholdExceeded:Object.values(roles).some(r=>r.peakRequestInput>272000),rates:standardRates,reasoningAlreadyIncludedInOutput:true};
  }
 };
}
