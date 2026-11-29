import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {generateProViews,syntheticViews} from './pro-images.mjs';
import {mcpImageInputs,describeReference} from './reference-inputs.mjs';

const jobs=path.resolve('runtime/jobs');await fs.mkdir(jobs,{recursive:true});
const dir=await fs.mkdtemp(path.join(jobs,'pro-images-test-'));
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aDRsAAAAASUVORK5CYII=','base64');
const source=path.join(dir,'reference.png');await fs.writeFile(source,png);const sha=createHash('sha256').update(png).digest('hex');
function session({wrongSource=false,noTool=false,expectedSource=source}={}){
 let listener,turn=0;const methods=[];
 return {methods,listen(fn){listener=fn;return ()=>{listener=null;};},close(){},async request(method,args){
  methods.push(method);
  if(method==='thread/start'){assert.equal(args.model,'gpt-6-astra');assert.equal(args.config['features.image_generation'],true);assert.equal(args.config['features.shell_tool'],false);return {thread:{id:'fixture'},model:'gpt-6-astra'};}
  if(method==='turn/start'){
   assert.equal(args.input[1].path,expectedSource);const id='turn'+(++turn);
   setTimeout(()=>{const item={id:'image'+turn,type:'imageGeneration',status:'completed',result:png.toString('base64'),generationId:'fixture-'+turn,inputImages:[{path:expectedSource,sha256:wrongSource?'0'.repeat(64):sha}]};if(!noTool)listener?.({method:'item/completed',params:{threadId:'fixture',turnId:id,item}});listener?.({method:'turn/completed',params:{threadId:'fixture',turn:{id,status:'completed',items:[]}}});},5);
   return {turn:{id}};
  }return {};
 }};
}
try{
 const mock=session();const views=await generateProViews({jobDir:dir,referencePath:source,views:syntheticViews,openSession:async()=>mock,timeoutMs:1000});
 assert.equal(views.length,4);assert.ok(views.every(v=>v.hypothetical&&v.sourceSha256===sha&&v.subscription));assert.equal(mock.methods.filter(m=>m==='turn/start').length,4);
 const inputs=await mcpImageInputs({jobDir:dir,referencePath:source,auxiliaryReferences:views});assert.equal(inputs.length,5);assert.equal(inputs[0].path,source);assert.match(describeReference(views[0],1),/SUPPORTING HYPOTHESIS/);
 const bad=await fs.mkdtemp(path.join(jobs,'pro-images-bad-'));await fs.writeFile(path.join(bad,'reference.png'),png);
 const sourceBad=path.join(bad,'reference.png');
 try{
  const badMock=session({expectedSource:sourceBad,wrongSource:true});
  await assert.rejects(generateProViews({jobDir:bad,referencePath:sourceBad,views:syntheticViews.slice(0,1),openSession:async()=>badMock,timeoutMs:1000}),e=>e.code==='PRO_IMAGE_SOURCE_UNVERIFIED');
  assert.equal((await fs.readdir(bad)).some(f=>f.startsWith('synthetic-')),false);
  const noTool=session({noTool:true,expectedSource:sourceBad});await assert.rejects(generateProViews({jobDir:bad,referencePath:sourceBad,views:syntheticViews.slice(0,1),openSession:async()=>noTool,timeoutMs:1000}),e=>e.code==='PRO_IMAGES_UNAVAILABLE');
 }finally{assert.ok(path.resolve(bad).startsWith(jobs+path.sep));await fs.rm(bad,{recursive:true,force:true});}
 console.log('PASS: native Pro image events, original-photo provenance, four hypothetical views, MCP attachment order and unavailable-tool/source-mismatch failures. No paid API or Blender calls.');
}finally{assert.ok(path.resolve(dir).startsWith(jobs+path.sep));await fs.rm(dir,{recursive:true,force:true});}
