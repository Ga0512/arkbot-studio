import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createAuthBridge,safeAuthReturn,authStorageKey,authFailureMessage,authPageMarkup,mountAuthPage} from './public/auth.js';

for(const value of ['https://outside.test','//outside.test','/\\outside.test','/auth/callback?code=secret','/login','/reset-password','/callback'])assert.equal(safeAuthReturn(value),'/projects');
assert.equal(safeAuthReturn('/new?mode=platform'),'/new?mode=platform');
assert.notEqual(authStorageKey('https://first.supabase.co'),authStorageKey('https://second.supabase.co'));
assert.doesNotMatch(authFailureMessage({message:'token=SHOULD_NOT_APPEAR'}),/SHOULD_NOT_APPEAR/);
assert.match(authFailureMessage({code:'email_not_confirmed'}),/Confirm your email/);
assert.match(authPageMarkup({mode:'login'}),/Continue with Google/);assert.match(authPageMarkup({mode:'login'}),/fieldset disabled/);
assert.match(authPageMarkup({mode:'signup',available:true}),/autocomplete="new-password"/);assert.match(authPageMarkup({mode:'login',available:true}),/autocomplete="current-password"/);
assert.ok(!authPageMarkup({mode:'login',returnTo:'https://outside.test'}).includes('outside.test'));

const origin='https://arkbot.test',configuration={provider:'supabase',configured:true,url:'https://project.supabase.co',publishableKey:'sb_publishable_test'};
const response=(data={},status=200)=>({ok:status>=200&&status<300,status,json:async()=>data});
let calls=[],sdkLoads=0,createOptions,authCallback,currentToken='TEST_ACCESS',time=1000;
const fakeClient={auth:{onAuthStateChange:callback=>{authCallback=callback;return{data:{subscription:{unsubscribe(){}}}};},getSession:async()=>({data:{session:currentToken?{access_token:currentToken}:null}}),signOut:async options=>{calls.push({kind:'provider-signout',options});currentToken=null;return{};}}};
const makeBridge=(config=configuration,{stored=true,failSync=false}={})=>createAuthBridge({locationRef:()=>({origin}),now:()=>time,storage:()=>({getItem:()=>stored?'managed-session':null}),loadSdk:async()=>{sdkLoads++;return{createClient:(url,key,options)=>{createOptions={url,key,options};return fakeClient;}};},fetchImpl:async(path,options={})=>{calls.push({path,options});if(path==='/api/auth/config')return response(config);if(path==='/api/auth/session'&&failSync)return response({},503);return response({});}});
let bridge=makeBridge({provider:'sites',configured:false});await bridge.fetch('/api/projects');assert.equal(sdkLoads,0);assert.equal(new Headers(calls.at(-1).options.headers).has('Authorization'),false);
calls=[];bridge=makeBridge(configuration,{stored:false});await bridge.fetch('/api/gallery');assert.equal(sdkLoads,0,'anonymous visitors do not load the auth SDK');
calls=[];bridge=makeBridge();await bridge.fetch('/api/projects',{headers:{'X-Trace':'kept'}});assert.equal(sdkLoads,1);assert.equal(createOptions.options.auth.flowType,'pkce');assert.equal(createOptions.options.auth.storageKey,authStorageKey(configuration.url));assert.equal(createOptions.options.auth.autoRefreshToken,true);
assert.deepEqual(calls.map(x=>x.path),['/api/auth/config','/api/auth/session','/api/projects']);assert.equal(new Headers(calls[2].options.headers).get('Authorization'),'Bearer TEST_ACCESS');assert.equal(new Headers(calls[2].options.headers).get('X-Trace'),'kept');
await bridge.fetch('/api/projects');assert.equal(calls.filter(x=>x.path==='/api/auth/session').length,1);
time+=300001;await bridge.fetch('/api/projects');assert.equal(calls.filter(x=>x.path==='/api/auth/session').length,2,'the asset cookie is renewed before its short server TTL expires');
const before=calls.length;await bridge.fetch('https://outside.test/api/projects');assert.equal(calls.length,before+1);assert.equal(new Headers(calls.at(-1).options.headers).get('Authorization'),null,'session tokens never leave the current origin');
await bridge.fetch('/api/projects',{headers:{Authorization:'Bearer OPERATOR'}});assert.equal(new Headers(calls.at(-1).options.headers).get('Authorization'),'Bearer OPERATOR');
authCallback('TOKEN_REFRESHED',{access_token:'TEST_REFRESHED'});await new Promise(resolve=>setTimeout(resolve,0));assert.equal(calls.at(-1).path,'/api/auth/session');assert.equal(calls.at(-1).options.headers.Authorization,'Bearer TEST_REFRESHED');
await bridge.signOut();assert.equal(calls.at(-2).path,'/api/auth/logout');assert.equal(calls.at(-1).kind,'provider-signout');assert.deepEqual(calls.at(-1).options,{scope:'local'});
currentToken='TEST_ACCESS';calls=[];bridge=makeBridge(configuration,{failSync:true});await assert.rejects(()=>bridge.fetch('/api/projects'),/could not verify/);await bridge.fetch('/api/gallery');assert.equal(calls.at(-1).path,'/api/gallery','auth provider problems do not prevent anonymous gallery viewing');

