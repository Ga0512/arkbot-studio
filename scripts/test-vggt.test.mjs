import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {testVggt} from './test-vggt.mjs';
const dir=await fs.mkdtemp(path.join(os.tmpdir(),'arkbot-vggt-'));
const json=value=>new Response(JSON.stringify(value),{headers:{'Content-Type':'application/json'}});
const doc=Buffer.from(JSON.stringify({asset:{version:'2.0'},meshes:[{primitives:[{mode:0,attributes:{POSITION:0}}]}],accessors:[{count:3,min:[0,0,0],max:[1,2,3]}]}));
const padded=Buffer.concat([doc,Buffer.alloc((4-doc.length%4)%4,32)]),glb=Buffer.alloc(20+padded.length);glb.writeUInt32LE(0x46546c67,0);glb.writeUInt32LE(2,4);glb.writeUInt32LE(glb.length,8);glb.writeUInt32LE(padded.length,12);glb.writeUInt32LE(0x4e4f534a,16);padded.copy(glb,20);
const requestRoot='https://queue.fal.run/fal-ai/vggt-1b/requests/sample';let submissions=0,polls=0;
const fetchImpl=async(url,options)=>{
 if(url==='https://queue.fal.run/fal-ai/vggt-1b'){
  submissions++;assert.equal(options.headers.Authorization,'Key test-key');const input=JSON.parse(options.body);assert.ok(input.image_urls[0].startsWith('data:image/jpeg;base64,'));assert.equal(input.export_point_cloud,true);
  return json({request_id:'sample',status_url:requestRoot+'/status',response_url:requestRoot});
 }
 if(url===requestRoot+'/status'){polls++;return json({status:polls===1?'IN_QUEUE':'COMPLETED'});}
 if(url===requestRoot)return json({point_cloud:{url:'https://v3.fal.media/cloud.glb'},depth_maps:[],prediction_data:[],num_frames:1,timings:{inference:1}});
 assert.equal(url,'https://v3.fal.media/cloud.glb');assert.equal(options.headers,undefined,'the key must never be sent to the artifact host');return new Response(glb);
};
try{
 const result=await testVggt({key:'test-key',fetchImpl,outputDir:dir,sleep:async()=>{},log(){}});assert.equal(result.geometry.points,3);assert.equal(submissions,1);
 await testVggt({key:'test-key',resume:dir,fetchImpl,sleep:async()=>{},log(){}});assert.equal(submissions,1,'resuming must not submit or bill a new job');
 for(const name of await fs.readdir(dir))assert.equal((await fs.readFile(path.join(dir,name))).includes(Buffer.from('test-key')),false,'do not persist the API key');
 let failedCalls=0;await assert.rejects(testVggt({key:'test-key',outputDir:dir,fetchImpl:async()=>{failedCalls++;return new Response('{}',{status:402});},log(){}}),/requires credits/);assert.equal(failedCalls,1);
 await assert.rejects(testVggt({key:'test-key',outputDir:dir,fetchImpl:async()=>new Response(JSON.stringify({detail:'User is locked. Reason: Exhausted balance. test-key'}),{status:403}),log(){}}),error=>error.accepted===false&&error.message.includes('Exhausted balance')&&!error.message.includes('test-key'));
 const failure=JSON.parse(await fs.readFile(path.join(dir,'error.json'),'utf8'));assert.equal(failure.accepted,false);assert.equal(failure.requestId,null);assert.equal(failure.message.includes('test-key'),false);
 await assert.rejects(testVggt({key:'',fetchImpl:()=>{throw Error('must not call');}}),/FAL_KEY/);
 console.log('PASS: VGGT request payload, queue polling, GLB outputs, one submission, resume without regeneration, credential isolation and credit errors. No fal.ai calls.');
}finally{await fs.rm(dir,{recursive:true,force:true});}
