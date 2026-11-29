import {listObjects} from './storage-list.mjs';
import {supabaseIdentity} from './supabase-auth.mjs';
import {readCredits,publicPlans,reserveCredits} from './billing.mjs';
// Hosted identity is verified by the selected provider, never a browser-owned ID.
const read=async(bucket,key)=>{const object=await bucket.get(key);return object?{data:await object.json(),etag:object.etag}:null;};
const put=(bucket,key,data,etag)=>bucket.put(key,JSON.stringify(data),{httpMetadata:{contentType:'application/json'},...(etag===null?{onlyIf:{etagDoesNotMatch:'*'}}:etag?{onlyIf:{etagMatches:etag}}:{})});
const error=(message,status)=>Object.assign(Error(message),{status});
export const accountRequired=(env={},requestUrl='https://arkbot.invalid')=>env.ARKBOT_REQUIRE_ACCOUNT==='0'?false:env.ARKBOT_REQUIRE_ACCOUNT==='1'||!['localhost','127.0.0.1','[::1]'].includes(new URL(requestUrl).hostname);
export function safeAccountReturn(value='/account'){
 if(typeof value!=='string'||!value.startsWith('/')||value.startsWith('//')||/[\\\r\n]/.test(value))return '/account';
 try{const url=new URL(value,'https://arkbot.invalid');if(url.origin!=='https://arkbot.invalid'||['/signin-with-chatgpt','/signout-with-chatgpt','/callback'].includes(url.pathname))return '/account';return url.pathname+url.search+url.hash;}catch{return '/account';}
}

/** Move only idle browser-owned projects. Active work keeps its lease and owner. */
async function attachBrowserProjects(bucket,legacyOwner,ownerHash){
 if(legacyOwner===ownerHash)return false;
 const active=(await read(bucket,'agent-active/'+legacyOwner+'.json'))?.data;
 if(active?.until>Date.now())return true;
 const listed=await listObjects(bucket,{prefix:'owners/'+legacyOwner+'/',limit:1000});let pending=listed.truncated===true;
 for(const item of listed.objects){const id=item.key.split('/').pop().replace(/\.json$/,'');if(!/^[a-zA-Z0-9_-]{1,80}$/.test(id))continue;
  const key='projects/'+id+'.json',entry=await read(bucket,key);if(!entry)continue;
  if(entry.data.ownerHash!==legacyOwner){if(entry.data.ownerHash===ownerHash){await put(bucket,'owners/'+ownerHash+'/'+id+'.json',{id});await bucket.delete(item.key);}continue;}
  if(['queued','processing'].includes(entry.data.status)){pending=true;continue;}
  const project={...entry.data,ownerHash};
  if(!await put(bucket,key,project,entry.etag)){pending=true;continue;}
  await put(bucket,'owners/'+ownerHash+'/'+id+'.json',{id});await bucket.delete(item.key);
  // Completed conversational revisions follow the project. No running edit is moved.
  for(const index of(await listObjects(bucket,{prefix:'agent-project/'+id+'/',limit:1000})).objects){const editId=index.key.split('/').pop().replace(/\.json$/,''),editKey='agent-jobs/'+editId+'.json',edit=await read(bucket,editKey);if(edit?.data.ownerHash===legacyOwner&&!['queued','processing'].includes(edit.data.status))await put(bucket,editKey,{...edit.data,ownerHash},edit.etag);}
 }
 return pending;
}

