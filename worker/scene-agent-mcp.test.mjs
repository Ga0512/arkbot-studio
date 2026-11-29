import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {validateGlb,editSceneWithMcp} from './scene-agent-mcp.mjs';
import {reviewMcpCode} from './mcp-job.mjs';
const dir=path.resolve('runtime/mcp-edit-test-'+randomUUID());await fs.mkdir(dir,{recursive:true});
function glb(doc){const data=Buffer.from(JSON.stringify(doc).padEnd(256,' ')),out=Buffer.alloc(20+data.length);out.writeUInt32LE(0x46546c67,0);out.writeUInt32LE(2,4);out.writeUInt32LE(out.length,8);out.writeUInt32LE(data.length,12);out.writeUInt32LE(0x4e4f534a,16);data.copy(out,20);return out;}
const scene=glb({asset:{version:'2.0'},meshes:[{primitives:[]}],nodes:[{name:'TV',mesh:0}]});
try{
 assert.throws(()=>validateGlb(Buffer.from('bad')));assert.throws(()=>validateGlb(glb({meshes:[{}],buffers:[{uri:'https://external.test/model.bin'}]})));
 await fs.writeFile(path.join(dir,'baseline.glb'),scene);let stopped=false,called=0;
 const result=await editSceneWithMcp({jobDir:dir,request:'Troque apenas a TV por um quadro.',catalog:{objects:[]},start:async()=>({port:12345,stop:()=>stopped=true}),command:async(type,{code},port)=>{assert.equal(type,'execute_code');assert.equal(port,12345);if(code.includes('import_scene.gltf')){assert.ok(code.includes('baseline.glb'));await fs.writeFile(path.join(dir,'baseline.png'),Buffer.alloc(40));await fs.writeFile(path.join(dir,'baseline.blend'),Buffer.from('BLENDER fixture'));}return {result:{result:code.includes('EDIT_AUDIT:')?'EDIT_AUDIT:'+JSON.stringify({beforeCount:2,afterCount:2,removed:['TV'],added:['Painting'],changed:[],unchangedCount:1}):'inventory'}};},runMcp:async input=>{called++;assert.ok(input.prompt.includes('Do not recreate the room'));assert.ok(input.prompt.includes('Troque apenas a TV'));assert.ok(input.prompt.includes('roomstageReviewOnly'));assert.equal(typeof input.reviewCode,'function');for(const[file,data]of [['model.glb',scene],['preview.png',Buffer.alloc(40)],['scene.blend',Buffer.from('BLENDER'+'.'.repeat(40))],['edit-summary.json',JSON.stringify({reply:'TV substituída por um quadro.',changedObjects:['TV']})]])await fs.writeFile(path.join(dir,file),data);}});
 assert.equal(result.mode,'blender-mcp');assert.equal(result.model,'gpt-6-astra');assert.equal(result.reply,'TV substituída por um quadro.');assert.equal(stopped,true);assert.equal(called,1);assert.deepEqual(await fs.readFile(path.join(dir,'baseline.glb')),scene);
 const evidence=JSON.parse(await fs.readFile(path.join(dir,'baseline-proof.json'),'utf8'));let reviews=0;
 const review=await reviewMcpCode({code:'print(1)',jobDir:dir,baselineEvidence:evidence,runJson:async input=>{reviews++;assert.ok(input.prompt.includes('APP-VERIFIED INPUT PROVENANCE'));return {allow:true,reason:'Scoped operation.'};}});assert.equal(review.allow,true);
 await fs.writeFile(path.join(dir,'baseline.blend'),'changed baseline');const rejected=await reviewMcpCode({code:'print(1)',jobDir:dir,baselineEvidence:evidence,runJson:async()=>{reviews++;return {allow:true};}});assert.equal(rejected.allow,false);assert.equal(reviews,1,'modified baseline cannot inherit previous provenance');
}finally{const relative=path.relative(path.resolve('runtime'),dir);assert.ok(relative.startsWith('mcp-edit-test-')&&!relative.includes(path.sep));await fs.rm(dir,{recursive:true,force:true});}
console.log('PASS: actual-scene MCP routing, embedded GLB boundary, preserved baseline, required outputs, review hook and dedicated Blender cleanup. No model or Blender calls.');
