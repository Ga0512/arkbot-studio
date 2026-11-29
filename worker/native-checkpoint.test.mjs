import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {verifyNativeCheckpoint} from './native-checkpoint.mjs';
import {reviewMcpCode} from './mcp-job.mjs';
const runtime=path.resolve('runtime');await fs.mkdir(runtime,{recursive:true});
const jobDir=await fs.mkdtemp(path.join(runtime,'native-checkpoint-test-'));
const verified={loadedNativeIsCurrentJob:true,noLinkedLibraries:true,fileBackedImagesPackedOrJobLocal:true};
const response=proof=>({result:{result:'ARKBOT_NATIVE_CHECKPOINT:'+JSON.stringify(proof)}});
try{
 await fs.mkdir(path.join(jobDir,'first-pass'));await fs.writeFile(path.join(jobDir,'scene.blend'),'model-authored fixture');await fs.copyFile(path.join(jobDir,'scene.blend'),path.join(jobDir,'first-pass/scene.blend'));
 const generatedCheckpoint=await verifyNativeCheckpoint({jobDir,port:1,command:async(type,{code})=>{assert.equal(type,'execute_code');assert.doesNotMatch(code,/open_mainfile|bpy\.ops\./);assert.match(code,/packed_file/);return response(verified);}});
 const allowed=await reviewMcpCode({jobDir,code:'Inspect the permitted native checkpoint.',generatedCheckpoint,runJson:async({prompt})=>{assert.match(prompt,/APP-VERIFIED GENERATED CHECKPOINT/);assert.match(prompt,/not an external template/);return{allow:true,reason:'Authorized generated input.'};}});assert.equal(allowed.allow,true);
 await assert.rejects(verifyNativeCheckpoint({jobDir,port:1,command:async()=>response({...verified,noLinkedLibraries:false})}),/not confined/);
 await assert.rejects(verifyNativeCheckpoint({jobDir,port:1,command:async()=>response({...verified,fileBackedImagesPackedOrJobLocal:false})}),/not confined/);
 await assert.rejects(verifyNativeCheckpoint({jobDir,port:1,command:async()=>{await fs.writeFile(path.join(jobDir,'scene.blend'),'changed');return response(verified);}}),/changed during/);
 await fs.writeFile(path.join(jobDir,'first-pass/scene.blend'),'tampered snapshot');
 const rejected=await reviewMcpCode({jobDir,code:'Read native data.',generatedCheckpoint,runJson:async()=>{throw Error('Changed evidence must be rejected before the model call.');}});assert.equal(rejected.allow,false);
 console.log('PASS: generated checkpoint provenance requires matching immutable files and loaded-job dependency confinement; no native input is loaded to establish trust; changed evidence is rejected before scope-model calls. No Blender or API calls.');
}finally{assert.ok(jobDir.startsWith(runtime+path.sep));await fs.rm(jobDir,{recursive:true,force:true});}
