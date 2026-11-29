// Supabase owns credentials, OAuth, session refresh and token verification.
// This adapter only verifies its access token and bridges protected file loads.
const cookieName='arkbot_sb_access';
const loopback=host=>['127.0.0.1','localhost','[::1]'].includes(host);
const tokenPattern=/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const validToken=value=>typeof value==='string'&&value.length>=20&&value.length<=3800&&tokenPattern.test(value);
function publicKey(value){
 if(typeof value!=='string'||value.length>2048)return null;
 if(/^sb_publishable_[A-Za-z0-9_-]{10,}$/.test(value))return value;
 if(!tokenPattern.test(value))return null;
 try{const raw=value.split('.')[1].replace(/-/g,'+').replace(/_/g,'/'),claims=JSON.parse(atob(raw));return claims.role==='anon'?value:null;}catch{return null;}
}
export function supabaseConfig(env={},requestUrl='https://arkbot.invalid'){
 const site=new URL(requestUrl),localOnly=loopback(site.hostname),provider=localOnly&&env.ARKBOT_AUTH_PROVIDER!=='supabase'?'sites':'supabase';
 if(provider!=='supabase')return{provider,configured:!localOnly,localOnly};
 let url,key;
 try{const parsed=new URL(env.SUPABASE_URL);if(parsed.protocol==='https:'&&/^[a-z0-9]{6,64}\.supabase\.co$/.test(parsed.hostname)&&!parsed.port&&!parsed.username&&!parsed.password&&parsed.pathname==='/'&&!parsed.search&&!parsed.hash)url=parsed.origin;}catch{}
 key=publicKey(env.SUPABASE_PUBLISHABLE_KEY||env.SUPABASE_ANON_KEY);
 const configured=Boolean(url&&key&&(site.protocol==='https:'||localOnly&&site.protocol==='http:')&&(!localOnly||env.ARKBOT_LOCAL_AUTH_TEST==='1'));
 return{provider,configured,localOnly,...(configured?{url,publishableKey:key}:{})};
}
export function supabaseCookie(request,token=null){
 const secure=new URL(request.url).protocol==='https:'?'; Secure':'';
 return cookieName+'='+(token||'')+'; HttpOnly; SameSite=Lax; Path=/; Max-Age='+(token?'900':'0')+secure;
}
export function authMutationOriginAllowed(request){
 const origin=new URL(request.url).origin;
 return request.headers.get('Origin')===origin&&!['cross-site','same-site'].includes(request.headers.get('Sec-Fetch-Site'));
}
export async function supabaseIdentity({request,env,fetchImpl=fetch,serviceRequest=false}){
 const config=supabaseConfig(env,request.url),empty={config,identity:null,setCookie:null,unavailable:false};
 if(config.provider!=='supabase'||!config.configured||serviceRequest)return empty;
 const authorization=request.headers.get('Authorization'),headerToken=authorization?.match(/^Bearer (.+)$/i)?.[1];
 const cookie=request.headers.get('Cookie')?.match(/(?:^|;\s*)arkbot_sb_access=([^;]*)(?:;|$)/)?.[1];
 const token=authorization?headerToken:cookie;
 if(!token)return empty;
 if(!validToken(token))return{...empty,setCookie:cookie?supabaseCookie(request):null};
 let response;
 try{response=await fetchImpl(config.url+'/auth/v1/user',{method:'GET',headers:{apikey:config.publishableKey,Authorization:'Bearer '+token},redirect:'error',signal:AbortSignal.timeout(8000)});}catch{return{...empty,unavailable:true};}
 if(!response.ok){if(response.status>=500||response.status===429)return{...empty,unavailable:true};return{...empty,setCookie:cookie?supabaseCookie(request):null};}
 let user;try{const text=await response.text();if(text.length>65536)return{...empty,unavailable:true};user=JSON.parse(text);}catch{return{...empty,unavailable:true};}
 if(typeof user?.id!=='string'||user.id.length>128||!user.id||typeof user.email!=='string'||! /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(user.email)||user.email.length>254||!user.email_confirmed_at||user.is_anonymous===true)return{...empty,setCookie:cookie?supabaseCookie(request):null};
 const displayName=user.user_metadata?.full_name||user.user_metadata?.name||user.email;
 return{config,identity:{id:user.id,email:user.email.trim().toLowerCase(),displayName:String(displayName).slice(0,160)},setCookie:headerToken?supabaseCookie(request,token):null,unavailable:false};
}
