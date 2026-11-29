import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomBytes} from 'node:crypto';
import {createWorker} from './src/worker.mjs';
import {LocalBucket} from './src/local-bucket.mjs';
import {localResponseHeaders,projectSessionCookie} from './src/proxy-headers.mjs';
import {localProHealth} from './worker/pro-health.mjs';
import {createProViewRoutes} from './worker/pro-view-routes.mjs';
import {createSceneAgentRoutes} from './worker/scene-agent-routes.mjs';
const root=path.dirname(fileURLToPath(import.meta.url));
const mime={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.json':'application/json','.svg':'image/svg+xml'};
export async function startDev({port=3004,localOnly=false}={}){
  await fs.mkdir(path.join(root,'runtime'),{recursive:true});let config;try{config=JSON.parse(await fs.readFile(path.join(root,'runtime/config.json'),'utf8'));}catch{config={siteUrl:`http://127.0.0.1:${port}`,workerToken:randomBytes(32).toString('hex'),ownerTestToken:randomBytes(32).toString('hex')};await fs.writeFile(path.join(root,'runtime/config.json'),JSON.stringify(config),{mode:0o600});}
  const proxy=!localOnly&&!config.siteUrl.startsWith('http://127.0.0.1:');
  const localAuthTest=!proxy&&process.env.ARKBOT_LOCAL_AUTH_TEST==='1';
  const authEnv=Object.fromEntries(['ARKBOT_AUTH_PROVIDER','SUPABASE_URL','SUPABASE_PUBLISHABLE_KEY','SUPABASE_ANON_KEY','ARKBOT_LOCAL_AUTH_TEST','ARKBOT_REQUIRE_ACCOUNT','ARKBOT_BETA_REQUIRE_INVITE','ARKBOT_BETA_USER_DAILY_LIMIT'].filter(key=>process.env[key]!==undefined).map(key=>[key,process.env[key]]));
  const bucket=new LocalBucket(path.join(root,'runtime/bucket'));
  const worker=createWorker({});
  const proViews=createProViewRoutes({root});
  const sceneAgent=createSceneAgentRoutes({root,authorizeProject:async(id,request)=>{
    const route=id.startsWith('demo:')?'/api/gallery':'/api/projects/'+id;
    const result=await fetch(`http://127.0.0.1:${port}`+route,{headers:{Cookie:request.headers.get('Cookie')||''}});if(!result.ok)return false;
    const data=await result.json();return id.startsWith('demo:')?data.demos?.some(d=>d.id===id.slice(5)):data.owner===true&&data.status==='completed';
  }});
  const server=http.createServer(async(req,res)=>{try{const allowedHosts=new Set([`127.0.0.1:${port}`,`localhost:${port}`]);if(!allowedHosts.has(req.headers.host)||req.headers.origin&&!allowedHosts.has(new URL(req.headers.origin).host)){res.writeHead(403);res.end('Local connection only');return;}const url=new URL(req.url,`http://${req.headers.host}`),headers=new Headers();for(const [k,v]of Object.entries(req.headers))if(v)headers.set(k,Array.isArray(v)?v.join(','):v);
    let body;if(!['GET','HEAD'].includes(req.method)){const chunks=[];let length=0;for await(const chunk of req){length+=chunk.length;if(length>85*1024*1024){res.writeHead(413);res.end();return;}chunks.push(chunk);}body=Buffer.concat(chunks);}
    let response;
    if(url.pathname.startsWith('/api/pro/agent')){
      response=await sceneAgent(new Request(url,{method:req.method,headers,body}));
    }else if(url.pathname.startsWith('/api/pro/views')){
      response=await proViews(new Request(url,{method:req.method,headers,body}));
    }else if(url.pathname.startsWith('/api/')){
      // Only a loopback server can add this private capability; the public browser never receives it.
      headers.delete('x-owner-test');headers.delete('host');headers.set('X-Owner-Test',config.ownerTestToken);
      const incomingCookie=headers.get('Cookie')||'',cookie=projectSessionCookie(incomingCookie),authCookie=localAuthTest?incomingCookie.match(/(?:^|;\s*)(arkbot_sb_access=[A-Za-z0-9_.-]{20,3800})(?=;|$)/)?.[1]:null;headers.delete('Cookie');if(cookie||authCookie)headers.set('Cookie',[cookie,authCookie].filter(Boolean).join('; '));
      for(const name of [...headers.keys()])if(name.startsWith('oai-authenticated-'))headers.delete(name);
      let proBlocked=false;
      if(req.method==='POST'&&/^\/api\/projects\/[^/]+\/generate$/.test(url.pathname)){
        let provider;try{provider=JSON.parse(body.toString()).provider;}catch{}
        if(provider==='codex-pro'){const pro=await localProHealth();if(!pro.available){response=new Response(JSON.stringify({error:pro.message,code:pro.code}),{status:503,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});proBlocked=true;}}
      }
      if(!proBlocked){
      if(proxy){const target=new URL(url.pathname+url.search,config.siteUrl);if(headers.has('Origin'))headers.set('Origin',target.origin);response=await fetch(target,{method:req.method,headers,body,redirect:'manual'});}
      else response=await worker.fetch(new Request(url,{method:req.method,headers,body}),{BUCKET:bucket,WORKER_TOKEN:config.workerToken,OWNER_TEST_TOKEN:config.ownerTestToken,...authEnv});
      if(url.pathname==='/api/config'&&response.ok){const data=await response.json();if(data.localTest)data.pro=await localProHealth();const outputHeaders=new Headers(response.headers);outputHeaders.delete('Content-Encoding');outputHeaders.delete('Content-Length');response=new Response(JSON.stringify(data),{status:response.status,headers:outputHeaders});}
      }
    }else{let file=path.resolve(root,'public','.'+decodeURIComponent(url.pathname));if(!file.startsWith(path.join(root,'public')+path.sep))file=path.join(root,'public/index.html');let data;try{data=await fs.readFile(file);}catch{if(path.extname(url.pathname)){res.writeHead(404);res.end();return;}file=path.join(root,'public/index.html');data=await fs.readFile(file);}response=new Response(data,{headers:{'Content-Type':mime[path.extname(file)]||'application/octet-stream','Cache-Control':'no-store'}});}
    const outputHeaders=localResponseHeaders(response.headers);
    if(localAuthTest){const cookies=response.headers.getSetCookie().filter(value=>/^(rs_session|arkbot_sb_access)=/i.test(value)).map(value=>value.replace(/;\s*Secure(?=;|$)/gi,'').replace(/;\s*Domain=[^;]*/gi,''));if(cookies.length)outputHeaders['set-cookie']=cookies;}
    res.writeHead(response.status,outputHeaders);res.end(Buffer.from(await response.arrayBuffer()));
  }catch{res.writeHead(500,{'Content-Type':'application/json'});res.end(JSON.stringify({error:'The local connector could not handle this request.'}));}});
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',resolve);});console.log(`Roomstage local: http://127.0.0.1:${port}`);return {server,bucket,config};
}
if(typeof process!=='undefined'&&process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const index=process.argv.indexOf('--port'),port=index<0?3004:Number(process.argv[index+1]);
 if(!Number.isInteger(port)||port<1024||port>65535)throw Error('Use a local website port between 1024 and 65535.');
 startDev({port,localOnly:process.argv.includes('--local')});
}