// Delayed server responses must never restore an asset cookie after sign-out.
const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
function raceBridge(){
 const trace=[],releases=[];let change;
 const instance={auth:{onAuthStateChange:fn=>{change=fn;},getSession:async()=>({data:{session:null}}),signOut:async()=>{trace.push('provider-signout');change('SIGNED_OUT',null);return{};}}};
 const result=createAuthBridge({locationRef:()=>({origin}),storage:()=>({getItem:()=>null}),loadSdk:async()=>({createClient:()=>instance}),fetchImpl:async(path,options={})=>{
  if(path==='/api/auth/config')return response(configuration);
  trace.push(path+(path==='/api/auth/session'?':'+options.headers.Authorization:''));
  if(path==='/api/auth/session')return new Promise(resolve=>releases.push(()=>resolve(response())));
  return response();
 }});
 return {result,trace,releases,event:(...args)=>change(...args)};
}
let race=raceBridge();await race.result.client();let first=race.result.syncSession('FIRST'),second=race.result.syncSession('SECOND');await tick();assert.equal(race.releases.length,1,'different tokens are serialized, not posted concurrently');race.releases.shift()();await first;await tick();assert.equal(race.releases.length,1);race.releases.shift()();await second;assert.deepEqual(race.trace,['/api/auth/session:Bearer FIRST','/api/auth/session:Bearer SECOND']);
race=raceBridge();await race.result.client();first=race.result.syncSession('FIRST');second=race.result.syncSession('QUEUED').catch(error=>error);await tick();const signingOut=race.result.signOut();await tick();assert.equal(race.trace.length,1);race.releases.shift()();await first;assert.ok(await second instanceof Error);await signingOut;await tick();assert.deepEqual(race.trace,['/api/auth/session:Bearer FIRST','/api/auth/logout','provider-signout'],'queued cookie writes are cancelled and sign-out deletes the cookie after the in-flight write');
race=raceBridge();await race.result.client();first=race.result.syncSession('AUTOMATIC');await tick();race.event('SIGNED_OUT',null);await tick();assert.equal(race.trace.length,1);race.releases.shift()();await first;await tick();assert.equal(race.trace.at(-1),'/api/auth/logout','automatic SDK sign-out also waits for pending writes before deleting the cookie');assert.ok(!race.trace.includes('provider-signout'),'an SDK sign-out event does not recursively invoke provider sign-out');

