const escape=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const authPaths=new Set(['/login','/signup','/forgot-password','/reset-password','/auth/callback','/auth/confirm','/account','/signin-with-chatgpt','/signout-with-chatgpt','/callback']);

export function safeAuthReturn(value='/projects'){
 if(typeof value!=='string'||!value.startsWith('/')||value.startsWith('//')||/[\\\r\n]/.test(value))return '/projects';
 try{const url=new URL(value,'https://arkbot.invalid');return url.origin==='https://arkbot.invalid'&&!authPaths.has(url.pathname)?url.pathname+url.search+url.hash:'/projects';}catch{return '/projects';}
}

export function authStorageKey(url){return 'arkbot-auth-'+new URL(url).hostname.replace(/[^a-z0-9.-]/gi,'_');}
export function authFailureMessage(error,mode='login'){
 const code=String(error?.code||'');
 if(code==='email_not_confirmed')return 'Confirm your email before signing in. Check your inbox for the confirmation link.';
 if(code==='invalid_credentials')return 'The email or password is incorrect. Please try again.';
 if(code==='over_request_rate_limit'||code==='over_email_send_rate_limit'||error?.status===429)return 'Too many attempts. Please wait a moment and try again.';
 if(code==='weak_password')return 'Choose a stronger password with at least 8 characters.';
 if(mode==='reset-password'||mode==='callback')return 'This link could not be used. Request a new link or sign in again.';
 if(mode==='forgot-password')return 'We could not send reset instructions right now. Please try again later.';
 return 'We could not complete that request. Please try again.';
}

function loadOfficialSdk(){
 if(globalThis.supabase?.createClient)return Promise.resolve(globalThis.supabase);
 return new Promise((resolve,reject)=>{
  const script=document.createElement('script');script.src='/vendor/supabase/supabase.js';script.async=true;
  script.onload=()=>globalThis.supabase?.createClient?resolve(globalThis.supabase):reject(Error('Sign-in is unavailable.'));
  script.onerror=()=>{script.remove();reject(Error('Sign-in is unavailable.'));};document.head.append(script);
 });
}

/** Official SDK manages PKCE, storage and refresh. The app only bridges its
 * verified access token to the same-origin API and private asset cookie. */
