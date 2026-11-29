import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {inspectRoomGlb,finalizeMcpRoom} from './mcp-finalize.mjs';
const make=data=>{const text=Buffer.from(JSON.stringify({asset:{version:'2.0'},scenes:[{nodes:[0]}],scene:0,nodes:[{mesh:0}],meshes:[{primitives:[]}],...data}));const json=Buffer.concat([text,Buffer.from(' '.repeat((4-text.length%4)%4))]),result=Buffer.alloc(20+json.length);result.writeUInt32LE(0x46546c67);result.writeUInt32LE(2,4);result.writeUInt32LE(result.length,8);result.writeUInt32LE(json.length,12);result.writeUInt32LE(0x4e4f534a,16);json.copy(result,20);return result;};
assert.equal(inspectRoomGlb(make({})).scenes,1);
for(const data of [{scenes:[{},{}]},{scene:1},{cameras:[{}]},{buffers:[{uri:'external.bin'}]},{images:[{uri:'photo.png'}]},{nodes:[{name:'MOGE_points'}]},{meshes:[{primitives:[{mode:0}]}]}])assert.throws(()=>inspectRoomGlb(make(data)));
const jobs=path.resolve('runtime/jobs');await fs.mkdir(jobs,{recursive:true});const dir=await fs.mkdtemp(path.join(jobs,'fixed-delivery-test-'));const calls=[];
try{
 const metadata={bounds:{min:[0,0,0],max:[4,3,5]},camera:{position:[1,1.6,1],target:[1,1.6,3],intrinsics:{imageSize:[1200,800],focalLengthPixels:700,principalPoint:[600,400]}}};
 const result=await finalizeMcpRoom({jobDir:dir,port:1,command:async(type,{code})=>{assert.equal(type,'execute_code');assert.match(code,/use_active_scene=True/);assert.match(code,/use_scripts=False/);assert.doesNotMatch(code,/requests\.|subprocess/);const phase=JSON.parse(code.match(/\ndeliver_room\([^\n]+, ("[a-z-]+"), width=/)[1]);calls.push(phase);if(phase==='prepare'){await fs.writeFile(path.join(dir,'metadata.json'),JSON.stringify(metadata));await fs.writeFile(path.join(dir,'model.glb'),make({}));}return{result:{result:phase==='prepare'?'ARKBOT_DELIVERY_READY:{}':'ARKBOT_DELIVERY_RENDER:'+phase}};}});
 assert.deepEqual(calls,['prepare','structure','preview','walk-left','walk-right','roundtrip']);assert.equal(result.report.modelCalls,0);assert.equal(result.report.scenes,1);assert.deepEqual(result.metadata,metadata);
 await assert.rejects(finalizeMcpRoom({jobDir:path.resolve('runtime'),port:1}),/private job/);
 await assert.rejects(finalizeMcpRoom({jobDir:dir,port:1,width:100000}),/render settings/);
 console.log('PASS: fixed delivery invokes only Blender MCP, validates one embedded room scene and camera metadata, rejects reference/export contamination, and never calls a model. No live Blender or API calls.');
}finally{assert.ok(dir.startsWith(jobs+path.sep));await fs.rm(dir,{recursive:true,force:true});}
