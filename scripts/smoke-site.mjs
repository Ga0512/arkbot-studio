import path from 'node:path';import {fileURLToPath} from 'node:url';
// Read-only post-deployment checks. Never starts a generation or logs credentials.
export async function smokeSite(origin,{fetchImpl=fetch}={}){
 const base=new URL(origin);if(base.protocol!=='https:'&&!(base.protocol==='http:'&&['localhost','127.0.0.1'].includes(base.hostname)))throw Error('Use HTTPS or a loopback test site.');
 const results=[];const check=async(route,test)=>{const r=await fetchImpl(new URL(route,base),{redirect:'manual',signal:AbortSignal.timeout(20000)});const body=await r.text();const ok=r.status===200&&test(body,r);results.push({route,status:r.status,ok});if(!ok)throw Error('Release smoke check failed: '+route+' (HTTP '+r.status+').');return body;};
 await check('/',s=>s.includes('ArkBot')&&s.includes('lang="en-US"'));
 await check('/healthz',s=>JSON.parse(s).ok===true);
 const gallery=JSON.parse(await check('/api/gallery',s=>Array.isArray(JSON.parse(s).demos)));
 await check('/scene-inspection.html',s=>s.includes('script'));
 await check('/api/auth/config',s=>JSON.parse(s).provider==='supabase'&&JSON.parse(s).configured===true);
 const config=JSON.parse(await check('/api/config',s=>typeof JSON.parse(s).workerOnline==='boolean'));
 const privateRoute=await fetchImpl(new URL('/preview/private/index.html',base),{redirect:'manual',signal:AbortSignal.timeout(20000)});if(privateRoute.status!==404)throw Error('Private preview route must return 404.');results.push({route:'/preview/private/index.html',status:privateRoute.status,ok:true});
 return {ok:true,origin:base.origin,checks:results,publicExamples:gallery.demos.length,processorOnline:config.workerOnline,generationReady:config.workerOnline&&(config.workerEngines||[]).includes('blender-mcp-api'),note:'HTTP/auth configuration verified. Test signup, WebGL, billing and one budgeted generation separately.'};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{const arg=process.argv.find(a=>a.startsWith('--site='));if(!arg)throw Error('Provide --site=https://your-site.');console.log(JSON.stringify(await smokeSite(arg.slice(7)),null,2));}catch(error){console.error(error.message);process.exitCode=1;}
}
