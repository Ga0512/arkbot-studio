import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {LocalBucket} from './src/local-bucket.mjs';
import {makeApi} from './src/api.mjs';
import {accountContext,safeAccountReturn} from './src/accounts.mjs';
const hash=async value=>createHash('sha256').update(value).digest('hex'),jwt=(id,email)=>'test.'+Buffer.from(JSON.stringify({sub:id,email})).toString('base64url')+'.signature';
const authFetch=async(_url,options)=>{const token=options.headers.Authorization.slice(7);let claims;try{claims=JSON.parse(Buffer.from(token.split('.')[1],'base64url').toString());}catch{return new Response('',{status:401});}return Response.json({id:claims.sub,email:claims.email,email_confirmed_at:'2026-11-20T00:00:00Z',user_metadata:{full_name:claims.sub}});};
const runtime=path.resolve('runtime');await fs.mkdir(runtime,{recursive:true});const dir=await fs.mkdtemp(path.join(runtime,'accounts-test-')),bucket=new LocalBucket(dir),env={BUCKET:bucket,WORKER_TOKEN:'test-worker',OWNER_TEST_TOKEN:'test-owner',ARKBOT_REQUIRE_ACCOUNT:'1',ARKBOT_BETA_REQUIRE_INVITE:'1',ARKBOT_BETA_USER_DAILY_LIMIT:'2',ARKBOT_AUTH_PROVIDER:'supabase',SUPABASE_URL:'https://abcdefghijklmnopqrst.supabase.co',SUPABASE_PUBLISHABLE_KEY:'sb_publishable_public_test_key_12345',AUTH_FETCH:authFetch},api=makeApi(env);
const headers=(id='account-a',email='a@example.test')=>({Authorization:'Bearer '+jwt(id,email)});
const request=async(route,{cookie=randomUUID(),identity,body,method=body?'POST':'GET',extra={}}={})=>{const response=await api(new Request('https://accounts.test'+route,{method,headers:{Cookie:'rs_session='+cookie,...(identity||{}),...extra,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined}));return{status:response.status,data:await response.json()};};
try{
 const noFreeBeta=await accountContext({request:new Request('https://accounts.test/api/config'),env:{BUCKET:bucket,ARKBOT_REQUIRE_ACCOUNT:'0'},bucket,cookieOwnerHash:await hash(randomUUID()),hash});assert.equal((await noFreeBeta.beta()).enabled,false);assert.equal((await noFreeBeta.beta()).dailyLimit,0);await assert.rejects(()=>noFreeBeta.reservePlatform(1),/No daily ArkBot allowance/);
 for(const bad of ['//evil.test','/\\evil.test','https://evil.test','/signin-with-chatgpt','/callback','/\nprivate'])assert.equal(safeAccountReturn(bad),'/account');assert.equal(safeAccountReturn('/projects?x=1'),'/projects?x=1');
 const originalCookie=randomUUID(),project=(await request('/api/projects',{cookie:originalCookie,body:{title:'Existing browser space'}})).data;
 assert.equal((await request('/api/projects/'+project.id,{identity:headers()})).status,403);
 const linking=await request('/api/account?returnTo=/projects',{cookie:originalCookie,identity:headers()});assert.equal(linking.data.authenticated,true);assert.match(linking.data.signInUrl,/^\/login\?returnTo=/);assert.equal(linking.data.beta.invited,false);
 // A new browser for the same verified account retains its spaces; the old anonymous cookie loses them.
 const recovered=await request('/api/projects',{identity:headers()});assert.ok(recovered.data.projects.some(p=>p.id===project.id));assert.equal((await request('/api/projects/'+project.id,{cookie:originalCookie})).status,403);assert.equal((await request('/api/projects/'+project.id,{identity:headers('other','other@example.test')})).status,403);
 // Old chat snapshots follow current project authorization, even if their record predates account migration.
 const editId=randomUUID();await bucket.put('agent-jobs/'+editId+'.json',JSON.stringify({id:editId,projectId:project.id,ownerHash:await hash(originalCookie),status:'completed',result:{reply:'Earlier edit',actions:[]}}));
 assert.equal((await request('/api/agent/'+editId,{identity:headers()})).status,200);assert.equal((await request('/api/agent/'+editId,{cookie:originalCookie})).status,404);
 const admin={Authorization:'Bearer test-worker','X-Owner-Test':'test-owner'};
 assert.equal((await request('/api/admin/beta',{body:{email:'a@example.test',dailyLimit:2,enabled:true}})).status,401);
 assert.equal((await request('/api/admin/beta',{extra:admin,body:{email:'a@example.test',dailyLimit:2,enabled:true}})).status,200);
 assert.equal((await request('/api/account',{identity:headers()})).data.beta.invited,true);
 const user=await accountContext({request:new Request('https://accounts.test/api/config',{headers:headers()}),env,bucket,cookieOwnerHash:await hash(randomUUID()),hash});
 const reservations=await Promise.allSettled(Array.from({length:8},()=>user.reservePlatform(10)));assert.equal(reservations.filter(r=>r.status==='fulfilled').length,2);assert.equal((await user.beta()).remaining,0);
 const exhausted=(await request('/api/account',{identity:headers()})).data;assert.equal(exhausted.beta.used,2);assert.match(exhausted.beta.reason,/daily/);
 const oldCookie=randomUUID(),pending=(await request('/api/projects',{cookie:oldCookie,body:{title:'Already processing'}})).data,stored=await(await bucket.get('projects/'+pending.id+'.json')).json();stored.status='processing';await bucket.put('projects/'+pending.id+'.json',JSON.stringify(stored));
 assert.equal((await request('/api/account',{cookie:oldCookie,identity:headers('pending','pending@example.test')})).data.migrationPending,true);assert.equal((await request('/api/projects/'+pending.id,{cookie:oldCookie,identity:headers('pending','pending@example.test')})).status,200);
 stored.status='completed';await bucket.put('projects/'+pending.id+'.json',JSON.stringify(stored));await request('/api/account',{cookie:oldCookie,identity:headers('pending','pending@example.test')});assert.equal((await request('/api/projects/'+pending.id,{identity:headers('pending','pending@example.test')})).status,200);
 const local=await makeApi(env)(new Request('http://127.0.0.1:3004/api/account',{headers:headers()}));assert.equal((await local.json()).authenticated,false);
 console.log('PASS: hosted account recovery across browsers, safe auth redirects, legacy ownership migration, active-job preservation, current-project authorization for old edits, protected beta administration and atomic per-account quotas. No auth service, model, email or Blender calls.');
}finally{assert.ok(dir.startsWith(runtime+path.sep));await fs.rm(dir,{recursive:true,force:true});}
