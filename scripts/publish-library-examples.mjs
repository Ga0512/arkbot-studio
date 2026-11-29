import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {loadConfig,makeClient} from '../worker/run.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const ids=['two-bedroom-apartment','garden-bungalow','two-storey-villa','hotel-lobby','junior-suite','accessible-suite'];
const records=[],hashes=new Set();
for(const [index,id]of ids.entries()){
 const dir=path.join(root,'runtime/distinct-rooms',id),metadata=JSON.parse(await fs.readFile(path.join(dir,'metadata.json'),'utf8'));
 const model=await fs.readFile(path.join(dir,'viewer.glb')),preview=await fs.readFile(path.join(dir,'preview.png')),reference=await fs.readFile(path.join(dir,'preview.jpg'));
 if(metadata.id!==id||metadata.sourceKind!=='library'||metadata.license!=='CC0-1.0'||!metadata.sourceURL.startsWith('https://www.innerscene.com/tools/library/3d-parts/')||metadata.previewRenderedBy!=='Blender MCP / Cycles')throw Error('Unverified library provenance');
 if(model.toString('ascii',0,4)!=='glTF'||model.readUInt32LE(8)!==model.length||!preview.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))throw Error('Invalid model or rendered preview');
 if(hashes.has(metadata.geometrySha256))throw Error('Repeated source geometry');hashes.add(metadata.geometrySha256);
 const revision=createHash('sha256').update(model).digest('hex').slice(0,16),prefix='/api/demos/'+id+'/';
 const doc={...metadata,model:prefix+'model.glb?v='+revision,thumbnail:prefix+'preview.png?v='+revision,reference:null,revision,order:3+index,ready:true};
 delete doc.modelUrl;delete doc.previewUrl;
 records.push({id,doc,model,preview,reference});
}
const catalog=records.map(({id,doc,model,preview})=>({id,title:doc.title,author:doc.author,sourceURL:doc.sourceURL,license:doc.license,licenseURL:doc.licenseURL,licenseVerifiedOn:doc.licenseVerifiedOn,sourceModelSha256:doc.sourceModelSha256,modelSha256:createHash('sha256').update(model).digest('hex'),previewSha256:createHash('sha256').update(preview).digest('hex'),initialView:doc.initialView,method:doc.method}));
await fs.writeFile(path.join(root,'docs/library-examples.json'),JSON.stringify(catalog,null,2)+'\n');
if(!process.argv.includes('--publish')){console.log(JSON.stringify({verified:catalog.length,distinctGeometry:hashes.size,preparedOnly:true}));process.exit(0);}
const call=makeClient(await loadConfig());
for(const {id,doc,model,preview,reference}of records){
 for(const [name,bytes,mime]of [['model.glb',model,'model/gltf-binary'],['preview.png',preview,'image/png'],['reference.jpg',reference,'image/jpeg']])await call('/api/admin/demos/'+id+'/'+name,{method:'PUT',bytes,mime});
 await call('/api/admin/demos/'+id+'/metadata.json',{method:'PUT',json:doc});console.log('Published distinct library space:',id);
}
