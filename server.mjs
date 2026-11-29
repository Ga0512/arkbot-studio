import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createWorker} from './src/worker.mjs';
import {LocalBucket} from './src/local-bucket.mjs';

const root=path.dirname(fileURLToPath(import.meta.url));
const mime={'.avif':'image/avif','.bin':'application/octet-stream','.css':'text/css; charset=utf-8','.glb':'model/gltf-binary','.gltf':'model/gltf+json','.html':'text/html; charset=utf-8','.ico':'image/x-icon','.jpeg':'image/jpeg','.jpg':'image/jpeg','.js':'text/javascript; charset=utf-8','.json':'application/json; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.png':'image/png','.svg':'image/svg+xml','.wasm':'application/wasm','.webp':'image/webp','.woff':'font/woff','.woff2':'font/woff2'};
const maxBodyBytes=85*1024*1024;

export function validateHostedEnvironment(env=process.env){
  const missing=[];
  for(const key of ['ARKBOT_PUBLIC_URL','ARKBOT_WORKER_TOKEN','SUPABASE_URL','SUPABASE_PUBLISHABLE_KEY'])if(!String(env[key]||'').trim())missing.push(key);
  try{const url=new URL(env.ARKBOT_PUBLIC_URL);if(url.protocol!=='https:'||url.pathname!=='/'||url.search||url.hash)missing.push('ARKBOT_PUBLIC_URL (must be an HTTPS origin)');}catch{if(env.ARKBOT_PUBLIC_URL)missing.push('ARKBOT_PUBLIC_URL (must be an HTTPS origin)');}
  if(String(env.ARKBOT_WORKER_TOKEN||'').length<32)missing.push('ARKBOT_WORKER_TOKEN (at least 32 characters)');
  if(env.ARKBOT_REQUIRE_ACCOUNT!=='1')missing.push('ARKBOT_REQUIRE_ACCOUNT=1');
  if(missing.length)throw Error('ArkBot hosted setup is incomplete: '+[...new Set(missing)].join(', '));
}

async function loadAssets(publicDir){
  const assets=Object.create(null);
  const walk=async(dir,relative='')=>{
    for(const entry of await fs.readdir(dir,{withFileTypes:true})){
      const rel=relative?relative+'/'+entry.name:entry.name;
      if(rel==='preview'||rel.startsWith('preview/'))continue;
      const absolute=path.join(dir,entry.name);
      if(entry.isDirectory())await walk(absolute,rel);
      else if(entry.isFile())assets['/'+rel]={body:new Uint8Array(await fs.readFile(absolute)),type:mime[path.extname(entry.name).toLowerCase()]||'application/octet-stream'};
    }
  };
  await walk(path.resolve(publicDir));
  if(!assets['/index.html'])throw Error('The public application is missing public/index.html.');
  return assets;
}

export async function startHostedServer({port=Number(process.env.PORT||3000),host=process.env.HOST||'0.0.0.0',publicDir=path.join(root,'public'),dataDir=process.env.ARKBOT_DATA_DIR||path.join(root,'runtime','hosted'),env=process.env,validateEnvironment=true}={}){
  if(validateEnvironment)validateHostedEnvironment(env);
  const assets=await loadAssets(publicDir),bucket=new LocalBucket(path.resolve(dataDir)),app=createWorker(assets),workerEnv={...env,BUCKET:bucket};
  await fs.mkdir(dataDir,{recursive:true});
  const server=http.createServer(async(req,res)=>{
    try{
      if(req.method==='GET'&&req.url?.split('?')[0]==='/healthz'){
        res.writeHead(200,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify({ok:true,service:'arkbot'}));return;
      }
      if(!['GET','HEAD','POST','PUT','PATCH','DELETE','OPTIONS'].includes(req.method)){res.writeHead(405,{'Allow':'GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS'});res.end();return;}
      const hostHeader=req.headers.host;if(typeof hostHeader!=='string'||hostHeader.length>255){res.writeHead(400);res.end();return;}
      let url;try{url=new URL(req.url||'/',`http://${hostHeader}`);}catch{res.writeHead(400);res.end();return;}
      if(url.pathname==='/preview'||url.pathname.startsWith('/preview/')){res.writeHead(404,{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end();return;}
      let body;
      if(!['GET','HEAD'].includes(req.method)){
        const chunks=[];let length=0;
        for await(const chunk of req){length+=chunk.length;if(length>maxBodyBytes){res.writeHead(413);res.end();return;}chunks.push(chunk);}
        body=Buffer.concat(chunks);
      }
      const headers=new Headers();for(const [key,value]of Object.entries(req.headers))if(value!==undefined)headers.set(key,Array.isArray(value)?value.join(','):value);
      const request=new Request(url,{method:req.method,headers,...(body?{body}:{}),...(req.method==='GET'||req.method==='HEAD'?{}:{duplex:'half'})});
      const response=await app.fetch(request,workerEnv),outputHeaders={};for(const [key,value]of response.headers)outputHeaders[key]=value;
      res.writeHead(response.status,outputHeaders);res.end(Buffer.from(await response.arrayBuffer()));
    }catch(error){
      const status=Number.isInteger(error?.status)?error.status:500;
      res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
      res.end(JSON.stringify({error:status>=500?'The server could not handle this request.':String(error.message||'Request failed.')}));
    }
  });
  server.requestTimeout=120000;server.headersTimeout=15000;server.keepAliveTimeout=5000;
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,host,resolve);});
  return{server,bucket,port:server.address().port,close:()=>new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()))};
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const hosted=await startHostedServer();
  console.log(`ArkBot listening on ${hosted.server.address().address}:${hosted.port}`);
  const stop=async()=>{await hosted.close();process.exit(0);};
  process.once('SIGINT',stop);process.once('SIGTERM',stop);
}
