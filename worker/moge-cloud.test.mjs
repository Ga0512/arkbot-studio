import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {mogePlyInfo,mogePhotoIndices,runMogeCloud,prepareMogeReferences,MOGE_HOST} from './moge-cloud.mjs';
import {buildProMcpJob,assertNoMogeGuides,reviewMcpCode} from './mcp-job.mjs';
import {stageMogeGuide,verifiedMogeContext,initializeMogeGuide,assertMogeUsed} from './moge-mcp.mjs';

const root=path.resolve('runtime/jobs');await fs.mkdir(root,{recursive:true});
const dir=await fs.mkdtemp(path.join(root,'moge-test-'));
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a8WQAAAAASUVORK5CYII=','base64');
const ply=Buffer.concat([Buffer.from('ply\nformat binary_little_endian 1.0\nelement vertex 1\nproperty float x\nproperty float y\nproperty float z\nproperty uchar red\nproperty uchar green\nproperty uchar blue\nend_header\n'),Buffer.alloc(15)]);
function glb(document){let json=Buffer.from(JSON.stringify(document));json=Buffer.concat([json,Buffer.alloc((4-json.length%4)%4,32)]);const header=Buffer.alloc(20);header.writeUInt32LE(0x46546c67);header.writeUInt32LE(2,4);header.writeUInt32LE(20+json.length,8);header.writeUInt32LE(json.length,12);header.writeUInt32LE(0x4e4f534a,16);return Buffer.concat([header,json]);}
const model=glb({asset:{version:'2.0'},nodes:[]});
const artifact=name=>({url:MOGE_HOST+'/gradio_api/file=/tmp/gradio/test/'+name,path:'/tmp/gradio/test/'+name,orig_name:name});
const result=[null,artifact('depth.png'),artifact('normal.png'),artifact('pointcloud.glb'),[artifact('pointcloud.ply')],'- **Horizontal FOV: 94.4°**\n- **Vertical FOV: 71.3°**'];
let submissions=0,requests=0;
const fetchImpl=async(url,options={})=>{
 requests++;assert.equal(new URL(url).origin,MOGE_HOST);assert.equal(options.headers?.Authorization,undefined);
 if(String(url).endsWith('/upload'))return Response.json(['/tmp/gradio/photo.png']);
 if(String(url).endsWith('/call/run')){submissions++;const body=JSON.parse(options.body);assert.deepEqual(Object.keys(body),['data']);assert.deepEqual(body.data.slice(1),[1024,'High',true,true]);return Response.json({event_id:'a'.repeat(32)});}
 if(String(url).includes('/call/run/'))return new Response('event: heartbeat\ndata: null\n\nevent: complete\ndata: '+JSON.stringify(result)+'\n\n');
 const name=new URL(url).pathname.split('/').at(-1),bytes=name==='pointcloud.ply'?ply:name==='pointcloud.glb'?model:png;
 const [,a,z]=options.headers.Range.match(/bytes=(\d+)-(\d+)/),start=Number(a),end=Math.min(Number(z),bytes.length-1);
 return new Response(bytes.subarray(start,end+1),{status:206,headers:{'Content-Range':`bytes ${start}-${end}/${bytes.length}`}});
};
try{
 assert.equal(mogePlyInfo(ply).points,1);assert.throws(()=>mogePlyInfo(ply.subarray(0,-1)),/Truncated/);
 const photo=path.join(dir,'photo.png');await fs.writeFile(photo,png);
 const remote=path.join(dir,'remote');const info=await runMogeCloud({imagePath:photo,outputDir:remote,fetchImpl});assert.equal(submissions,1);assert.equal(info.verticalFov,71.3);assert.equal(info.points,1);assert.deepEqual(await fs.readFile(path.join(remote,'pointcloud.ply')),ply);
 const previous=requests;await runMogeCloud({imagePath:photo,outputDir:remote,fetchImpl});assert.equal(requests,previous,'completed outputs must make zero network requests');
 await fs.writeFile(path.join(remote,'pointcloud.ply'),'corrupt');await runMogeCloud({imagePath:photo,outputDir:remote,fetchImpl});assert.equal(submissions,1,'repair transfers without another inference');
 const interrupted=path.join(dir,'interrupted');await fs.mkdir(interrupted);await fs.writeFile(path.join(interrupted,'request.json'),JSON.stringify({event_id:'a'.repeat(32)}));await runMogeCloud({imagePath:photo,outputDir:interrupted,fetchImpl});assert.equal(submissions,1,'resume accepted event without a new submission');
 const uncertain=path.join(dir,'uncertain');await fs.mkdir(uncertain);await fs.writeFile(path.join(uncertain,'submission-pending.json'),'{}');const before=requests;await assert.rejects(runMogeCloud({imagePath:photo,outputDir:uncertain,fetchImpl}),/will not be repeated/);assert.equal(requests,before);
 const refused=path.join(dir,'refused');await assert.rejects(runMogeCloud({imagePath:photo,outputDir:refused,fetchImpl:async()=>new Response('',{status:403})}),/403/);
 const floor={kind:'floorplan',origin:'uploaded',name:'plan.png'},original={kind:'photo',origin:'uploaded',name:'photo.png'},synthetic={kind:'photo',origin:'generated',name:'hypothesis.png'};
 assert.deepEqual(mogePhotoIndices([floor,original,synthetic,original]),[1,3]);
 const skip=await prepareMogeReferences({jobDir:dir,references:[floor,synthetic],imagePaths:['missing','missing'],runner:()=>{throw Error('must not infer');}});assert.equal(skip.status,'skipped');
 let calls=0;const runner=async({outputDir})=>{calls++;await fs.mkdir(outputDir,{recursive:true});for(const name of ['pointcloud.ply','pointcloud.glb','depth-preview.png','result.json'])await fs.copyFile(path.join(remote,name),path.join(outputDir,name));return info;};
 const references=[floor,original,synthetic,original],imagePaths=['missing',photo,'missing',photo];
 const depth=await prepareMogeReferences({jobDir:dir,references,imagePaths,cacheRoot:path.join(dir,'cache'),runner});assert.equal(calls,1,'identical original photo shares hash cache');assert.deepEqual(depth.views.map(v=>v.referenceIndex),[1,3]);assert.equal(depth.aligned,false);
 await prepareMogeReferences({jobDir:dir,references,imagePaths,cacheRoot:path.join(dir,'cache'),runner});assert.equal(calls,1);
 const metadata={bounds:{min:[-2,0,-5],max:[2,3,1]},camera:{position:[0,1.5,0],target:[0,1,-4],fov:60},notes:[]};await fs.writeFile(path.join(dir,'metadata.json'),JSON.stringify(metadata));await fs.writeFile(path.join(dir,'model.glb'),model);
 let started=false,stopped=false,initialized=false,checked=false;const delivery=await buildProMcpJob({finalize:async()=>({report:{modelCalls:0}}),jobDir:dir,references,imagePaths,prepareDepth:async()=>{assert.equal(started,false);return depth;},initializeDepth:async()=>{assert.equal(started,true);initialized=true;},checkDepth:async()=>{checked=true;},start:async()=>{started=true;return{port:1,stop:()=>{stopped=true;}};},runMcp:async({prompt,referencePath})=>{assert.equal(initialized,true);assert.equal(referencePath,photo);assert.match(prompt,/load\(1\)/);assert.match(prompt,/FOUR OR MORE DISTINCT/);assert.match(prompt,/INDEPENDENT coordinate frame/);assert.match(prompt,/remove_guides\(\)/);assert.match(prompt,/Plans constrain layout/);return{threadId:'test'};},review:async()=>({status:'pass'})});assert.equal(stopped,true);assert.equal(checked,true);assert.ok(delivery.notes.some(n=>n.includes('MoGe-2')));await fs.access(path.join(dir,'moge_guide.py'));
 const proof=await stageMogeGuide(dir);const context=await verifiedMogeContext(dir,proof);assert.match(context,/def sample_uv/);assert.match(context,/FULL VERIFIED HELPER SOURCE/);
 await reviewMcpCode({jobDir:dir,code:'import moge_guide\nmoge_guide.sample_uv(1,.5,.5)',guideEvidence:proof,runJson:async({prompt})=>{assert.match(prompt,/def sample_uv/);assert.match(prompt,/FULL VERIFIED HELPER SOURCE/);assert.match(prompt,/PROPOSED CODE/);return{allow:true};}});
 await assert.rejects(assertMogeUsed({jobDir:dir,proof,primaryIndex:1}),/did not demonstrate/);
 await fs.writeFile(path.join(dir,'moge/usage.json'),JSON.stringify({loads:[1],samples:Array.from({length:4},(_,i)=>({referenceIndex:1,samples:4,uv:[.2+i*.1,.5],camera_xyz:[0,0,-3]}))}));assert.equal((await assertMogeUsed({jobDir:dir,proof,primaryIndex:1})).distinctSamples,4);
 await initializeMogeGuide({jobDir:dir,proof,primaryIndex:1,port:1,command:async()=>({result:{result:'MOGE_READY:'+JSON.stringify({referenceIndex:1,points:1,sourcePoints:1})}}),reviewCode:async args=>{assert.deepEqual(args.guideEvidence,proof);return{allow:true};}});
 let executed=false;await assert.rejects(initializeMogeGuide({jobDir:dir,proof,primaryIndex:1,port:1,command:async()=>{executed=true;},reviewCode:async()=>({allow:false})}),/was not approved/);assert.equal(executed,false,'rejected review must stop before model execution');
 await fs.appendFile(path.join(dir,'moge_guide.py'),'\n# changed');await assert.rejects(verifiedMogeContext(dir,proof),/changed/);
 assertNoMogeGuides(model);assert.throws(()=>assertNoMogeGuides(glb({nodes:[{name:'MOGE_NOT_FOR_EXPORT'}]})),/Reference-only/);assert.throws(()=>assertNoMogeGuides(glb({meshes:[{primitives:[{mode:0}]}]})),/Reference-only/);
 console.log('PASS MoGe-only cloud submission, ranges, exact PLY, cache, interrupted transfers, uncertain submission guard, refusal, floorplan/synthetic exclusions, independent photo frames and MCP guide/export integration. No live API or Blender calls.');
}finally{assert.ok(path.resolve(dir).startsWith(root+path.sep));await fs.rm(dir,{recursive:true,force:true});}
