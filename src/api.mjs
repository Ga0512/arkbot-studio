import {listObjects} from './storage-list.mjs';
import {validateScene} from '../worker/scene-schema.mjs';
import {applySceneConstraints,validCeilingHeight} from '../worker/scene-constraints.mjs';
import {sceneRevisionFiles} from './scene-revision.mjs';
import {englishSystemText,englishSavedError,demoTitles} from '../public/english.mjs';
import {agentApi} from './agent-api.mjs';
import {accountContext,accountRequired,betaAdministration,safeAccountReturn} from './accounts.mjs';
import {supabaseConfig,supabaseCookie,authMutationOriginAllowed} from './supabase-auth.mjs';
import {createCheckout,createPortal,handleStripeEvent,readCredits,releaseReservation,reserveCheckout,reserveCredits,settleCredits,verifyStripeSignature} from './billing.mjs';
import {estimateGenerationBudget as quoteGenerationBudget} from '../public/generation-pricing.mjs';
const encoder=new TextEncoder();
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}});
const random=()=>crypto.randomUUID();
const safeId=id=>/^[a-zA-Z0-9_-]{1,80}$/.test(id);
const demoAssetTypes=Object.freeze({'model.glb':'model/gltf-binary','preview.png':'image/png','reference.jpg':'image/jpeg','reference.png':'image/png','reference.ply':'application/octet-stream','cloud.splat':'application/octet-stream','cloud-mobile.splat':'application/octet-stream','conversion.json':'application/json; charset=utf-8','ply-alignment.json':'application/json; charset=utf-8'});
const demoInspectionAssets=new Set(['reference.ply','cloud.splat','cloud-mobile.splat','conversion.json','ply-alignment.json']);
const localDemoHost=url=>['127.0.0.1','localhost','[::1]'].includes(url.hostname);
const demoInspectionAllowed=(metadata,url)=>metadata?.publishable===true&&metadata?.showcaseApproved===true||metadata?.localOnly===true&&localDemoHost(url);
const hash=async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(value)))).map(n=>n.toString(16).padStart(2,'0')).join('');
const imageHash=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(n=>n.toString(16).padStart(2,'0')).join('');
const constant=(a,b)=>{a=encoder.encode(a||'');b=encoder.encode(b||'');let n=a.length^b.length;for(let i=0;i<Math.max(a.length,b.length);i++)n|=(a[i]||0)^(b[i]||0);return n===0;};
async function read(bucket,key){const object=await bucket.get(key);return object?{data:await object.json(),etag:object.etag}:null;}
async function write(bucket,key,data,etag){return bucket.put(key,JSON.stringify(data),{httpMetadata:{contentType:'application/json'},...(etag===null?{onlyIf:{etagDoesNotMatch:'*'}}:etag?{onlyIf:{etagMatches:etag}}:{})});}
async function limitedJson(request,max=200000){const text=await request.text();if(encoder.encode(text).length>max)throw Object.assign(Error('Request too large.'),{status:413});try{return JSON.parse(text);}catch{throw Object.assign(Error('Invalid JSON.'),{status:400});}}
function publicProject(project,owner=false,share=''){
  const query=(share?'?share='+encodeURIComponent(share)+'&':'?')+'v='+encodeURIComponent(project.assetRevision||project.revision||0);
  const presentation=project.presentation||{},visiblePresentation={agency:presentation.agency||'',propertyCode:presentation.propertyCode||'',brandColor:presentation.brandColor||'#90a37d',showContact:presentation.showContact===true,...(owner||presentation.showContact===true?{agent:presentation.agent||'',whatsapp:presentation.whatsapp||''}:{})};
  return {id:project.id,title:project.title,status:project.status,stage:englishSystemText(project.stage),createdAt:project.createdAt,updatedAt:project.updatedAt,provider:project.provider,model:project.model,sourceKind:project.sourceKind,notes:(project.notes||[]).map(englishSystemText),owner,
    error:englishSavedError(project.error,project.errorCode)||null,errorCode:project.errorCode||null,progress:project.progress||0,revision:project.revision||0,sceneRevision:project.assetRevision||null,
    scene:project.scene?{...project.scene,glb:`/api/projects/${project.id}/assets/model.glb${query}`,thumbnail:`/api/projects/${project.id}/assets/preview.png${query}`} : null,
    edits:project.edits||null,shareId:owner?project.shareId:null,presentation:visiblePresentation,published:project.published!==false&&Boolean(project.shareId),reconstructionMode:project.reconstructionMode||'faithful',
    ...(owner?{draftScene:project.draftScene||null,reviewApproved:project.reviewApproved===true,reviewBeforeBuild:project.reviewBeforeBuild===true,reconstructionMode:project.reconstructionMode||'faithful',ceilingHeight:project.ceilingHeight??null,phase:project.phase||'analyze'}:{}),
    references:owner?(project.references||[]).map(ref=>({...ref,url:`/api/projects/${project.id}/references/${ref.name}`})):[],
    depthMode:project.depthMode||'cloud',referenceMode:project.referenceMode||'single',generationEngine:project.generationEngine||'spec',qualityReview:owner?project.qualityReview||null:null,reviewAcceptance:owner?project.reviewAcceptance||null:null,usage:owner?project.usage:null};
}
export function makeApi(env){
  return async function api(request){
    const url=new URL(request.url),path=url.pathname,bucket=env.BUCKET;
    if(path==='/api/auth/config'&&request.method==='GET')return json(supabaseConfig(env,request.url));
    if(path==='/api/auth/logout'&&request.method==='POST'){
      if(!authMutationOriginAllowed(request))return json({error:'Origin not allowed.'},403);
      const response=json({signedOut:true});response.headers.append('Set-Cookie',supabaseCookie(request));return response;
    }
    if(!bucket)return json({error:'Storage is not configured yet.'},503);
    if(!['GET','HEAD'].includes(request.method)&&request.headers.get('Origin')&&request.headers.get('Origin')!==url.origin)return json({error:'Origin not allowed.'},403);
    if(['/api/billing/checkout','/api/billing/portal'].includes(path)&&request.method==='POST'&&!authMutationOriginAllowed(request))return json({error:'Origin not allowed.'},403);
    if(path==='/api/billing/stripe/webhook'&&request.method==='POST'){
      if(!env.STRIPE_WEBHOOK_SECRET)return json({error:'Stripe webhooks are not configured.'},503);
      const raw=await request.text();if(raw.length>2000000)return json({error:'Webhook payload too large.'},413);
      if(!await verifyStripeSignature(raw,request.headers.get('Stripe-Signature'),env.STRIPE_WEBHOOK_SECRET))return json({error:'Invalid Stripe signature.'},400);
      let event;try{event=JSON.parse(raw);await handleStripeEvent(bucket,event);}catch{return json({error:'Stripe event could not be applied.'},500);}return json({received:true});
    }
    const cookie=request.headers.get('Cookie')?.match(/(?:^|;\s*)rs_session=([a-f0-9-]{36})/)?.[1];
    const session=cookie||random(),cookieOwnerHash=await hash(session);let ownerHash=cookieOwnerHash,ownerHashes=new Set([cookieOwnerHash]),account;
    const respond=(data,status=200)=>{const response=json(data,status);if(!cookie)response.headers.append('Set-Cookie',`rs_session=${session}; HttpOnly; SameSite=Lax; Path=/; Max-Age=31536000${url.protocol==='https:'?'; Secure':''}`);if(path==='/api/auth/session'&&request.method==='POST'&&account?.authSetCookie)response.headers.append('Set-Cookie',account.authSetCookie);return response;};
    const workerAuth=()=>Boolean(env.WORKER_TOKEN)&&constant(request.headers.get('Authorization'),'Bearer '+env.WORKER_TOKEN);
    const ownerTest=()=>Boolean(env.OWNER_TEST_TOKEN)&&constant(request.headers.get('X-Owner-Test'),env.OWNER_TEST_TOKEN);
    async function project(id){if(!safeId(id))throw Object.assign(Error('Project not found.'),{status:404});const entry=await read(bucket,'projects/'+id+'.json');if(!entry)throw Object.assign(Error('Project not found.'),{status:404});return entry;}
    const owns=p=>ownerHashes.has(p.ownerHash);
    const canView=p=>owns(p)||(p.status==='completed'&&p.published!==false&&p.shareId&&url.searchParams.get('share')===p.shareId);
    try{
      if(path==='/api/auth/session'&&(request.method!=='POST'||!authMutationOriginAllowed(request)))return respond({error:'Origin not allowed.'},403);
      account=await accountContext({request,env,bucket,cookieOwnerHash,hash,serviceRequest:workerAuth()&&(path.startsWith('/api/worker/')||path.startsWith('/api/admin/'))});ownerHash=account.ownerHash;ownerHashes=account.ownerHashes;
      if(path==='/api/auth/session'){
        if(account.authConfig.provider!=='supabase'||!account.authConfig.configured)return respond({error:'Account sign-in is not configured yet.'},503);
        if(!/^Bearer /i.test(request.headers.get('Authorization')||'')||!account.authenticated)return respond({error:account.authUnavailable?'Account verification is temporarily unavailable. Please try again.':'Sign in again to verify your account.'},account.authUnavailable?503:401);
        return respond({authenticated:true,user:account.user});
      }
      if(path==='/api/account'&&request.method==='GET')return respond(await account.publicAccount((await read(bucket,'system/worker.json'))?.data));
      if(path==='/api/billing'&&request.method==='GET')return respond((await account.publicAccount((await read(bucket,'system/worker.json'))?.data)).billing);
      if(path==='/api/billing/checkout'&&request.method==='POST'){
        if(!account.authenticated||!account.user)return respond({error:'Sign in to start a subscription.'},401);
        if(!env.STRIPE_SECRET_KEY||!env.STRIPE_WEBHOOK_SECRET)return respond({error:'Subscriptions are not configured yet.'},503);
        const data=await limitedJson(request,2000),previous=await read(bucket,'billing/accounts/'+ownerHash+'.json'),intent=await reserveCheckout(bucket,{owner:ownerHash,planKey:data.planKey});return respond(await createCheckout({key:env.STRIPE_SECRET_KEY,origin:url.origin,owner:ownerHash,email:account.user.email,customerId:previous?.data?.customerId,planKey:data.planKey,returnTo:safeAccountReturn(data.returnTo||'/account'),idempotencyKey:intent.idempotencyKey,expiresAt:intent.expiresAt}));
      }
      if(path==='/api/billing/portal'&&request.method==='POST'){
        if(!account.authenticated)return respond({error:'Sign in to manage your subscription.'},401);
        if(!env.STRIPE_SECRET_KEY)return respond({error:'Subscription management is not configured yet.'},503);
        const current=await read(bucket,'billing/accounts/'+ownerHash+'.json');if(!current?.data?.customerId)return respond({error:'No Stripe subscription is linked to this account.'},404);
        return respond(await createPortal({key:env.STRIPE_SECRET_KEY,origin:url.origin,customerId:current.data.customerId}));
      }
      if(path==='/api/admin/beta')return betaAdministration({request,bucket,hash,authorized:workerAuth()&&ownerTest(),respond});
      if(path.includes('/agent')){const billing=await readCredits(bucket,ownerHash),response=await agentApi({request,url,path,bucket,ownerHash,ownerHashes,respond,project,owns,read,write,random,workerAuth,requirePublicAccount:account.requirePublicAccount,reservePlatform:account.reservePlatform,reservePaidCredits:account.reservePaidCredits,billing,stripeReady:Boolean(env.STRIPE_SECRET_KEY),authenticated:account.authenticated});if(response)return response;}
      if(path==='/api/config'){
        const worker=(await read(bucket,'system/worker.json'))?.data,beta=await account.beta(),billing=await readCredits(bucket,ownerHash),workerOnline=!!worker&&Date.now()-worker.lastSeen<90000,paidReady=Boolean(env.STRIPE_SECRET_KEY&&billing.status==='active'&&billing.credits>=200),platformReady=worker?.platform?.enabled===true&&workerOnline&&(beta.enabled||paidReady);
        return respond({accountRequired:accountRequired(env,request.url),authenticated:account.authenticated,workerOnline,publicKey:worker?.publicKey||null,workerEngines:worker?.engines||['spec'],localTest:ownerTest(),platform:{available:platformReady,dailyLimit:worker?.platform?.dailyLimit||0,userRemaining:beta.remaining,credits:billing.credits,reason:!workerOnline?'The 3D processor is offline.':worker?.platform?.enabled!==true?'ArkBot generation is not configured.':!platformReady?'Choose a credit plan or use your own API key.':''},providers:[{id:'openai',label:'OpenAI',models:[{id:'gpt-6-astra',label:'GPT-6 Astra'},{id:'gpt-6.1-sol',label:'GPT-6.1 Sol'}]},{id:'anthropic',label:'Anthropic',models:[{id:'claude-fable-5-2',label:'Claude Fable 5.2'},{id:'claude-opus-5-5',label:'Claude Opus 5.5'}]}]});
      }
      if(path==='/api/gallery'){
        const list=await listObjects(bucket,{prefix:'demos/',limit:100});const demos=[];
        for(const item of list.objects.filter(item=>item.key.endsWith('/metadata.json'))){const data=(await read(bucket,item.key))?.data;if(data?.ready&&(!data.localOnly||['127.0.0.1','localhost','[::1]'].includes(url.hostname)))demos.push({...data,title:demoTitles[data.id]||data.title});}
        return respond({demos:demos.sort((a,b)=>(a.order||0)-(b.order||0)),origin:url.origin});
      }
      if(path.startsWith('/api/demos/')&&request.method==='GET'){
        const parts=path.split('/'),[, , , id,name]=parts;if(parts.length!==5||!safeId(id)||!Object.hasOwn(demoAssetTypes,name))return respond({error:'File not found.'},404);
        const metadata=(await read(bucket,'demos/'+id+'/metadata.json'))?.data;if(metadata?.localOnly&&!localDemoHost(url)||demoInspectionAssets.has(name)&&!demoInspectionAllowed(metadata,url))return respond({error:'Example not found.'},404);
        const data=await bucket.get('demos/'+id+'/'+name);if(!data)return respond({error:'Example not found.'},404);
        return new Response(data.body,{headers:{'Content-Type':demoAssetTypes[name],'Cache-Control':metadata?.localOnly?'private, no-store':'public, max-age=3600','X-Content-Type-Options':'nosniff'}});
      }
      if(path==='/api/projects'&&request.method==='GET'){
        const projects=[],seen=new Set();for(const owner of ownerHashes){const list=await listObjects(bucket,{prefix:'owners/'+owner+'/',limit:100});
        for(const item of list.objects){const id=item.key.split('/').pop().replace('.json','');if(seen.has(id))continue;seen.add(id);const entry=await read(bucket,'projects/'+id+'.json');if(entry&&owns(entry.data))projects.push(publicProject(entry.data,true));}}
        return respond({projects:projects.sort((a,b)=>b.createdAt.localeCompare(a.createdAt))});
      }
      if(path==='/api/projects'&&request.method==='POST'){
        const quotaKey='limits/drafts/'+await hash(request.headers.get('CF-Connecting-IP')||session)+'/'+new Date().toISOString().slice(0,10)+'.json',quota=await read(bucket,quotaKey);
        if((quota?.data.count||0)>=20)return respond({error:'Daily limit for new projects reached.'},429);
        await write(bucket,quotaKey,{count:(quota?.data.count||0)+1},quota?.etag);
        const data=await limitedJson(request);
        const kind=['photos','floorplan','mixed'].includes(data.sourceKind)?data.sourceKind:'photos';
        const id=random(),record={id,ownerHash,title:String(data.title||'New space').slice(0,100),sourceKind:kind,status:'draft',stage:'Waiting for images',references:[],createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),revision:0};
        await write(bucket,'projects/'+id+'.json',record);await write(bucket,'owners/'+ownerHash+'/'+id+'.json',{id});return respond(publicProject(record,true),201);
      }
      let match=path.match(/^\/api\/projects\/([^/]+)(?:\/(.*))?$/);
      if(match){
        const {data:p,etag}=await project(match[1]),action=match[2]||'';
        if(!action&&request.method==='GET'){if(!canView(p))return respond({error:'This project is private.'},403);return respond(publicProject(p,owns(p),url.searchParams.get('share')||''));}
        if(action.startsWith('assets/')&&request.method==='GET'){
          if(!canView(p))return respond({error:'Private project.'},403);const name=action.slice(7);if(!['model.glb','preview.png','scene.blend'].includes(name))return respond({error:'File not found.'},404);
          const data=await bucket.get('results/'+p.id+'/'+(p.assetRevision?'versions/'+p.assetRevision+'/':'')+name);if(!data)return respond({error:'File unavailable.'},404);
          return new Response(data.body,{headers:{'Content-Type':name.endsWith('.glb')?'model/gltf-binary':name.endsWith('.png')?'image/png':'application/octet-stream','Cache-Control':'private, max-age=60','X-Content-Type-Options':'nosniff'}});
        }
        if(!owns(p))return respond({error:'Sign in with the account that owns this space. For an older browser-only space, open it in the original browser and sign in there first.',code:'PROJECT_SESSION_MISMATCH'},403);
        if(action==='presentation'&&request.method==='PUT'){
          const data=await limitedJson(request,10000),presentation={};
          for(const key of ['agency','agent','propertyCode']){if(data[key]!==undefined&&(typeof data[key]!=='string'||data[key].length>100))return respond({error:'Invalid presentation.'},400);presentation[key]=(data[key]||'').trim();}
          if(data.whatsapp!==undefined&&(typeof data.whatsapp!=='string'||data.whatsapp!==''&&!/^\d{8,15}$/.test(data.whatsapp)))return respond({error:'WhatsApp must contain 8 to 15 digits, including the country code.'},400);
          if(data.brandColor!==undefined&&(typeof data.brandColor!=='string'||!/^#[a-fA-F0-9]{6}$/.test(data.brandColor)))return respond({error:'Invalid brand color.'},400);
          if(data.showContact!==undefined&&typeof data.showContact!=='boolean')return respond({error:'Choose whether to display contact details.'},400);
          presentation.whatsapp=data.whatsapp||'';presentation.brandColor=data.brandColor||'#90a37d';presentation.showContact=data.showContact===true;p.presentation=presentation;p.updatedAt=new Date().toISOString();
          if(!await write(bucket,'projects/'+p.id+'.json',p,etag))return respond({error:'The project changed. Reload before saving.'},409);return respond(publicProject(p,true));
        }
        if(action==='layout'&&['GET','PUT'].includes(request.method)){
          if(!['draft','awaiting_review','failed'].includes(p.status))return respond({error:'The floor plan can only be reviewed before building.'},409);
          if(request.method==='GET')return respond({draftScene:p.draftScene||null,reviewApproved:p.reviewApproved===true,reconstructionMode:p.reconstructionMode||'faithful',ceilingHeight:p.ceilingHeight??null});
          const data=await limitedJson(request,2*1024*1024);let scene;try{scene=validateScene(structuredClone(data.draftScene??data.scene));}catch{return respond({error:'Invalid floor plan.'},400);}
          p.draftScene=scene;p.reviewApproved=false;p.status='awaiting_review';p.stage='Review and approve the floor plan';p.progress=25;p.updatedAt=new Date().toISOString();
          if(!await write(bucket,'projects/'+p.id+'.json',p,etag))return respond({error:'The floor plan changed. Reload before saving.'},409);return respond(publicProject(p,true));
        }
        if(action==='approve-layout'&&request.method==='POST'){
          if(p.status!=='awaiting_review')return respond({error:'This floor plan is not awaiting approval.'},409);
          const data=request.body?await limitedJson(request,2*1024*1024):{};let scene;try{scene=validateScene(structuredClone(data.draftScene??data.scene??p.draftScene));}catch{return respond({error:'Review a valid floor plan before approval.'},400);}
          if(!p.provider||!p.references?.length)return respond({error:'Analyze the references before approving the floor plan.'},409);
          if(p.provider!=='codex-pro'&&!p.keyBox)return respond({error:'Reconnect your API key to continue building.'},400);
          p.draftScene=scene;p.reviewApproved=true;p.phase='build';p.status='queued';p.stage='Floor plan approved; awaiting build';p.progress=30;p.error=null;delete p.errorCode;p.updatedAt=new Date().toISOString();
          if(!await write(bucket,'projects/'+p.id+'.json',p,etag))return respond({error:'A planta mudou. Atualize antes de aprovar.'},409);
          await write(bucket,'queue/'+p.id+'.json',{id:p.id,createdAt:new Date().toISOString()});return respond(publicProject(p,true),202);
        }
        if(action==='accept-candidate'&&request.method==='POST'){
          if(p.status!=='needs_review'||!p.scene||!await bucket.head('results/'+p.id+'/model.glb'))return respond({error:'No reviewable candidate is available.'},409);
          p.status='completed';p.stage='Space accepted by owner';p.error=null;delete p.errorCode;p.reviewAcceptance={source:'owner',acceptedAt:new Date().toISOString(),automatedStatus:p.qualityReview?.status||'needs_revision'};p.updatedAt=new Date().toISOString();
          if(!await write(bucket,'projects/'+p.id+'.json',p,etag))return respond({error:'The project changed. Reload before accepting.'},409);return respond(publicProject(p,true));
        }
        if(action==='visibility'&&request.method==='POST'){
          const data=await limitedJson(request,1000);if(typeof data.published!=='boolean')return respond({error:'Invalid visibility.'},400);
          if(data.published&&p.status!=='completed')return respond({error:'Complete generation before publishing.'},409);
          const previousShare=p.shareId;p.published=data.published;p.updatedAt=new Date().toISOString();
          if(data.published)p.shareId??=random();
          if(!await write(bucket,'projects/'+p.id+'.json',p,etag))return respond({error:'The project changed. Try again.'},409);
          if(data.published)await write(bucket,'shares/'+p.shareId+'.json',{projectId:p.id});else if(previousShare)await bucket.delete('shares/'+previousShare+'.json');
          return respond({...publicProject(p,true),sharing:data.published?{shareId:p.shareId,url:url.origin+'/v/'+p.shareId,embed:url.origin+'/embed/'+p.shareId}:null});
        }
        if(!action&&request.method==='DELETE'){
          if(p.status==='processing')return respond({error:'Wait for generation to finish before deleting.'},409);
          for(const item of(await listObjects(bucket,{prefix:'agent-project/'+p.id+'/',limit:1000})).objects){const editId=item.key.split('/').pop().replace('.json','');for(const file of(await listObjects(bucket,{prefix:'agent-files/'+editId+'/',limit:1000})).objects)await bucket.delete(file.key);await bucket.delete('agent-jobs/'+editId+'.json');await bucket.delete('agent-queue/'+editId+'.json');await bucket.delete(item.key);const active=await read(bucket,'agent-active/'+ownerHash+'.json');if(active?.data.id===editId)await write(bucket,'agent-active/'+ownerHash+'.json',{id:editId,until:0},active.etag);}
          for(const prefix of ['references/'+p.id+'/','results/'+p.id+'/']){const files=await listObjects(bucket,{prefix,limit:1000});for(const file of files.objects)await bucket.delete(file.key);}
          if(p.shareId)await bucket.delete('shares/'+p.shareId+'.json');
          await bucket.delete('queue/'+p.id+'.json');await bucket.delete('owners/'+ownerHash+'/'+p.id+'.json');await bucket.delete('projects/'+p.id+'.json');return respond({deleted:true});
        }
        if(action.startsWith('references/')&&request.method==='GET'){
          const name=action.slice(11);if(!p.references.some(r=>r.name===name))return respond({error:'Image not found.'},404);const file=await bucket.get('references/'+p.id+'/'+name);return file?new Response(file.body,{headers:{'Content-Type':file.httpMetadata?.contentType||'image/jpeg','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}}):respond({error:'Image not found.'},404);
        }
        if(action==='references'&&request.method==='POST'){
          const origin=url.searchParams.get('origin')||'uploaded',generated=origin==='generated';
          if(!['uploaded','generated'].includes(origin))return respond({error:'Invalid reference origin.'},400);
          if(generated&&!ownerTest())return respond({error:'Pro auxiliary views are available in the local test.'},403);
          if(p.status!=='draft'||p.references.filter(r=>(r.origin==='generated')===generated).length>=(generated?4:6))return respond({error:generated?'Use up to four auxiliary views.':'Upload up to six images before generating.'},400);
          const sourceSha256=url.searchParams.get('sourceSha256'),generationId=url.searchParams.get('generationId')||'';
          if(generated&&(!/^[a-f0-9]{64}$/.test(sourceSha256||'')||!p.references.some(r=>r.origin!=='generated'&&r.kind==='photo'&&r.sha256===sourceSha256)||!generationId||generationId.length>200))return respond({error:'The auxiliary view must be linked to an original photo in this project.'},400);
          const mime=request.headers.get('Content-Type')?.split(';')[0],ext={'image/jpeg':'jpg','image/png':'png','image/webp':'webp'}[mime];if(!ext)return respond({error:'Use JPG, PNG or WebP.'},400);
          const bytes=await request.arrayBuffer();if(bytes.byteLength>10*1024*1024||bytes.byteLength<24)return respond({error:'Invalid image or larger than 10 MB.'},400);
          const magic=new Uint8Array(bytes);if(ext==='jpg'&&!(magic[0]===255&&magic[1]===216)||ext==='png'&&!(magic[0]===137&&magic[1]===80)||ext==='webp'&&new TextDecoder().decode(bytes.slice(8,12))!=='WEBP')return respond({error:'Invalid image content.'},400);
          const room=url.searchParams.get('room')||'';if(room.length>60)return respond({error:'Room names must be up to 60 characters.'},400);
          const name=random()+'.'+ext;await bucket.put('references/'+p.id+'/'+name,bytes,{httpMetadata:{contentType:mime}});p.references.push({name,mime,kind:!generated&&url.searchParams.get('kind')==='floorplan'?'floorplan':'photo',room:room.trim(),origin,sha256:await imageHash(bytes),...(generated?{hypothetical:true,sourceSha256,generationId}:{})});
          if(!await write(bucket,'projects/'+p.id+'.json',p,etag)){await bucket.delete('references/'+p.id+'/'+name);return respond({error:'Upload one image at a time.'},409);}return respond(publicProject(p,true),201);
        }
        if(action==='generate'&&request.method==='POST'){
          if(p.status!=='draft'&&p.status!=='failed')return respond({error:'This project is already queued or completed.'},409);
          if(!p.references.length)return respond({error:'Add at least one image.'},400);
          const data=await limitedJson(request),pro=data.provider==='codex-pro',platform=data.provider==='platform';if(!pro)account.requirePublicAccount();
          const qualityTier=data.qualityTier??'high';if(!['low','medium','high'].includes(qualityTier))return respond({error:'Choose low, medium or high refinement.'},400);
          const referenceMode=data.referenceMode??p.referenceMode??'single',depthMode=data.depthMode??p.depthMode??'cloud';if(!['cloud','photo-only'].includes(depthMode))return respond({error:'Choose cloud depth or photo-only reconstruction.'},400);
          if(!['single','assisted'].includes(referenceMode))return respond({error:'Invalid reference mode.'},400);
          if(referenceMode==='assisted'&&(!pro||p.references.filter(r=>r.origin==='generated').length!==4))return respond({error:'Review four auxiliary views in the Pro test, or use only your photos.'},400);
          const generationEngine=data.generationEngine??p.generationEngine??'spec';
          if(!['spec','blender-mcp'].includes(generationEngine)||generationEngine==='blender-mcp'&&!['codex-pro','openai','platform'].includes(data.provider))return respond({error:'Blender MCP requires GPT-6 Astra with Pro, your OpenAI key or ArkBot credits.'},400);
          if(generationEngine==='blender-mcp'&&data.model!=='gpt-6-astra')return respond({error:'Blender MCP requires GPT-6 Astra.'},400);
          if(data.reviewBeforeBuild!==undefined&&typeof data.reviewBeforeBuild!=='boolean')return respond({error:'Invalid review option.'},400);
          if(data.reconstructionMode!==undefined&&!['faithful','proposal'].includes(data.reconstructionMode))return respond({error:'Invalid reconstruction mode.'},400);
          if(data.ceilingHeight!==undefined&&data.ceilingHeight!==null&&!validCeilingHeight(data.ceilingHeight))return respond({error:'Ceiling height must be between 1.8 and 8 meters.'},400);
          if(pro&&!ownerTest())return respond({error:'Subscription testing is available only through the local owner connector.'},403);
          if(!pro&&!['openai','anthropic','platform'].includes(data.provider))return respond({error:'Choose your API key or ArkBot generation.'},400);
          if(!pro&&!platform&&(!data.keyBox||!['wrappedKey','iv','ciphertext'].every(k=>typeof data.keyBox[k]==='string'&&data.keyBox[k].length<4096)))return respond({error:'Connect your API key to generate.'},400);
          if(platform&&(generationEngine!=='blender-mcp'||data.keyBox))return respond({error:'ArkBot generation uses its configured processor key.'},400);
          const worker=(await read(bucket,'system/worker.json'))?.data;if(!worker||Date.now()-worker.lastSeen>90000)return respond({error:'The 3D processor is offline. You can explore the examples while it reconnects.'},503);
          const requiredEngine=generationEngine==='blender-mcp'&&!pro?'blender-mcp-api':generationEngine;
          if(Array.isArray(worker.engines)&&!worker.engines.includes(requiredEngine))return respond({error:'The processor for this generation mode is offline.'},503);
          if(platform&&worker.platform?.enabled!==true)return respond({error:'ArkBot-funded generation is not available yet. Use your OpenAI API key or the private local Pro test.'},503);if(platform&&!account.authenticated)return respond({error:'Sign in to choose a credit plan and generate with ArkBot.'},401);
          const ip=await hash(request.headers.get('CF-Connecting-IP')||session),rateKey='limits/'+ip+'/'+new Date().toISOString().slice(0,13)+'.json';
          const limit=await read(bucket,rateKey);if((limit?.data.count||0)>=6)return respond({error:'Limit of six generations per hour reached. Try again later.'},429);
          await write(bucket,rateKey,{count:(limit?.data.count||0)+1},limit?.etag);
          const allowed={openai:['gpt-6-astra','gpt-6.1-sol'],anthropic:['claude-fable-5-2','claude-opus-5-5'],'codex-pro':['gpt-6-astra'],platform:['gpt-6-astra']};if(!allowed[data.provider].includes(data.model))return respond({error:'Model unavailable.'},400);
          const references=p.references.filter(ref=>referenceMode==='assisted'||ref.origin!=='generated'),quote=quoteGenerationBudget({quality:qualityTier,photoCount:references.filter(ref=>ref.kind!=='floorplan').length,floorPlanCount:references.filter(ref=>ref.kind==='floorplan').length,roomCount:Math.max(1,new Set(references.map(ref=>String(ref.room||'').trim()).filter(Boolean)).size)});let creditReservation=null;if(platform){const current=await readCredits(bucket,ownerHash),paidSubscription=Boolean(env.STRIPE_SECRET_KEY&&current.planKey&&current.periodEnd*1000>Date.now());if(paidSubscription){if(current.status!=='active')return respond({error:'Your subscription is not active. Update its payment method or choose another plan before generating.'},402);
            const reserved=await reserveCredits(bucket,{owner:ownerHash,id:p.id,kind:'generation',maxUsd:quote.reservationUsd});creditReservation={id:p.id,credits:reserved.creditsReserved,maxUsd:quote.budgetUsd,reservationUsd:quote.reservationUsd,quote};
          }else await account.reservePlatform(Math.min(1000,Math.max(0,Number(worker.platform.dailyLimit)||0)));}
          p.depthMode=depthMode;p.referenceMode=referenceMode;p.qualityTier=qualityTier;p.generationTokenBudgetUsd=pro?null:quote.budgetUsd;p.billingReservation=creditReservation;p.usage=[];delete p.billingSettlement;p.generationEngine=generationEngine;p.provider=data.provider;p.model=data.model;p.status='queued';p.phase='analyze';p.reviewBeforeBuild=generationEngine==='blender-mcp'?false:data.reviewBeforeBuild??false;p.reconstructionMode=data.reconstructionMode??p.reconstructionMode??'faithful';p.ceilingHeight=data.ceilingHeight??p.ceilingHeight??null;p.reviewApproved=false;delete p.draftScene;p.stage='Queued for reconstruction';p.progress=5;p.updatedAt=new Date().toISOString();p.error=null;delete p.errorCode;p.keyBox=pro||platform?null:data.keyBox;p.referenceMeasure=String(data.referenceMeasure??p.referenceMeasure??'').slice(0,500);
          if(!await write(bucket,'projects/'+p.id+'.json',p,etag)){if(creditReservation)await releaseReservation(bucket,{owner:ownerHash,id:p.id});return respond({error:'Request already received.'},409);}
          await write(bucket,'queue/'+p.id+'.json',{id:p.id,createdAt:p.createdAt});return respond(publicProject(p,true),202);
        }
        if(action==='scene'&&request.method==='PUT'){
          if(p.status!=='completed')return respond({error:'Wait for generation to finish.'},409);
          if(Number(request.headers.get('Content-Length')||0)>66*1024*1024)return respond({error:'Files too large.'},413);
          let form,metadata,files;try{form=await request.formData();const raw=form.get('metadata');if(typeof raw!=='string'||raw.length>1000)throw Error('Invalid metadata.');metadata=JSON.parse(raw);if((metadata.expectedSceneRevision||null)!==(p.assetRevision||null))return respond({error:'The scene changed in another edit. Reload before saving.'},409);files=await sceneRevisionFiles(form);}catch(error){return respond({error:error.message||'Invalid files.'},400);}
          const revision=random(),prefix='results/'+p.id+'/versions/'+revision+'/';
          for(const file of files)await bucket.put(prefix+file.name,file.bytes,{httpMetadata:{contentType:file.type}});
          if(!files.some(f=>f.name==='preview.png')){const previous=await bucket.get('results/'+p.id+'/'+(p.assetRevision?'versions/'+p.assetRevision+'/':'')+'preview.png');if(previous)await bucket.put(prefix+'preview.png',previous.body,{httpMetadata:{contentType:'image/png'}});}
          p.assetRevision=revision;p.edits=null;p.revision++;p.updatedAt=new Date().toISOString();
          if(!await write(bucket,'projects/'+p.id+'.json',p,etag)){for(const file of ['model.glb','preview.png','scene.blend'])await bucket.delete(prefix+file);return respond({error:'The project changed while saving. Try again.'},409);}
          return respond({saved:true,sceneRevision:revision,revision:p.revision});
        }
        if(action==='edits'&&request.method==='PUT'){
          if(p.status!=='completed')return respond({error:'Wait for generation.'},409);const data=await limitedJson(request,300000);if(!Array.isArray(data.objects)||data.objects.length>500)return respond({error:'Invalid edits.'},400);
          const vector=(v,min,max)=>Array.isArray(v)&&v.length===3&&v.every(n=>Number.isFinite(n)&&n>=min&&n<=max);
          // A semantic group can contain hundreds of meshes (flowers, slats, fabric).
          // Bound the complete request above, while accepting those generated groups.
          for(const edit of data.objects){if(typeof edit.name!=='string'||edit.name.length>200||!vector(edit.position,-1000,1000)||!vector(edit.rotation,-100,100)||!vector(edit.scale,.01,50)||typeof edit.visible!=='boolean'||!Array.isArray(edit.colors)||edit.colors.length>2000)return respond({error:'Invalid edits.'},400);for(const item of edit.colors)if(typeof item.name!=='string'||item.name.length>200||!Array.isArray(item.colors)||item.colors.length>40||item.colors.some(c=>c!==null&&!/^[a-fA-F0-9]{6}$/.test(c)))return respond({error:'Invalid colors.'},400);}
          p.edits=data;p.revision++;p.updatedAt=new Date().toISOString();if(!await write(bucket,'projects/'+p.id+'.json',p,etag))return respond({error:'The project changed. Reload before saving.'},409);return respond({saved:true,revision:p.revision});
        }
        if(action==='share'&&request.method==='POST'){
          if(p.status!=='completed')return respond({error:'Complete generation before sharing.'},409);if(!p.shareId){p.shareId=random();p.published=true;}if(!await write(bucket,'projects/'+p.id+'.json',p,etag))return respond({error:'The project changed. Try sharing again.'},409);if(p.published!==false)await write(bucket,'shares/'+p.shareId+'.json',{projectId:p.id});return respond({shareId:p.shareId,published:p.published!==false,url:url.origin+'/v/'+p.shareId,embed:url.origin+'/embed/'+p.shareId});
        }
        return respond({error:'Operation unavailable.'},404);
      }
      match=path.match(/^\/api\/shares\/([^/]+)$/);if(match){if(!safeId(match[1]))return respond({error:'Invalid link.'},404);const share=(await read(bucket,'shares/'+match[1]+'.json'))?.data;if(!share)return respond({error:'Link not found.'},404);const p=(await project(share.projectId)).data;if(p.shareId!==match[1]||p.published===false||p.status!=='completed')return respond({error:'Link not found.'},404);return respond({...publicProject(p,false,match[1]),sharing:{shareId:match[1],url:url.origin+'/v/'+match[1],embed:url.origin+'/embed/'+match[1]}});}
      if(path.startsWith('/api/worker/')||path.startsWith('/api/admin/')){
        if(!workerAuth())return respond({error:'Unauthorized.'},401);
        if(path==='/api/worker/heartbeat'&&request.method==='POST'){
          const data=await limitedJson(request);if(typeof data.publicKey!=='string'||data.publicKey.length>3000)return respond({error:'Invalid public key.'},400);await write(bucket,'system/worker.json',{lastSeen:Date.now(),publicKey:data.publicKey,id:String(data.id||'worker').slice(0,80),engines:Array.isArray(data.engines)?[...new Set(data.engines.filter(engine=>['spec','blender-mcp','blender-mcp-api'].includes(engine)))]:['spec'],platform:{enabled:data.platform?.enabled===true&&Number.isInteger(data.platform?.dailyLimit)&&data.platform.dailyLimit>0,dailyLimit:Number.isInteger(data.platform?.dailyLimit)?Math.max(0,Math.min(1000,data.platform.dailyLimit)):0}});return respond({ok:true});
        }
        match=path.match(/^\/api\/worker\/jobs\/([^/]+)\/repair$/);
        if(match&&['GET','POST'].includes(request.method)){
          // Explicit local operator repair: both independent private capabilities
          // are required. Public owners/visitors and the worker token alone cannot use it.
          if(!ownerTest())return respond({error:'Repairs are available only through the private local processor.'},403);
          const {data:p,etag}=await project(match[1]);
          if(p.status!=='completed'||p.provider!=='codex-pro'||p.generationEngine!=='blender-mcp')return respond({error:'This space is unavailable for local repair.'},409);
          const previousPrefix='results/'+p.id+'/'+(p.assetRevision?'versions/'+p.assetRevision+'/':'');
          const previous=await bucket.get(previousPrefix+'model.glb');if(!previous)return respond({error:'Current model not found.'},409);
          const baselineSha256=await imageHash(await previous.arrayBuffer());
          if(request.method==='GET')return respond({id:p.id,sceneRevision:p.assetRevision||null,revision:p.revision||0,baselineSha256,hasSavedEdits:!!p.edits?.objects?.length});
          if(p.edits?.objects?.length)return respond({error:'The scene has saved edits that must be incorporated into the repair.'},409);
          if(Number(request.headers.get('Content-Length')||0)>66*1024*1024)return respond({error:'Files too large.'},413);
          let metadata,files;try{const form=await request.formData(),raw=form.get('metadata');if(typeof raw!=='string'||raw.length>3000)throw Error('Invalid metadata.');metadata=JSON.parse(raw);
            if((metadata.expectedSceneRevision||null)!==(p.assetRevision||null)||metadata.expectedRevision!==(p.revision||0)||metadata.baselineSha256!==baselineSha256)return respond({error:'The scene changed. The repair was not applied.'},409);
            if(!Array.isArray(metadata.notes)||metadata.notes.length>10||metadata.notes.some(n=>typeof n!=='string'||n.length>500))throw Error('Invalid repair notes.');
            files=await sceneRevisionFiles(form);
          }catch(error){return respond({error:error.message||'Invalid repair.'},400);}
          if(!files.some(f=>f.name==='preview.png')||!files.some(f=>f.name==='scene.blend'))return respond({error:'Include the repair preview and Blender file.'},400);
          const revision=random(),prefix='results/'+p.id+'/versions/'+revision+'/';for(const file of files)await bucket.put(prefix+file.name,file.bytes,{httpMetadata:{contentType:file.type}});
          p.assetRevision=revision;p.revision=(p.revision||0)+1;p.notes=metadata.notes;p.edits=null;p.updatedAt=new Date().toISOString();
          if(!await write(bucket,'projects/'+p.id+'.json',p,etag)){for(const file of files)await bucket.delete(prefix+file.name);return respond({error:'The scene changed during repair. The previous version was preserved.'},409);}
          return respond({saved:true,sceneRevision:revision,revision:p.revision});
        }
        if(path==='/api/worker/claim'&&request.method==='POST'){
          const list=await listObjects(bucket,{prefix:'queue/',limit:100});for(const item of list.objects){const id=item.key.split('/').pop().replace('.json',''),entry=await read(bucket,'projects/'+id+'.json');if(!entry)continue;const p=entry.data;
            if(p.status==='processing'){if(p.leaseUntil>Date.now())continue;p.status='failed';p.error='The processor disconnected. Generation will not be repeated automatically to avoid another charge.';if(p.billingReservation){p.billingSettlement=await settleCredits(bucket,{owner:p.ownerHash,id:p.id,usage:(Array.isArray(p.usage)?p.usage.at(-1):p.usage)});delete p.billingReservation;}delete p.keyBox;delete p.lease;delete p.leaseUntil;if(await write(bucket,'projects/'+id+'.json',p,entry.etag))await bucket.delete(item.key);continue;}
            if(p.status!=='queued'){await bucket.delete(item.key);continue;}
            p.status='processing';p.lease=random();p.leaseUntil=Date.now()+20*60*1000;p.stage=p.phase==='build'?'Building the approved floor plan':'Analyzing your images';p.progress=p.phase==='build'?32:12;
            if(await write(bucket,'projects/'+id+'.json',p,entry.etag))return respond({job:{id:p.id,lease:p.lease,provider:p.provider,model:p.model,keyBox:p.keyBox,sourceKind:p.sourceKind,depthMode:p.depthMode||'cloud',referenceMeasure:p.referenceMeasure,referenceMode:p.referenceMode||'single',qualityTier:p.qualityTier||'high',tokenBudgetUsd:p.generationTokenBudgetUsd??null,billingReservation:p.billingReservation||null,generationEngine:p.generationEngine||'spec',references:p.references.filter(r=>p.referenceMode==='assisted'||r.origin!=='generated'),phase:p.phase||'analyze',draftScene:p.phase==='build'?p.draftScene:undefined,reviewApproved:p.reviewApproved===true,reviewBeforeBuild:p.reviewBeforeBuild===true,reconstructionMode:p.reconstructionMode||'faithful',ceilingHeight:p.ceilingHeight??null,usage:p.usage||[]}});
          }return respond({job:null});
        }
        match=path.match(/^\/api\/worker\/jobs\/([^/]+)\/recover$/);
        if(match&&request.method==='POST'){
          const {data:p,etag}=await project(match[1]),data=await limitedJson(request,10000);
          if(p.provider!=='codex-pro'||p.generationEngine!=='blender-mcp'||!(p.status==='failed'||p.status==='processing'&&p.phase==='recover'))return respond({error:'This project is not available for file recovery.'},409);
          if(!Array.isArray(data.references)||data.references.length!==p.references.length||!p.references.every(ref=>data.references.some(saved=>saved.name===ref.name&&saved.sha256===ref.sha256)))return respond({error:'The files do not match this project references.'},409);
          p.status='processing';p.phase='recover';p.lease=random();p.leaseUntil=Date.now()+20*60*1000;p.stage='Recovering completed 3D files';p.progress=94;p.updatedAt=new Date().toISOString();
          if(!await write(bucket,'projects/'+p.id+'.json',p,etag))return respond({error:'The project changed during recovery.'},409);
          return respond({id:p.id,lease:p.lease});
        }
        match=path.match(/^\/api\/worker\/jobs\/([^/]+)\/(references\/[^/]+|assets\/[^/]+|update)$/);
        if(match){const {data:p,etag}=await project(match[1]);if(p.status!=='processing'||!p.lease||!constant(request.headers.get('X-Job-Lease'),p.lease))return respond({error:'Invalid lease.'},409);
          const action=match[2];
          if(action.startsWith('references/')&&request.method==='GET'){const name=action.slice(11);if(!p.references.some(r=>r.name===name))return respond({error:'Invalid image.'},404);const file=await bucket.get('references/'+p.id+'/'+name);return new Response(file.body,{headers:{'Content-Type':file.httpMetadata?.contentType||'image/jpeg'}});}
          if(action.startsWith('assets/')&&request.method==='PUT'){const name=action.slice(7);if(!['model.glb','preview.png','scene.blend'].includes(name))return respond({error:'Invalid file.'},400);if(Number(request.headers.get('Content-Length')||0)>80*1024*1024)return respond({error:'Arquivo muito grande.'},413);await bucket.put('results/'+p.id+'/'+name,request.body,{httpMetadata:{contentType:request.headers.get('Content-Type')||'application/octet-stream'}});return respond({ok:true});}
          if(action==='update'&&request.method==='POST'){
            const data=await limitedJson(request,2*1024*1024);if(data.usage!==undefined)p.usage=data.usage;
            p.stage=String(data.stage||p.stage).slice(0,160);p.progress=Math.max(0,Math.min(100,Number(data.progress)||p.progress));p.leaseUntil=Date.now()+20*60*1000;p.updatedAt=new Date().toISOString();let dequeue=false;
            if(data.status==='awaiting_review'){
              if(!p.reviewBeforeBuild||p.reviewApproved)return respond({error:'This project is not in the review stage.'},409);
              try{p.draftScene=applySceneConstraints(validateScene(data.draftScene),{ceilingHeight:p.ceilingHeight});}catch{return respond({error:'Invalid floor plan.'},400);}
              p.status='awaiting_review';p.phase='review';p.reviewApproved=false;p.stage='Review and approve the floor plan';p.progress=25;p.usage=data.usage||[];p.notes=(p.draftScene.notes||[]).slice(0,10);delete p.lease;delete p.leaseUntil;dequeue=true;
            }else if(['completed','needs_review'].includes(data.status)){if(!await bucket.head('results/'+p.id+'/model.glb'))return respond({error:'Model not uploaded.'},409);p.status=data.status;p.error=null;delete p.errorCode;p.progress=100;p.stage=data.status==='needs_review'?'Your scene is ready for review':'Space ready';if(data.status==='needs_review'){p.published=false;p.qualityReview={status:'needs_revision',summary:String(data.qualityReview?.summary||'Compare the candidate with your original references.').slice(0,1500)};}p.scene=data.scene||{};p.usage=data.usage||null;p.notes=(data.notes||[]).slice(0,10);if(p.billingReservation){p.billingSettlement=await settleCredits(bucket,{owner:p.ownerHash,id:p.id,usage:(Array.isArray(data.usage)?data.usage.at(-1):data.usage)|| (Array.isArray(p.usage)?p.usage.at(-1):p.usage)});delete p.billingReservation;}delete p.keyBox;delete p.lease;delete p.leaseUntil;dequeue=true;}
            else if(data.status==='failed'){p.status='failed';p.error=String(data.error||'Could not reconstruct this space.').slice(0,400);p.errorCode=/^[A-Z_]{1,60}$/.test(data.errorCode||'')?data.errorCode:'GENERATION_FAILED';p.usage=data.usage||p.usage;if(p.billingReservation){p.billingSettlement=await settleCredits(bucket,{owner:p.ownerHash,id:p.id,usage:(Array.isArray(data.usage)?data.usage.at(-1):data.usage)|| (Array.isArray(p.usage)?p.usage.at(-1):p.usage)});delete p.billingReservation;}delete p.keyBox;delete p.lease;delete p.leaseUntil;dequeue=true;}
            if(!await write(bucket,'projects/'+p.id+'.json',p,etag))return respond({error:'The project changed. The update was not applied.'},409);
            if(dequeue)await bucket.delete('queue/'+p.id+'.json');return respond({ok:true});
          }
        }
        match=path.match(/^\/api\/admin\/demos\/([^/]+)\/([^/]+)$/);
        if(match&&request.method==='PUT'&&safeId(match[1])){
          if(match[2]==='metadata.json'){
            const data=await limitedJson(request);if(!data||typeof data!=='object'||Array.isArray(data))return respond({error:'Invalid example metadata.'},400);let referenceName='reference.jpg';
            if(data.reference){let reference;try{reference=new URL(data.reference,url.origin);}catch{return respond({error:'Invalid example reference.'},400);}const prefix='/api/demos/'+match[1]+'/';if(reference.origin!==url.origin||reference.pathname!==prefix+'reference.jpg'&&reference.pathname!==prefix+'reference.png')return respond({error:'Use the original photograph uploaded for this example.'},400);referenceName=reference.pathname.slice(prefix.length);}
            if(data.inspection&&!demoInspectionAllowed(data,url))return respond({error:'Approve this example before publishing inspection assets.'},409);
            for(const name of ['model.glb','preview.png',referenceName])if(!await bucket.head('demos/'+match[1]+'/'+name))return respond({error:'Upload all files before the metadata.'},409);
            return respond({ok:!!await write(bucket,'demos/'+match[1]+'/metadata.json',{...data,id:match[1],ready:true})});
          }
          if(!Object.hasOwn(demoAssetTypes,match[2]))return respond({error:'Invalid file.'},400);
          const metadata=(await read(bucket,'demos/'+match[1]+'/metadata.json'))?.data;
          if(demoInspectionAssets.has(match[2])&&!demoInspectionAllowed(metadata,url))return respond({error:'Approve this example before uploading inspection assets.'},409);
          await bucket.put('demos/'+match[1]+'/'+match[2],request.body,{httpMetadata:{contentType:demoAssetTypes[match[2]]}});return respond({ok:true});
        }
        return respond({error:'Invalid operation.'},404);
      }
      return respond({error:'Not found.'},404);
    }catch(error){return respond({error:error.status?error.message:'The request could not be completed. Try again.'},error.status||500);}
  };
}