export function createAuthBridge({fetchImpl=(...args)=>fetch(...args),loadSdk=loadOfficialSdk,locationRef=()=>globalThis.location,storage=()=>globalThis.localStorage,now=Date.now}={}){
 let configPromise,clientPromise,lastSyncedToken=null,lastSyncedAt=0,syncTail=Promise.resolve(),loggingOut=false;
 const pendingTokens=new Map();
 const origin=()=>locationRef()?.origin||'https://arkbot.invalid';
 const config=()=>configPromise??=(async()=>{
  try{
   const response=await fetchImpl('/api/auth/config',{credentials:'same-origin',cache:'no-store'});
   if(!response.ok)return {provider:response.status===404?'sites':'unavailable',configured:false};
   const value=await response.json();
   if(value.provider!=='supabase'||value.configured!==true)return {...value,configured:false};
   let url;try{url=new URL(value.url);}catch{return {provider:'supabase',configured:false};}if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash||!value.publishableKey)return {provider:'supabase',configured:false};
   return {...value,url:url.origin};
  }catch{return {provider:'unavailable',configured:false};}
 })();
 const requestSession=async(token)=>{
  if(loggingOut)throw Error('Sign-out is in progress.');
  if(!token||typeof token!=='string')throw Error('Sign-in is unavailable.');
  if(token===lastSyncedToken&&now()-lastSyncedAt>=0&&now()-lastSyncedAt<300000)return;
  if(pendingTokens.has(token))return pendingTokens.get(token);
  const current=syncTail.catch(()=>{}).then(async()=>{
   if(loggingOut)throw Error('Sign-out is in progress.');
   const response=await fetchImpl('/api/auth/session',{method:'POST',credentials:'same-origin',headers:{Authorization:'Bearer '+token}});
   if(!response.ok)throw Error('We could not finish signing in. Please try again.');
   lastSyncedToken=token;lastSyncedAt=now();
  });syncTail=current;pendingTokens.set(token,current);
  try{await current;}finally{if(pendingTokens.get(token)===current)pendingTokens.delete(token);}
 };
 const clearCookie=async()=>{
  const response=await fetchImpl('/api/auth/logout',{method:'POST',credentials:'same-origin'});
  if(!response.ok)throw Error('We could not finish signing out. Please try again.');
  lastSyncedToken=null;lastSyncedAt=0;
 };
 const clearAutomaticSession=async()=>{
  if(loggingOut)return;loggingOut=true;
  try{await syncTail.catch(()=>{});await clearCookie();}finally{loggingOut=false;}
 };
 const client=async()=>{
  const c=await config();if(c.provider!=='supabase'||!c.configured)throw Error('Google and email sign-in are not connected yet.');
  if(!clientPromise)clientPromise=(async()=>{
   const sdk=await loadSdk();
   const instance=sdk.createClient(c.url,c.publishableKey,{auth:{flowType:'pkce',persistSession:true,autoRefreshToken:true,detectSessionInUrl:true,storageKey:authStorageKey(c.url)}});
   instance.auth.onAuthStateChange((event,session)=>{
    // Do not call SDK auth methods inside its state callback: they share a lock.
    if(!loggingOut&&(event==='SIGNED_IN'||event==='TOKEN_REFRESHED')&&session?.access_token)queueMicrotask(()=>{requestSession(session.access_token).catch(()=>{});});
    if(!loggingOut&&event==='SIGNED_OUT')queueMicrotask(()=>{clearAutomaticSession().catch(()=>{});});
   });
   return instance;
  })().catch(error=>{clientPromise=null;throw error;});
  return clientPromise;
 };
 const session=async({force=false}={})=>{
  const c=await config();if(c.provider!=='supabase'||!c.configured)return null;
  if(!force&&!clientPromise){let present=false;try{present=Boolean(storage()?.getItem(authStorageKey(c.url)));}catch{}if(!present)return null;}
  const instance=await client(),result=await instance.auth.getSession();if(result.error)throw result.error;return result.data?.session||null;
 };
 const apiFetch=async(input,options={})=>{
  let target;try{target=new URL(input,origin());}catch{return fetchImpl(input,options);}
  const headers=new Headers(options.headers);
  if(target.origin===origin()&&target.pathname.startsWith('/api/')&&!target.pathname.startsWith('/api/auth/')&&!headers.has('Authorization')){
   try{const current=await session();if(current?.access_token){await requestSession(current.access_token);headers.set('Authorization','Bearer '+current.access_token);}}
   catch{const publicRead=(!options.method||options.method==='GET')&&(target.pathname==='/api/gallery'||/^\/api\/(shares|demos)\//.test(target.pathname));if(!publicRead)throw Error('We could not verify your sign-in. Please try again.');}
  }
  return fetchImpl(input,{credentials:'same-origin',...options,headers});
 };
 const signOut=async()=>{
  const instance=await client();loggingOut=true;
  try{
   // Let an already-started cookie update finish before deleting it.
   await syncTail.catch(()=>{});await clearCookie();
   const {error}=await instance.auth.signOut({scope:'local'});if(error)throw error;
  }finally{loggingOut=false;}
 };
 return {config,client,session,syncSession:requestSession,fetch:apiFetch,signOut};
}

const defaultBridge=createAuthBridge();
export const authFetch=(...args)=>defaultBridge.fetch(...args);
export const signOutAuth=()=>defaultBridge.signOut();

const titles={login:'Welcome back.',signup:'Make room for your ideas.','forgot-password':'Find your way back.','reset-password':'A fresh start.',callback:'Finishing your sign-in.'};
export function authPageMarkup({mode='login',returnTo='/projects',available=false}={}){
 mode=Object.hasOwn(titles,mode)?mode:'login';const destination=safeAuthReturn(returnTo),query='?returnTo='+encodeURIComponent(destination),signup=mode==='signup',password=mode==='login'||signup||mode==='reset-password',email=mode==='login'||signup||mode==='forgot-password',form=mode!=='callback';
 const description=mode==='forgot-password'?'Enter your email and we will send you a password reset link.':mode==='reset-password'?'Choose a new password for your ArkBot account.':signup?'Create an account to keep your spaces, refine your ideas and share your work.':mode==='callback'?'Your spaces will be ready in a moment.':'Sign in to return to your spaces and pick up where you left off.';
 return `<main class="auth-page"><section class="auth-intro"><span class="eyebrow">Your ArkBot workspace</span><h1>${titles[mode]}</h1><p>${description}</p><div class="auth-benefits"><p>Keep your spaces together.</p><p>Continue from another device.</p><p>Share a visit with your client.</p></div><a class="text-link" href="/">Explore ArkBot</a></section><section class="auth-card" aria-label="${signup?'Create an account':'Account access'}"><div class="auth-card-heading"><span class="account-label">${signup?'Create account':mode==='forgot-password'?'Password help':mode==='reset-password'?'Update password':'Sign in'}</span><h2>${mode==='forgot-password'?'Reset your password':mode==='reset-password'?'Choose a new password':mode==='callback'?'Connecting your account':signup?'Your next space starts here.':'Good to see you.'}</h2></div>${mode==='login'||signup?`<button id="auth-google" class="auth-google" type="button" ${available?'':'disabled'}><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M21.6 12.23c0-.71-.06-1.4-.18-2.05H12v3.88h5.38a4.6 4.6 0 0 1-2 3.02v2.5h3.23c1.89-1.74 2.99-4.3 2.99-7.35ZM12 22c2.7 0 4.96-.9 6.61-2.42l-3.23-2.5c-.9.6-2.05.96-3.38.96-2.6 0-4.8-1.76-5.59-4.12H3.07v2.58A10 10 0 0 0 12 22ZM6.41 13.92A6 6 0 0 1 6.1 12c0-.67.11-1.32.31-1.92V7.5H3.07A10 10 0 0 0 2 12c0 1.61.39 3.14 1.07 4.5l3.34-2.58ZM12 5.96c1.47 0 2.79.51 3.82 1.51l2.86-2.86A9.6 9.6 0 0 0 12 2a10 10 0 0 0-8.93 5.5l3.34 2.58C7.2 7.72 9.4 5.96 12 5.96Z"/></svg>Continue with Google</button><div class="auth-divider"><span>or use email</span></div>`:''}${form?`<form id="auth-form"><fieldset ${available?'':'disabled'}>${email?'<label for="auth-email">Email address</label><input id="auth-email" class="text-input" name="email" type="email" autocomplete="email" maxlength="254" required placeholder="you@example.com">':''}${password?`<label for="auth-password">${mode==='reset-password'?'New password':'Password'}</label><input id="auth-password" class="text-input" name="password" type="password" autocomplete="${mode==='login'?'current-password':'new-password'}" ${mode==='login'?'':'minlength="8"'} maxlength="256" required>${signup||mode==='reset-password'?'<p class="auth-field-note">Use at least 8 characters.</p>':''}`:''}${mode==='login'?`<a class="auth-forgot" href="/forgot-password${query}">Forgot password?</a>`:''}<button id="auth-submit" class="button accent full-width" type="submit">${signup?'Create account':mode==='forgot-password'?'Send reset link':mode==='reset-password'?'Update password':'Sign in'}</button></fieldset></form>`:''}<p id="auth-status" class="auth-status" role="status" aria-live="polite">${available?'':mode==='callback'?'Checking your connection...':'Google and email sign-in are not connected yet.'}</p>${mode==='login'?`<p class="auth-alternative">New to ArkBot? <a href="/signup${query}">Create an account</a></p>`:signup?`<p class="auth-alternative">Already have an account? <a href="/login${query}">Sign in</a></p>`:mode==='forgot-password'||mode==='reset-password'?`<p class="auth-alternative"><a href="/login${query}">Back to sign in</a></p>`:''}<p class="auth-tour-note">Shared visits can be explored without an account.</p></section></main>`;
}

export async function mountAuthPage({app,header='',footer='',mode='login',returnTo='/projects',bridge=defaultBridge,root=document,navigate=url=>location.assign(url),pageOrigin=location.origin}={}){
 const destination=safeAuthReturn(returnTo),$=id=>root.getElementById(id);
 app.innerHTML=header+authPageMarkup({mode,returnTo:destination})+footer;
 let config;try{config=await bridge.config();}catch{}
 const available=config?.provider==='supabase'&&config.configured===true;
 app.innerHTML=header+authPageMarkup({mode,returnTo:destination,available})+footer;
 if(!available){if(mode==='callback')$('auth-status').textContent='Google and email sign-in are not connected yet.';return;}
 let busy=false;
 const status=(text,error=false)=>{$('auth-status').textContent=text;$('auth-status').classList.toggle('auth-error',error);};
 const setBusy=value=>{busy=value;const form=$('auth-form');if(form)form.setAttribute('aria-busy',String(value));if($('auth-submit'))$('auth-submit').disabled=value;if($('auth-google'))$('auth-google').disabled=value;};
 const complete=async(session)=>{if(!session?.access_token)throw Error('Missing session');await bridge.syncSession(session.access_token);navigate(destination);};
 const callback=path=>new URL(path+'?returnTo='+encodeURIComponent(destination),pageOrigin).href;
 if(mode==='callback'){
  status('Connecting your account...');
  try{await complete(await bridge.session({force:true}));}catch(error){status(authFailureMessage(error,'callback'),true);}return;
 }
 if(mode==='reset-password'){
  try{if(!await bridge.session({force:true})){status('Open a password reset link from your email, or request a new one.',true);$('auth-submit').disabled=true;return;}}catch(error){status(authFailureMessage(error,'reset-password'),true);$('auth-submit').disabled=true;return;}
 }
 if($('auth-google'))$('auth-google').onclick=async()=>{
  if(busy)return;setBusy(true);status('Opening Google...');
  try{const client=await bridge.client();const {error}=await client.auth.signInWithOAuth({provider:'google',options:{redirectTo:callback('/auth/callback')}});if(error)throw error;}
  catch(error){status(authFailureMessage(error,mode),true);setBusy(false);}
 };
 $('auth-form').onsubmit=async event=>{
  event.preventDefault();if(busy)return;setBusy(true);status('Please wait...');
  const email=$('auth-email')?.value.trim(),password=$('auth-password')?.value;
  try{
   const client=await bridge.client();let result;
   if(mode==='login'){result=await client.auth.signInWithPassword({email,password});if(result.error)throw result.error;await complete(result.data?.session);}
   else if(mode==='signup'){
    result=await client.auth.signUp({email,password,options:{emailRedirectTo:callback('/auth/callback')}});if(result.error)throw result.error;
    if(result.data?.session)await complete(result.data.session);else status('Check your inbox. If a confirmation is needed, you will receive a link to finish creating your account.');
   }else if(mode==='forgot-password'){
    result=await client.auth.resetPasswordForEmail(email,{redirectTo:callback('/reset-password')});if(result.error)throw result.error;status('If an account exists for that email, you will receive a password reset link shortly.');
   }else if(mode==='reset-password'){
    result=await client.auth.updateUser({password});if(result.error)throw result.error;await bridge.syncSession((await bridge.session({force:true}))?.access_token);status('Your password has been updated. You can continue to your spaces.');const link=root.createElement('a');link.href=destination;link.className='button accent full-width';link.textContent='Open my spaces';$('auth-form').replaceChildren(link);
   }
   if($('auth-password'))$('auth-password').value='';
  }catch(error){status(authFailureMessage(error,mode),true);}finally{setBusy(false);}
 };
 return {available:true};
}