export async function accountContext({request,env,bucket,cookieOwnerHash,hash,serviceRequest=false}){
 const url=new URL(request.url),localOnly=['localhost','127.0.0.1','[::1]'].includes(url.hostname);
 const managed=await supabaseIdentity({request,env,fetchImpl:env.AUTH_FETCH||fetch,serviceRequest}),supabase=managed.config.provider==='supabase';
 const id=supabase?managed.identity?.id:null,email=supabase?managed.identity?.email:null;
 const authenticated=Boolean(id&&email&&id.length<=500&&email.length<=254&&email.includes('@')&&!/[\r\n]/.test(email));
 let user=null,ownerHash=cookieOwnerHash,migrationPending=false,emailHash=null;
 if(authenticated){
  ownerHash=await hash((supabase?'supabase-user:':'sites-user:')+id);emailHash=await hash(email.trim().toLowerCase());
  let displayName=supabase?managed.identity.displayName:email;
  if(!supabase&&request.headers.get('oai-authenticated-user-full-name-encoding')==='percent-encoded-utf-8')try{displayName=decodeURIComponent(request.headers.get('oai-authenticated-user-full-name')||'')||email;}catch{}
  user={email:email.trim().toLowerCase(),displayName:String(displayName).slice(0,160)};
  const key='accounts/'+ownerHash+'.json',profile=await read(bucket,key);
  if(!profile||profile.data.email!==user.email||profile.data.displayName!==user.displayName)await put(bucket,key,{...profile?.data,...user,ownerHash,createdAt:profile?.data.createdAt||new Date().toISOString()},profile?.etag??null);
  migrationPending=await attachBrowserProjects(bucket,cookieOwnerHash,ownerHash);
 }
 const ownerHashes=new Set([ownerHash,cookieOwnerHash]);
 const ledgerKey=()=> 'limits/platform/'+new Date().toISOString().slice(0,10)+'.json';
 const policy=async()=>{
  const invite=emailHash?(await read(bucket,'beta-invites/'+emailHash+'.json'))?.data:null;
  const invitationRequired=env.ARKBOT_BETA_REQUIRE_INVITE==='1',raw=Number(invite?.dailyLimit??env.ARKBOT_BETA_USER_DAILY_LIMIT??0),dailyLimit=Number.isInteger(raw)&&raw>0&&raw<=100?raw:0;
  let reason='';if(accountRequired(env,url.origin)&&!authenticated)reason=managed.unavailable?'Account verification is temporarily unavailable. Please try again.':'Sign in to use ArkBot generation.';
  else if(invitationRequired&&(!authenticated||invite?.enabled!==true))reason=authenticated?'Your account is waiting for beta access.':'Sign in to request beta access.';
  else if(invite?.enabled===false)reason='ArkBot generation is not enabled for this account.';
  else if(!dailyLimit)reason='No daily ArkBot allowance is configured for this account.';
  return{reason,dailyLimit,invited:invite?.enabled===true};
 };
 const beta=async()=>{const rules=await policy(),ledger=(await read(bucket,ledgerKey()))?.data,used=ledger?.users?.[ownerHash]||0,remaining=Math.max(0,rules.dailyLimit-used);return{...rules,enabled:!rules.reason&&remaining>0,reason:rules.reason||(!remaining?'Your daily ArkBot allowance has been used.':''),used,remaining};};
 const requirePublicAccount=()=>{if(accountRequired(env,url.origin)&&!authenticated)throw error(managed.unavailable?'Account verification is temporarily unavailable. Please try again.':'Sign in before generating or editing a space.',managed.unavailable?503:401);};
 const reservePlatform=async cap=>{
  const rules=await policy();if(rules.reason)throw error(rules.reason,authenticated?403:401);
  if(!Number.isInteger(cap)||cap<1||cap>1000)throw error('ArkBot generation is not configured.',503);
  const key=ledgerKey();
  for(let attempt=0;attempt<12;attempt++){const current=await read(bucket,key),ledger=current?.data||{count:0,users:{}},used=ledger.users?.[ownerHash]||0;
   if((ledger.count||0)>=cap)throw error('ArkBot has reached its daily beta allowance. Try again tomorrow.',429);
   if(used>=rules.dailyLimit)throw error('Your daily ArkBot allowance has been used. Try again tomorrow.',429);
   const next={count:(ledger.count||0)+1,users:{...ledger.users,[ownerHash]:used+1}};
   if(await put(bucket,key,next,current?.etag??null))return;
  }
  throw error('Another request is reserving the allowance. Please try again.',409);
 };
 const publicAccount=async worker=>{const returnTo=safeAccountReturn(url.searchParams.get('returnTo')||'/account'),billing=await readCredits(bucket,ownerHash);return{authenticated,localOnly,user,accountRequired:accountRequired(env,request.url),migrationPending,
  authProvider:managed.config.provider,authConfigured:managed.config.configured,authUnavailable:managed.unavailable,
  signInUrl:supabase?(managed.config.configured?'/login?returnTo='+encodeURIComponent(returnTo):null):localOnly?null:'/signin-with-chatgpt?return_to='+encodeURIComponent(returnTo),signOutUrl:supabase?null:localOnly?null:'/signout-with-chatgpt?return_to='+encodeURIComponent('/'),beta:await beta(),processorOnline:Boolean(worker&&Date.now()-worker.lastSeen<90000),billing:{configured:Boolean(env.STRIPE_SECRET_KEY&&env.STRIPE_WEBHOOK_SECRET),...billing,plans:publicPlans()}};};
 const reservePaidCredits=async(id,kind,maxUsd)=>reserveCredits(bucket,{owner:ownerHash,id,kind,maxUsd});
 return{ownerHash,ownerHashes,authenticated,user,migrationPending,beta,requirePublicAccount,reservePlatform,reservePaidCredits,publicAccount,authSetCookie:managed.setCookie,authUnavailable:managed.unavailable,authConfig:managed.config};
}

/** An invitation changes app access only; this module never sends email. */
export async function betaAdministration({request,bucket,hash,authorized,respond}){
 if(!authorized)return respond({error:'Unauthorized.'},401);
 if(request.method==='GET'){const entries=[];for(const item of(await listObjects(bucket,{prefix:'beta-invites/',limit:100})).objects){const entry=await read(bucket,item.key);if(entry)entries.push(entry.data);}return respond({invitations:entries});}
 if(request.method!=='POST')return respond({error:'Method not allowed.'},405);
 const text=await request.text();if(text.length>2000)return respond({error:'Request too large.'},413);let data;try{data=JSON.parse(text);}catch{return respond({error:'Invalid JSON.'},400);}
 const email=typeof data.email==='string'?data.email.trim().toLowerCase():'';
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254||typeof data.enabled!=='boolean'||!Number.isInteger(data.dailyLimit)||data.dailyLimit<1||data.dailyLimit>100)return respond({error:'Provide an email, enabled flag and a daily limit from 1 to 100.'},400);
 const key='beta-invites/'+await hash(email)+'.json',current=await read(bucket,key),record={email,enabled:data.enabled,dailyLimit:data.dailyLimit,updatedAt:new Date().toISOString()};
 if(!await put(bucket,key,record,current?.etag??null))return respond({error:'The invitation changed. Try again.'},409);return respond({saved:true,...record});
}