function page(){
 const app={innerHTML:''},elements=new Map();
 const root={getElementById(id){if(!app.innerHTML.includes('id="'+id+'"'))return null;if(!elements.has(id))elements.set(id,{value:id==='auth-email'?'person@example.test':id==='auth-password'?'example-password':'',classList:{toggle(){}},setAttribute(){},replaceChildren(node){this.child=node;}});return elements.get(id);},createElement:()=>({})};
 return {app,root,el:id=>root.getElementById(id)};
}
function flowBridge({session={access_token:'SESSION'},loginError=null,signupSession=null}={}){
 const actions=[];const fake={auth:{signInWithPassword:async value=>{actions.push(['password',value]);return{data:{session},error:loginError};},signUp:async value=>{actions.push(['signup',value]);return{data:{session:signupSession}};},signInWithOAuth:async value=>{actions.push(['google',value]);return{};},resetPasswordForEmail:async(...args)=>{actions.push(['recovery',...args]);return{};},updateUser:async value=>{actions.push(['update',value]);return{};}}};
 return {actions,config:async()=>configuration,client:async()=>fake,session:async()=>session,syncSession:async token=>actions.push(['sync',token])};
}
async function mounted(mode,bridge,returnTo='/projects'){
 const ui=page(),navigations=[];await mountAuthPage({...ui,mode,bridge,returnTo,pageOrigin:origin,navigate:url=>navigations.push(url)});return {...ui,navigations};
}
bridge=flowBridge();let ui=await mounted('login',bridge,'/new?mode=api');await ui.el('auth-form').onsubmit({preventDefault(){}});assert.deepEqual(bridge.actions.map(a=>a[0]),['password','sync']);assert.deepEqual(ui.navigations,['/new?mode=api']);assert.equal(ui.el('auth-password').value,'');
bridge=flowBridge();ui=await mounted('login',bridge,'https://outside.test');await ui.el('auth-google').onclick();assert.deepEqual(bridge.actions[0],['google',{provider:'google',options:{redirectTo:origin+'/auth/callback?returnTo=%2Fprojects'}}]);
bridge=flowBridge();ui=await mounted('signup',bridge);await ui.el('auth-form').onsubmit({preventDefault(){}});assert.match(ui.el('auth-status').textContent,/Check your inbox/);assert.equal(ui.navigations.length,0);assert.equal(bridge.actions[0][1].options.emailRedirectTo,origin+'/auth/callback?returnTo=%2Fprojects');
bridge=flowBridge();ui=await mounted('forgot-password',bridge);await ui.el('auth-form').onsubmit({preventDefault(){}});assert.match(ui.el('auth-status').textContent,/If an account exists/);assert.equal(bridge.actions[0][2].redirectTo,origin+'/reset-password?returnTo=%2Fprojects');
bridge=flowBridge({session:null});ui=await mounted('reset-password',bridge);assert.equal(ui.el('auth-submit').disabled,true);assert.equal(ui.el('auth-form').onsubmit,undefined);
bridge=flowBridge();ui=await mounted('reset-password',bridge);await ui.el('auth-form').onsubmit({preventDefault(){}});assert.deepEqual(bridge.actions.map(a=>a[0]),['update','sync']);assert.equal(ui.el('auth-form').child.href,'/projects');
bridge=flowBridge();ui=await mounted('callback',bridge,'/studio/safe');assert.deepEqual(bridge.actions,[['sync','SESSION']]);assert.deepEqual(ui.navigations,['/studio/safe']);
bridge=flowBridge({loginError:{message:'do not expose TOKEN',code:'invalid_credentials'}});ui=await mounted('login',bridge);await ui.el('auth-form').onsubmit({preventDefault(){}});assert.match(ui.el('auth-status').textContent,/email or password is incorrect/);assert.doesNotMatch(ui.el('auth-status').textContent,/TOKEN/);assert.equal(ui.el('auth-submit').disabled,false);
const entry=await fs.readFile('public/app.js','utf8'),html=await fs.readFile('public/index.html','utf8');assert.match(entry,/await authFetch\(path,options\)/);assert.match(entry,/authentication\('callback'\)/);assert.match(html,/href="\/auth.css"/);
console.log('PASS: official SDK PKCE configuration, lazy anonymous/native behavior, same-origin bearer/cookie bridge, refresh/renewal/logout, safe returns, login/signup/recovery/reset/callback flows and generic errors. No provider, Google, email or network calls.');
