import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {makeApi} from './src/api.mjs';
import {LocalBucket} from './src/local-bucket.mjs';
import {readCredits} from './src/billing.mjs';

const dir=await fs.mkdtemp(path.join(os.tmpdir(),'arkbot-billing-api-'));
const bucket=new LocalBucket(dir),authId='billing-api-test-user',email='billing-api@example.test';
const owner=createHash('sha256').update('supabase-user:'+authId).digest('hex'),supabaseToken='test.'+Buffer.from(JSON.stringify({sub:authId,email})).toString('base64url')+'.signature';
const secret='whsec_test_only_secret',api=makeApi({BUCKET:bucket,STRIPE_SECRET_KEY:'sk_test_unitOnly',STRIPE_WEBHOOK_SECRET:secret,SUPABASE_URL:'https://abcdefghijklmnopqrst.supabase.co',SUPABASE_PUBLISHABLE_KEY:'sb_publishable_public_test_key_12345',AUTH_FETCH:async(_url,options)=>options.headers.Authorization==='Bearer '+supabaseToken?Response.json({id:authId,email,email_confirmed_at:'2026-11-20T00:00:00Z'}):new Response('',{status:401})});
const realFetch=globalThis.fetch;let checkoutForm,portalForm,stripeCalls=0,stripeIdempotency=[];
globalThis.fetch=async(url,options={})=>{
 stripeCalls++;
 if(String(url).endsWith('/checkout/sessions')){checkoutForm=new URLSearchParams(options.body);stripeIdempotency.push(options.headers['Idempotency-Key']);return Response.json({url:'https://checkout.stripe.com/c/test-only'});}
 if(String(url).endsWith('/billing_portal/sessions')){portalForm=new URLSearchParams(options.body);return Response.json({url:'https://billing.stripe.com/p/test-only'});}
 throw Error('Unexpected external URL in offline billing test.');
};
const request=({route,body,auth=true,origin='https://billing.test',method='POST',headers={}})=>api(new Request('https://billing.test'+route,{method,headers:{...(body?{'Content-Type':'application/json'}:{}),...(auth?{Authorization:'Bearer '+supabaseToken}:{}),...(origin?{Origin:origin}:{}),...headers},body:body?JSON.stringify(body):undefined}));
async function stripeEvent(event){
 const raw=JSON.stringify(event),timestamp=Math.floor(Date.now()/1000),key=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const digest=new Uint8Array(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(timestamp+'.'+raw))),sig=Array.from(digest).map(x=>x.toString(16).padStart(2,'0')).join('');
 // The API must receive exactly Stripe's signed raw JSON body.
 return api(new Request('https://billing.test/api/billing/stripe/webhook',{method:'POST',headers:{'Content-Type':'application/json','Stripe-Signature':`t=${timestamp},v1=${sig}`},body:raw}));
}
try{
 const unauth=await request({route:'/api/billing/checkout',auth:false,body:{planKey:'solo'}});assert.equal(unauth.status,401);
 const wrongOrigin=await request({route:'/api/billing/checkout',origin:'https://attacker.test',body:{planKey:'solo'}});assert.equal(wrongOrigin.status,403);
 const badPlan=await request({route:'/api/billing/checkout',body:{planKey:'free-unlimited'}});assert.equal(badPlan.status,400);
 const checkout=await request({route:'/api/billing/checkout',body:{planKey:'solo',returnTo:'/new?mode=platform'}});assert.equal(checkout.status,200);const checkoutIdempotency=stripeIdempotency.at(-1),checkoutExpiry=checkoutForm.get('expires_at');assert.equal(checkoutForm.get('line_items[0][price_data][currency]'),'usd');assert.equal(checkoutForm.get('line_items[0][price_data][unit_amount]'),'7900');assert.match(checkoutForm.get('success_url'),/returnTo=%2Fnew%3Fmode%3Dplatform/);assert.equal(checkoutForm.get('subscription_data[metadata][arkbot_owner]'),owner);assert.equal(checkoutForm.has('api_key'),false);assert.ok(Number(checkoutExpiry)>Math.floor(Date.now()/1000)+30*60);
 const retryCheckout=await request({route:'/api/billing/checkout',body:{planKey:'solo',returnTo:'/new?mode=platform'}});assert.equal(retryCheckout.status,200);assert.equal(stripeIdempotency.at(-1),checkoutIdempotency);assert.equal(checkoutForm.get('expires_at'),checkoutExpiry);
 const competingPlan=await request({route:'/api/billing/checkout',body:{planKey:'agency'}});assert.equal(competingPlan.status,409);
 const noPortal=await request({route:'/api/billing/portal',auth:false});assert.equal(noPortal.status,401);
 const paidCheckout={id:'evt_checkout_api',type:'checkout.session.completed',created:100,data:{object:{mode:'subscription',payment_status:'paid',customer:'cus_api123',subscription:'sub_api123',metadata:{arkbot_owner:owner,arkbot_plan:'solo'}}}};
 const checkoutWebhook=await stripeEvent(paidCheckout);assert.equal(checkoutWebhook.status,200);
 const periodEnd=Math.floor(Date.now()/1000)+30*86400,paidInvoice={id:'evt_invoice_api',type:'invoice.paid',created:101,data:{object:{billing_reason:'subscription_create',currency:'usd',amount_paid:7900,customer:'cus_api123',subscription:'sub_api123',parent:{subscription_details:{metadata:{arkbot_owner:owner,arkbot_plan:'solo'},subscription:'sub_api123'}},lines:{data:[{type:'subscription',period:{end:periodEnd}}]}}}};
 const freeInvoice={...paidInvoice,id:'evt_free_invoice_api',data:{object:{...paidInvoice.data.object,amount_paid:0}}};assert.equal((await stripeEvent(freeInvoice)).status,500);assert.equal((await readCredits(bucket,owner)).credits,0,'zero-value invoice must not grant credits');
 const invoiceWebhook=await stripeEvent(paidInvoice);assert.equal(invoiceWebhook.status,200);assert.equal((await readCredits(bucket,owner)).credits,400);assert.equal((await(await bucket.get('billing/accounts/'+owner+'.json')).json()).checkoutIntent,null);
 const replay=await stripeEvent(paidInvoice);assert.equal(replay.status,200);assert.equal((await readCredits(bucket,owner)).credits,400);
 const untrusted=await api(new Request('https://billing.test/api/billing/stripe/webhook',{method:'POST',headers:{'Content-Type':'application/json','Stripe-Signature':'t=1,v1='+'0'.repeat(64)},body:JSON.stringify(paidInvoice)}));assert.equal(untrusted.status,400);
 const status=await request({route:'/api/billing',method:'GET'});assert.equal(status.status,200);const account=await status.json();assert.equal(account.credits,400);assert.equal(account.status,'active');assert.equal(account.configured,true);
 const privateStatus=await request({route:'/api/billing',auth:false,method:'GET'});assert.equal((await privateStatus.json()).credits,0);
 const portal=await request({route:'/api/billing/portal'});assert.equal(portal.status,200);assert.equal(portalForm.get('customer'),'cus_api123');
 const duplicateSubscription=await request({route:'/api/billing/checkout',body:{planKey:'agency'}});assert.equal(duplicateSubscription.status,409);
 assert.equal(stripeCalls,3,'only checkout retries and portal creation may call Stripe');
 console.log('PASS: USD billing API auth/origin/plan gates, mocked Checkout and portal, signed raw webhooks, event replay, private per-account credit balance and Stripe-free webhook handling. No real Stripe or payment calls.');
}finally{globalThis.fetch=realFetch;await fs.rm(dir,{recursive:true,force:true});}
