import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {LocalBucket} from './src/local-bucket.mjs';
import {makeApi} from './src/api.mjs';

const testRoot=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'runtime');
await fs.mkdir(testRoot,{recursive:true});
const dir=await fs.mkdtemp(path.join(testRoot,'demo-inspection-'));
const inspection=['reference.ply','cloud.splat','cloud-mobile.splat','conversion.json','ply-alignment.json'];
try{
  const bucket=new LocalBucket(dir),api=makeApi({BUCKET:bucket,WORKER_TOKEN:'offline-test-worker'});
  const get=(id,name,origin='https://arkbot.example')=>api(new Request(origin+'/api/demos/'+id+'/'+name));
  const put=(id,name,body,{origin='https://arkbot.example',authorized=true}={})=>api(new Request(origin+'/api/admin/demos/'+id+'/'+name,{method:'PUT',headers:{...(authorized?{Authorization:'Bearer offline-test-worker'}:{}),'Content-Type':'application/octet-stream'},body:typeof body==='object'?JSON.stringify(body):body}));
  const seed=async(id,metadata)=>{if(metadata)await bucket.put('demos/'+id+'/metadata.json',JSON.stringify({id,ready:true,...metadata}));for(const name of ['model.glb','preview.png','reference.jpg','reference.png',...inspection])await bucket.put('demos/'+id+'/'+name,'demo-'+name);};
  await seed('approved',{publishable:true,showcaseApproved:true});
  await seed('ordinary',{});
  await seed('only-publishable',{publishable:true});
  await seed('only-approved',{showcaseApproved:true});
  await seed('truthy',{publishable:'true',showcaseApproved:1});
  await seed('orphan',null);
  await seed('private',{publishable:true,showcaseApproved:true,localOnly:true});
  for(const name of inspection){
    const response=await get('approved',name);assert.equal(response.status,200,name);assert.equal(response.headers.get('X-Content-Type-Options'),'nosniff');
    assert.equal(response.headers.get('Content-Type'),name.endsWith('.json')?'application/json; charset=utf-8':'application/octet-stream');
    for(const id of ['ordinary','only-publishable','only-approved','truthy','orphan','private'])assert.equal((await get(id,name)).status,404,id+'/'+name);
    for(const origin of ['http://127.0.0.1:3004','http://localhost:3004','http://[::1]:3004']){const local=await get('private',name,origin);assert.equal(local.status,200);assert.equal(local.headers.get('Cache-Control'),'private, no-store');}
    assert.equal((await get('ordinary',name,'http://127.0.0.1:3004')).status,404,'localhost alone does not approve a cloud');
  }
  for(const [name,mime]of [['reference.png','image/png'],['reference.jpg','image/jpeg'],['model.glb','model/gltf-binary'],['preview.png','image/png']]){
    const response=await get('ordinary',name);assert.equal(response.status,200);assert.equal(response.headers.get('Content-Type'),mime);
    assert.equal((await get('private',name)).status,404);
  }
  assert.equal((await get('approved','metadata.json')).status,404);
  assert.equal((await get('approved','reference.ply/extra')).status,404);
  assert.equal((await put('new','reference.ply','cloud',{authorized:false})).status,401);
  assert.equal((await put('new','reference.ply','cloud')).status,409,'worker must approve a demo before uploading raw inspection data');
  assert.equal(await bucket.head('demos/new/reference.ply'),null);
  for(const name of ['model.glb','preview.png','reference.png'])assert.equal((await put('new',name,name)).status,200);
  const metadata={reference:'/api/demos/new/reference.png?v=original',publishable:true,showcaseApproved:true,inspection:{pointCloud:'/api/demos/new/reference.ply'}};
  assert.equal((await put('new','metadata.json',{...metadata,reference:'/api/demos/new/reference.jpg'})).status,409,'the declared reference must really exist');
  assert.equal((await put('new','metadata.json',{...metadata,reference:'/api/demos/approved/reference.png'})).status,400,'cannot borrow another example photo');
  assert.equal((await put('new','metadata.json',{...metadata,reference:'https://elsewhere.example/api/demos/new/reference.png'})).status,400);
  assert.equal((await put('new','metadata.json',{...metadata,publishable:false})).status,409);
  assert.equal((await put('new','metadata.json',metadata)).status,200);
  assert.equal((await(await bucket.get('demos/new/metadata.json')).json()).ready,true);
  for(const name of inspection){assert.equal((await put('new',name,'uploaded-'+name)).status,200);assert.equal(await(await get('new',name)).text(),'uploaded-'+name);}
  assert.equal((await put('new','scene.blend','private native file')).status,400);
  // Revoking approval immediately hides already uploaded inspection data.
  assert.equal((await put('new','metadata.json',{reference:metadata.reference,publishable:false,showcaseApproved:false})).status,200);
  assert.equal((await get('new','cloud.splat')).status,404);
  await seed('local-unapproved',{localOnly:true});
  assert.equal((await put('local-unapproved','reference.ply','private',{origin:'http://127.0.0.1:3004'})).status,200);
  assert.equal((await put('local-unapproved','reference.ply','private')).status,409);
  // A public visit remains unable to inspect project source/depth assets.
  await bucket.put('projects/project-one.json',JSON.stringify({id:'project-one',ownerHash:'another-owner',status:'completed',shareId:'visit-one',published:true,references:[{name:'reference.png'}]}));
  await bucket.put('references/project-one/reference.png','private photo');
  for(const name of [...inspection,'reference.png']){await bucket.put('results/project-one/'+name,'private data');assert.equal((await api(new Request('https://arkbot.example/api/projects/project-one/assets/'+name+'?share=visit-one'))).status,404);}
  assert.equal((await api(new Request('https://arkbot.example/api/projects/project-one/references/reference.png?share=visit-one'))).status,403);
}finally{
  if(!path.resolve(dir).startsWith(testRoot+path.sep))throw Error('Invalid test cleanup path.');
  await fs.rm(dir,{recursive:true,force:true});
}
console.log('PASS: only explicitly approved demo inspection assets are public; PNG originals, worker upload checks, local-only clouds and project/share privacy are preserved.');
