import assert from 'node:assert/strict';
import {demoHasPhoto,demoSourceMarkup} from './public/demo-provenance.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {LocalBucket} from './src/local-bucket.mjs';
import {makeApi} from './src/api.mjs';
const escape=s=>String(s??'').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
assert.equal(demoHasPhoto({sourceKind:'library',reference:'/old-photo.jpg'}),false);
assert.equal(demoHasPhoto({sourceKind:'study',reference:'/private.jpg'}),false);
assert.equal(demoHasPhoto({sourceKind:'study',localOnly:true,reference:'/private.jpg'}),true,'an explicitly private study can compare its actual original locally');
assert.equal(demoHasPhoto({reference:'/reference.jpg'}),true);
assert.equal(demoHasPhoto({reference:null}),false);
const ccby=demoSourceMarkup({sourceKind:'library',author:'eMirage',sourceURL:'https://www.blender.org/download/demo-files/',license:'CC-BY',licenseURL:'https://creativecommons.org/licenses/by/3.0/'},escape);assert.ok(ccby.includes('CC-BY'));assert.ok(!ccby.includes('CC0'));assert.ok(ccby.includes('not an ArkBot AI reconstruction'));
const study=demoSourceMarkup({sourceKind:'study',author:'ArkBot',sourceURL:'/preview/launch-quality/index.html'},escape);assert.ok(study.includes('Private local evaluation'));assert.ok(!study.includes('CC0'));assert.ok(!demoSourceMarkup({author:'<script>',sourceURL:'javascript:alert(1)',licenseURL:'javascript:bad'},escape).includes('href="javascript:'));
const testRoot=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'runtime');await fs.mkdir(testRoot,{recursive:true});const dir=await fs.mkdtemp(path.join(testRoot,'private-demo-'));
try{
 const bucket=new LocalBucket(dir),api=makeApi({BUCKET:bucket});await bucket.put('demos/private-study/metadata.json',JSON.stringify({id:'private-study',ready:true,localOnly:true}));await bucket.put('demos/private-study/model.glb','private-model-bytes');
 const online=await(await api(new Request('https://arkbot.example/api/gallery'))).json();assert.equal(online.demos.length,0);assert.equal((await api(new Request('https://arkbot.example/api/demos/private-study/model.glb'))).status,404);
 const local=await(await api(new Request('http://127.0.0.1:3006/api/gallery'))).json();assert.equal(local.demos.length,1);assert.equal((await api(new Request('http://127.0.0.1:3006/api/demos/private-study/model.glb'))).status,200);
}finally{if(!path.resolve(dir).startsWith(testRoot+path.sep))throw Error('Invalid test cleanup path.');await fs.rm(dir,{recursive:true,force:true});}
console.log('PASS: source photos stay separate from curated/private studies, actual CC-BY licenses are preserved, script URLs are rejected, and local-only studies cannot be listed or downloaded on public hostnames.');
