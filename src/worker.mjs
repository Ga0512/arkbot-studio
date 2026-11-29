import {makeApi} from './api.mjs';
import {supabaseConfig} from './supabase-auth.mjs';

export function createWorker(assets){return {async fetch(request,env){
  const url=new URL(request.url);let response;
  if(url.pathname.startsWith('/api/'))response=await makeApi(env)(request);
  else{
    let file=assets[url.pathname];
    if(!file&&!url.pathname.split('/').pop().includes('.'))file=assets['/index.html'];
    if(!file)return new Response('Not found',{status:404});
    const body=file.body;
    response=new Response(request.method==='HEAD'?null:body,{headers:{'Content-Type':file.type,'Cache-Control':url.pathname.includes('/vendor/')?'public,max-age=86400':'no-cache'}});
  }
  const headers=new Headers(response.headers);
  headers.set('X-Content-Type-Options','nosniff');headers.set('Referrer-Policy','strict-origin-when-cross-origin');
  headers.set('Permissions-Policy','camera=(), microphone=(), geolocation=()');
  const auth=supabaseConfig(env,request.url),authOrigin=auth.provider==='supabase'&&auth.configured?' '+auth.url:'';
  // A shared tour is explicitly designed to be embedded on customers' domains.
  // Three's ImageBitmapLoader fetches blob URLs for images embedded in GLBs.
  // img-src alone does not permit those fetches; connect-src must allow blob too.
  const wasm = url.pathname==='/scene-inspection.html' ? " 'wasm-unsafe-eval'" : "";
  headers.set('Content-Security-Policy',"default-src 'self'; script-src 'self' 'unsafe-inline'"+wasm+"; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' blob: data:; connect-src 'self' blob:"+authOrigin+"; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors "+(url.pathname.startsWith('/embed/')?'*':"'self'"));
  return new Response(response.body,{status:response.status,headers});
}};}
