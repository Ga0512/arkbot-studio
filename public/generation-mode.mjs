export const LOCAL_PRO_URL='http://127.0.0.1:3004/new';
export const GENERATION_PREFERENCE_KEY='arkbot-generation-entry-v1';
export function generationEntry(url,preference){
  const parsed=new URL(url);
  if(isLocalProSite(url)&&!['api','platform','choose'].includes(parsed.searchParams.get('mode')))return {page:'local',redirect:null,remember:null};
  const mode=parsed.searchParams.get('mode');
  if(parsed.pathname==='/pro'||mode==='pro')return {page:'pro',redirect:LOCAL_PRO_URL,remember:'pro'};
  if(mode==='api')return {page:'api',redirect:null,remember:'api'};
  if(mode==='platform')return {page:'platform',redirect:null,remember:'platform'};
  if(mode==='choose')return {page:'chooser',redirect:null,remember:null};
  return {page:['api','platform'].includes(preference)?preference:'chooser',redirect:null,remember:null};
}
export function isLocalProSite(url){const parsed=new URL(url);return parsed.protocol==='http:'&&['127.0.0.1','localhost'].includes(parsed.hostname)&&['3003','3004'].includes(parsed.port);}
export function generationProviders(config,{localPro=false,fundingMode='byok'}={}){
  if(localPro)return [{id:'codex-pro',label:'My ChatGPT Pro · test on this computer'}];
  if(fundingMode==='platform')return [{id:'platform',label:'ArkBot · no API key required',models:[{id:'gpt-6-astra',label:'GPT-6 Astra'}]}];
  return (config.providers||[]).filter(p=>p.id==='openai').map(p=>({...p,models:(p.models||[{id:'gpt-6-astra',label:'GPT-6 Astra'}]).filter(m=>m.id==='gpt-6-astra')}));
}
export function generationAccess(config,{localPro=false,provider}={}){
  const engine=localPro?'blender-mcp':provider==='anthropic'?'spec':'blender-mcp-api',processor=config.workerOnline===true&&(!Array.isArray(config.workerEngines)||config.workerEngines.includes(engine));
  if(localPro){const available=config.localTest===true&&config.pro?.available===true;return {provider:'codex-pro',needsKey:false,ready:available&&processor};}
  return {provider,needsKey:provider!=='platform',ready:processor&&(provider!=='platform'||config.platform?.available===true)};
}
