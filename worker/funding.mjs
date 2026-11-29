export function platformFunding(env=process.env){
 const key=typeof env.ARKBOT_OPENAI_API_KEY==='string'?env.ARKBOT_OPENAI_API_KEY.trim():'';
 const raw=Number(env.ARKBOT_PLATFORM_DAILY_LIMIT??0),dailyLimit=Number.isInteger(raw)&&raw>0&&raw<=1000?raw:0;
 return {key,enabled:Boolean(key&&dailyLimit),dailyLimit};
}
export function jobCredentials(job,{privateKey,unseal,env=process.env}){
 if(job.provider==='codex-pro')return {provider:'codex-pro',key:null,fundingMode:'pro'};
 if(job.provider==='platform'){
  const funding=platformFunding(env);if(!funding.enabled)throw Object.assign(Error('ArkBot-funded generation is not configured on this processor.'),{code:'PLATFORM_UNAVAILABLE',publicMessage:true});
  return {provider:'openai',key:funding.key,fundingMode:'platform'};
 }
 return {provider:job.provider,key:unseal(job.keyBox,privateKey),fundingMode:'byok'};
}
