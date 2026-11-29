import assert from 'node:assert/strict';
import {ImageBitmapLoader} from './public/vendor/build/three.module.js';
import {createWorker} from './src/worker.mjs';
import {canEditVisit,configureReadOnlyVisit} from './public/visit-mode.mjs';

const worker=createWorker({'/index.html':{body:'<html></html>',type:'text/html'}});
const nativeFetch=globalThis.fetch,bitmap=globalThis.createImageBitmap;
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jWZkAAAAASUVORK5CYII=','base64');
const url=URL.createObjectURL(new Blob([png],{type:'image/png'}));
let blobRequests=0,allowBlob=false;
globalThis.createImageBitmap=async blob=>{assert.equal(blob.type,'image/png');assert.equal(blob.size,png.length);return {width:1,height:1,close(){}};};
globalThis.fetch=async(input,options)=>{
 assert.ok(String(input).startsWith('blob:'));blobRequests++;
 if(!allowBlob)throw new TypeError('connect-src blocks embedded GLB bitmap');
 return nativeFetch(input,options);
};
try{
 await assert.rejects(new ImageBitmapLoader().loadAsync(url),/connect-src/);
 for(const route of ['/v/test-share','/embed/test-share']){
  const response=await worker.fetch(new Request('https://visit.test'+route),{});
  const csp=response.headers.get('Content-Security-Policy');
  const connect=csp.split(';').map(p=>p.trim()).find(p=>p.startsWith('connect-src ')).split(/\s+/).slice(1);
  assert.deepEqual(connect,["'self'",'blob:'],'allow embedded texture fetches while keeping external connections closed');
  allowBlob=connect.includes('blob:');
  const image=await new ImageBitmapLoader().loadAsync(url);assert.equal(image.width,1);
 }
 assert.equal(blobRequests,3);
}finally{globalThis.fetch=nativeFetch;if(bitmap===undefined)delete globalThis.createImageBitmap;else globalThis.createImageBitmap=bitmap;URL.revokeObjectURL(url);}

assert.equal(canEditVisit({owner:true}),true);
assert.equal(canEditVisit({owner:false}),false);
assert.equal(canEditVisit({demoId:'sample'}),true);
assert.equal(canEditVisit({owner:true,embed:true}),false);
assert.equal(canEditVisit({demoId:'sample',embed:true}),false);
const removed=[],download={onclick:()=> 'download'},ply={onclick:()=> 'ply'},actions={replaceChildren:(...nodes)=>{assert.deepEqual(nodes,[download,ply]);assert.equal(nodes[0].onclick(),'download');assert.equal(nodes[1].onclick(),'ply');}},root={querySelector:selector=>selector==='.header-actions'?actions:selector==='#download'?download:selector==='#download-ply'?ply:selector==='.studio-shell'?{classList:{add:value=>assert.equal(value,'navigation-only')}}:{remove:()=>removed.push(selector)}};
configureReadOnlyVisit(root);assert.ok(removed.includes('.studio-sidebar'));assert.ok(!removed.includes('.header-actions'));assert.ok(removed.includes('#share-dialog'));
console.log('PASS: Three ImageBitmapLoader embedded texture fetches under deployed CSP; read-only public visits and embeds; editable owner studio and examples. Image decoding stubbed; no browser rendering.');
