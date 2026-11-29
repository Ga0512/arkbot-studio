import {probePro} from './pro-client.mjs';
export function proFailure(error){
  const text=String(error?.message||''),code=error?.code;
  if(['ASTRA_MODEL_REQUIRED','ASTRA_UNAVAILABLE'].includes(code))return {available:false,code,message:text};
  if(code==='ENOENT'||/ECONNREFUSED|ENOTFOUND|Local Codex connection failed|Local Codex handshake timed out/i.test(text))return {available:false,code:'PRO_OFFLINE',message:'The ChatGPT Pro connector is offline. Start scripts/start-pro.ps1 in your regular Windows PowerShell, then refresh the connection.'};
  if(/requires an existing ChatGPT Pro login/i.test(text))return {available:false,code:'PRO_ACCOUNT_REQUIRED',message:'The connector must be signed in to Codex with your ChatGPT Pro account.'};
  if(/401|403|handshake rejected/i.test(text))return {available:false,code:'PRO_AUTH_FAILED',message:'Could not authenticate with the Pro connector. Restart scripts/start-pro.ps1 and refresh the connection.'};
  if(/without valid structured JSON/i.test(text))return {available:false,code:'PRO_INVALID_SCENE',message:'The Pro model did not return a valid scene. Images have been preserved; try resuming generation.'};
  return {available:false,code:'PRO_REQUEST_FAILED',message:'The Pro connector did not complete the analysis. Check the connection before resuming generation.'};
}
export async function localProHealth(probe=probePro){try{await probe({timeoutMs:1500,probeTimeoutMs:3000});return {available:true,code:'PRO_READY',message:'ChatGPT Pro connected for local testing.'};}catch(error){return proFailure(error);}}
