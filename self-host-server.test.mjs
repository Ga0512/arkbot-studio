import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {startHostedServer,validateHostedEnvironment} from './server.mjs';

assert.throws(()=>validateHostedEnvironment({}),/ARKBOT_PUBLIC_URL/);
assert.throws(()=>validateHostedEnvironment({ARKBOT_PUBLIC_URL:'http://arkbot.example.com',ARKBOT_WORKER_TOKEN:'x'.repeat(40),SUPABASE_URL:'https://test.supabase.co',SUPABASE_PUBLISHABLE_KEY:'test',ARKBOT_REQUIRE_ACCOUNT:'1'}),/HTTPS origin/);
validateHostedEnvironment({ARKBOT_PUBLIC_URL:'https://arkbot.example.com',ARKBOT_WORKER_TOKEN:'x'.repeat(40),SUPABASE_URL:'https://test.supabase.co',SUPABASE_PUBLISHABLE_KEY:'test',ARKBOT_REQUIRE_ACCOUNT:'1'});

const dataDir=await fs.mkdtemp(path.join(os.tmpdir(),'arkbot-self-host-'));
const hosted=await startHostedServer({host:'127.0.0.1',port:0,dataDir,validateEnvironment:false,env:{ARKBOT_REQUIRE_ACCOUNT:'0'}});
try{
  const origin=`http://127.0.0.1:${hosted.port}`;
  let response=await fetch(origin+'/healthz');assert.equal(response.status,200);assert.deepEqual(await response.json(),{ok:true,service:'arkbot'});
  response=await fetch(origin+'/');assert.equal(response.status,200);assert.match(response.headers.get('content-security-policy'),/default-src 'self'/);assert.match(await response.text(),/ArkBot|Roomstage/i);
  response=await fetch(origin+'/preview/');assert.equal(response.status,404);
  response=await fetch(origin+'/api/auth/config');assert.equal(response.status,200);assert.equal((await response.json()).configured,false);
  await hosted.bucket.put('self-host-check.json',JSON.stringify({saved:true}));
}finally{await hosted.close();}
const restarted=await startHostedServer({host:'127.0.0.1',port:0,dataDir,validateEnvironment:false,env:{ARKBOT_REQUIRE_ACCOUNT:'0'}});
try{assert.deepEqual(await(await restarted.bucket.get('self-host-check.json')).json(),{saved:true});}finally{await restarted.close();await fs.rm(dataDir,{recursive:true,force:true});}
console.log('self-host server checks passed');
