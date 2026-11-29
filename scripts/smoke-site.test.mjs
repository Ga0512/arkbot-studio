import assert from 'node:assert/strict';
import {smokeSite} from './smoke-site.mjs';

const calls=[];
const fetchImpl=async input=>{
  const path=new URL(input).pathname;calls.push(path);
  if(path==='/')return new Response('<html lang="en-US">ArkBot</html>');
  if(path==='/healthz')return new Response(JSON.stringify({ok:true}));
  if(path==='/api/gallery')return new Response(JSON.stringify({demos:[]}));
  if(path==='/scene-inspection.html')return new Response('<script>viewer</script>');
  if(path==='/api/auth/config')return new Response(JSON.stringify({provider:'supabase',configured:true}));
  if(path==='/api/config')return new Response(JSON.stringify({workerOnline:false,workerEngines:[]}));
  if(path==='/preview/private/index.html')return new Response('',{status:404});
  return new Response('',{status:404});
};
const result=await smokeSite('https://arkbot.example.com',{fetchImpl});
assert.equal(result.ok,true);assert.equal(result.publicExamples,0);assert.equal(result.generationReady,false);
assert.ok(calls.includes('/healthz'));assert.ok(calls.includes('/api/gallery'));assert.ok(calls.includes('/preview/private/index.html'));
await assert.rejects(()=>smokeSite('http://arkbot.example.com',{fetchImpl}),/HTTPS/);
console.log('generic deployment smoke checks passed');
