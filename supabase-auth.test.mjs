import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {supabaseConfig,supabaseIdentity} from './src/supabase-auth.mjs';
import {accountRequired} from './src/accounts.mjs';
import {makeApi} from './src/api.mjs';
import {createWorker} from './src/worker.mjs';
import {LocalBucket} from './src/local-bucket.mjs';
const jwt=claims=>Buffer.from('{}').toString('base64url')+'.'+Buffer.from(JSON.stringify(claims)).toString('base64url')+'.verified-by-provider';
const tokenA=jwt({sub:'user-a',email:'a@example.test'}),tokenB=jwt({sub:'user-b',email:'b@example.test'}),forged=jwt({sub:'forged-admin',role:'service_role'}),unconfirmed=jwt({sub:'pending'});
let calls=0,outage=false,holdNextVerification=null;
const authFetch=async(url,options)=>{
 calls++;assert.equal(url,'https://abcdefghijklmnopqrst.supabase.co/auth/v1/user');assert.equal(options.redirect,'error');assert.ok(options.signal);assert.equal(options.headers.apikey,'sb_publishable_public_test_key_12345');
 if(holdNextVerification){const gate=holdNextVerification;holdNextVerification=null;gate.started();await gate.wait;}
 if(outage)return new Response('upstream secret detail',{status:503});
 const token=options.headers.Authorization?.slice(7),id=token===tokenA?'user-a':token===tokenB?'user-b':token===unconfirmed?'pending':null;
 if(!id)return Response.json({error:'invalid JWT'},{status:401});
 return Response.json({id,email:id==='user-b'?'b@example.test':'a@example.test',email_confirmed_at:id==='pending'?null:'2026-11-24T00:00:00Z',user_metadata:{full_name:id==='user-b'?'User B':'User A'}});
};
const base={ARKBOT_AUTH_PROVIDER:'supabase',SUPABASE_URL:'https://abcdefghijklmnopqrst.supabase.co',SUPABASE_PUBLISHABLE_KEY:'sb_publishable_public_test_key_12345',ARKBOT_REQUIRE_ACCOUNT:'1',WORKER_TOKEN:'private-processor-token',AUTH_FETCH:authFetch};
const hash=v=>createHash('sha256').update(v).digest('hex'),runtime=path.resolve('runtime');await fs.mkdir(runtime,{recursive:true});const dir=await fs.mkdtemp(path.join(runtime,'supabase-test-'));
try{
 const bucket=new LocalBucket(dir),env={...base,BUCKET:bucket},api=makeApi(env),browserA=randomUUID();
 assert.equal(supabaseConfig({},'https://arkbot.test').provider,'supabase','public deployments always select managed visitor accounts');assert.equal(supabaseConfig({},'https://arkbot.test').configured,false);assert.equal(supabaseConfig({},'http://127.0.0.1:3004').provider,'sites');assert.equal(supabaseConfig({},'http://127.0.0.1:3004').localOnly,true);assert.equal(accountRequired({},'https://arkbot.test'),true);assert.equal(accountRequired({},'http://127.0.0.1:3004'),false);
 const req=(route,{token,cookie='rs_session='+browserA,method='GET',body,headers={},origin='https://arkbot.test'}={})=>api(new Request('https://arkbot.test'+route,{method,headers:{Cookie:cookie,...(token?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json'}:{}),...(method==='POST'&&origin?{Origin:origin}:{}),...headers},body:body?JSON.stringify(body):undefined}));
 assert.equal(supabaseConfig(base).configured,true);assert.equal(supabaseConfig(base,'http://arkbot.test').configured,false);
 for(const bad of ['https://evil.test','https://abcdefghijklmnopqrst.supabase.co.evil.test','https://user:password@abcdefghijklmnopqrst.supabase.co','https://abcdefghijklmnopqrst.supabase.co/auth','https://abcdefghijklmnopqrst.supabase.co?leak=1','https://abcdefghijklmnopqrst.supabase.co#fragment','https://abcdefghijklmnopqrst.supabase.co:8443'])assert.equal(supabaseConfig({...base,SUPABASE_URL:bad}).configured,false);
 for(const bad of ['sb_secret_secret_key_12345',jwt({role:'service_role'}),'random-secret'])assert.equal(supabaseConfig({...base,SUPABASE_PUBLISHABLE_KEY:bad}).configured,false);
 assert.equal(supabaseConfig({...base,SUPABASE_PUBLISHABLE_KEY:jwt({role:'anon'})}).configured,true);
 assert.equal(supabaseConfig(base,'http://127.0.0.1:3006').configured,false);assert.equal(supabaseConfig({...base,ARKBOT_LOCAL_AUTH_TEST:'1'},'http://127.0.0.1:3006').configured,true);
 const configuration=await(await req('/api/auth/config')).json();assert.equal(configuration.provider,'supabase');assert.equal(configuration.publishableKey,base.SUPABASE_PUBLISHABLE_KEY);assert.equal(calls,0);assert.ok(!JSON.stringify(configuration).includes(base.WORKER_TOKEN));
 // Neither a browser JWT claim nor native identity headers can assert a Supabase user.
 assert.equal((await(await req('/api/account',{token:forged,headers:{'oai-authenticated-user-id':'trusted-sites-id','oai-authenticated-user-email':'a@example.test'}})).json()).authenticated,false);
 assert.equal((await(await req('/api/account',{token:unconfirmed})).json()).authenticated,false);
 const beforeCsrf=calls;for(const opts of [{origin:'https://evil.test'},{origin:null},{headers:{'Sec-Fetch-Site':'cross-site'}}])assert.equal((await req('/api/auth/session',{token:tokenA,method:'POST',...opts})).status,403);assert.equal(calls,beforeCsrf);
 assert.equal((await req('/api/auth/session',{token:forged,method:'POST'})).status,401);
 const synced=await req('/api/auth/session',{token:tokenA,method:'POST'}),syncData=await synced.json();assert.equal(synced.status,200);assert.equal(syncData.user.email,'a@example.test');assert.ok(!JSON.stringify(syncData).includes(tokenA));
 const accessCookie=synced.headers.getSetCookie().find(c=>c.startsWith('arkbot_sb_access='));assert.match(accessCookie,/HttpOnly/);assert.match(accessCookie,/SameSite=Lax/);assert.match(accessCookie,/Secure/);assert.match(accessCookie,/Max-Age=900/);const cookieA='rs_session='+browserA+'; '+accessCookie.split(';')[0];
 const draftResponse=await req('/api/projects',{token:tokenA,method:'POST',body:{title:'Private A'}}),draft=await draftResponse.json();assert.equal(draftResponse.status,201);
 const project=await(await bucket.get('projects/'+draft.id+'.json')).json();assert.equal(project.ownerHash,hash('supabase-user:user-a'));assert.ok(!JSON.stringify(project).includes(tokenA));
 project.status='completed';project.scene={bounds:{min:[0,0,0],max:[3,3,3]},camera:{position:[1,1,1],target:[0,1,0]}};await bucket.put('projects/'+project.id+'.json',JSON.stringify(project));await bucket.put('results/'+project.id+'/model.glb','private geometry');
 assert.equal((await req('/api/projects/'+project.id+'/assets/model.glb',{cookie:cookieA})).status,200,'GLTFLoader works using the verified HttpOnly cookie alone');
 assert.equal((await req('/api/projects/'+project.id)).status,403,'anonymous rs_session does not retain Supabase ownership');
 assert.equal((await req('/api/projects/'+project.id,{token:tokenB})).status,403,'another confirmed account cannot use the old browser cookie to access A');
 assert.equal((await req('/api/projects/'+project.id,{token:forged,cookie:cookieA})).status,403,'invalid explicit Bearer must not fall back to a valid cookie');
 const recovered=await(await req('/api/projects',{token:tokenA,cookie:'rs_session='+randomUUID()})).json();assert.ok(recovered.projects.some(p=>p.id===project.id));
 const profile=await(await bucket.get('accounts/'+hash('supabase-user:user-a')+'.json')).json();assert.ok(!JSON.stringify(profile).includes(tokenA));
 // Existing anonymous projects migrate after verified sign-in, not based on an email claim.
 const legacyBrowser=randomUUID(),legacy=await(await req('/api/projects',{cookie:'rs_session='+legacyBrowser,method:'POST',body:{title:'Earlier draft'}})).json();await req('/api/account',{token:tokenA,cookie:'rs_session='+legacyBrowser});assert.equal((await req('/api/projects/'+legacy.id,{token:tokenA,cookie:'rs_session='+randomUUID()})).status,200);assert.equal((await req('/api/projects/'+legacy.id,{cookie:'rs_session='+legacyBrowser})).status,403);
 const signedOut=await req('/api/auth/logout',{method:'POST',cookie:cookieA});assert.equal(signedOut.status,200);assert.match(signedOut.headers.getSetCookie().find(c=>c.startsWith('arkbot_sb_access=')),/Max-Age=0/);assert.equal((await req('/api/auth/logout',{method:'POST',origin:null})).status,403);
 // An ordinary verified request completing after logout cannot renew the file cookie.
 let releaseVerification,notifyStarted;const verificationWait=new Promise(resolve=>releaseVerification=resolve),verificationStarted=new Promise(resolve=>notifyStarted=resolve);holdNextVerification={wait:verificationWait,started:notifyStarted};
 const delayedProjects=req('/api/projects',{token:tokenA,cookie:cookieA});await verificationStarted;const raceLogout=await req('/api/auth/logout',{method:'POST',cookie:cookieA});assert.match(raceLogout.headers.get('Set-Cookie'),/arkbot_sb_access=;.*Max-Age=0/);releaseVerification();const delayedResponse=await delayedProjects;assert.equal(delayedResponse.status,200);assert.ok(!delayedResponse.headers.getSetCookie().some(c=>c.startsWith('arkbot_sb_access=')),'a delayed regular API response cannot resurrect the access cookie after logout');
 const storageDownLogout=await makeApi(base)(new Request('https://arkbot.test/api/auth/logout',{method:'POST',headers:{Origin:'https://arkbot.test'}}));assert.equal(storageDownLogout.status,200);assert.match(storageDownLogout.headers.get('Set-Cookie'),/Max-Age=0/,'sign-out remains possible while app storage is unavailable');
 const account=await(await req('/api/account',{token:tokenA})).json();assert.equal(account.authProvider,'supabase');assert.equal(account.authConfigured,true);assert.match(account.signInUrl,/^\/login\?returnTo=/);assert.equal(account.signOutUrl,null);
 await bucket.put('demos/public-demo/metadata.json',JSON.stringify({id:'public-demo',ready:true}));await bucket.put('demos/public-demo/model.glb','public demo');project.shareId=randomUUID();project.published=true;await bucket.put('projects/'+project.id+'.json',JSON.stringify(project));await bucket.put('shares/'+project.shareId+'.json',JSON.stringify({projectId:project.id}));
 outage=true;assert.equal((await req('/api/auth/session',{token:tokenA,method:'POST'})).status,503);const unavailable=await(await req('/api/account',{cookie:cookieA})).json();assert.equal(unavailable.authenticated,false);assert.equal(unavailable.authUnavailable,true);assert.ok(!JSON.stringify(unavailable).includes('upstream secret'));
 assert.equal((await req('/api/gallery',{cookie:cookieA})).status,200);assert.equal((await req('/api/demos/public-demo/model.glb',{cookie:cookieA})).status,200);assert.equal((await req('/api/shares/'+project.shareId,{cookie:cookieA})).status,200);assert.equal((await req('/api/projects/'+project.id+'/assets/model.glb?share='+project.shareId,{cookie:cookieA})).status,200,'public tour remains available despite an optional stale identity');
 const beforeService=calls;const heartbeat=await req('/api/worker/heartbeat',{method:'POST',headers:{Authorization:'Bearer '+base.WORKER_TOKEN},body:{publicKey:'test-key',engines:['blender-mcp-api']}});assert.equal(heartbeat.status,200);assert.equal(calls,beforeService,'authenticated processor calls do not send worker tokens to Supabase');outage=false;
 const expired=await req('/api/account',{cookie:'rs_session='+browserA+'; arkbot_sb_access='+forged});assert.equal((await expired.json()).authenticated,false);assert.ok(!expired.headers.getSetCookie().some(c=>c.startsWith('arkbot_sb_access=')),'ordinary reads do not mutate the managed session cookie');const rejectedSync=await req('/api/auth/session',{method:'POST',token:forged,cookie:cookieA});assert.equal(rejectedSync.status,401);assert.match(rejectedSync.headers.getSetCookie().find(c=>c.startsWith('arkbot_sb_access=')),/Max-Age=0/);
 const localCalls=calls,local=await api(new Request('http://127.0.0.1:3006/api/account',{headers:{Authorization:'Bearer '+tokenA,Cookie:cookieA}}));assert.equal((await local.json()).authenticated,false);assert.equal(calls,localCalls,'default local Pro never calls Supabase');
 const disabled=await makeApi({...env,SUPABASE_PUBLISHABLE_KEY:'sb_secret_never_public'})(new Request('https://arkbot.test/api/account',{headers:{'oai-authenticated-user-id':'sites-id','oai-authenticated-user-email':'a@example.test'}}));assert.equal((await disabled.json()).authenticated,false);
 const worker=createWorker({'/index.html':{body:'test',type:'text/html'}}),html=await worker.fetch(new Request('https://arkbot.test/'),env);assert.match(html.headers.get('Content-Security-Policy'),/connect-src 'self' blob: https:\/\/abcdefghijklmnopqrst\.supabase\.co;/);assert.ok(!html.headers.get('Content-Security-Policy').includes('*.supabase'));
 console.log('PASS: managed Supabase identity verification, confirmed accounts, strict origins, HttpOnly private-file bridge, logout, cross-account isolation, native/local Pro compatibility, public reads during auth outages and bounded CSP. No live auth/provider calls.');
}finally{assert.ok(dir.startsWith(runtime+path.sep));await fs.rm(dir,{recursive:true,force:true});}
