import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {normalizeMcpNotes,mcpDelivery} from './mcp-delivery.mjs';
import {buildProMcpJob} from './mcp-job.mjs';
const structured={observed:['Original photo is evidence.'],inferred:['Hidden measurements are estimates.'],camera:['Lens shift preserved.'],validation:['Blender reimport only.'],parentTransformMaxError:1e-8};
const metadata={bounds:{min:[-2,0,-5],max:[2,3,1]},camera:{position:[0,1.5,0],target:[0,1,-4],fov:60},editableObjects:[{name:'sofa'}],notes:structured};
assert.deepEqual(normalizeMcpNotes(['plain',' note ',null,7]),['plain','note']);assert.deepEqual(normalizeMcpNotes(' single '),['single']);assert.deepEqual(normalizeMcpNotes(null),[]);
const delivery=mcpDelivery({metadata,assessment:{status:'needs_revision'},threadId:'fixture',hasSynthetic:true});assert.equal(delivery.metadata.notes.length,4);assert.match(delivery.notes[0],/differences/);assert.match(delivery.notes[1],/hypotheses/);assert.ok(delivery.notes.some(n=>n.includes('Estimated')));assert.deepEqual(metadata.notes,structured);
assert.throws(()=>mcpDelivery({metadata:{...metadata,bounds:{min:[0,0,0],max:[0,0,0]}},assessment:{status:'pass'}}));
const jobs=path.resolve('runtime/jobs');await fs.mkdir(jobs,{recursive:true});const dir=await fs.mkdtemp(path.join(jobs,'delivery-test-'));
let stopped=false,called=false;
const previousDependencyDir=process.env.ARKBOT_REFERENCE_DEPS_DIR;
try{
 const dependencyDir=path.join(dir,'reference-deps');for(const packageName of ['scipy','PIL','cv2']){const packageDir=path.join(dependencyDir,packageName);await fs.mkdir(packageDir,{recursive:true});await fs.writeFile(path.join(packageDir,'__init__.py'),'# Offline fixture; no numerical code is executed.\n');}
 process.env.ARKBOT_REFERENCE_DEPS_DIR=dependencyDir;
 await fs.writeFile(path.join(dir,'metadata.json'),JSON.stringify(metadata));
 const options={finalize:async()=>({report:{modelCalls:0}}),verifyCheckpoint:async()=>undefined,jobDir:dir,references:[{name:'original.jpg',kind:'photo',origin:'uploaded'}],imagePaths:[path.join(dir,'original.jpg')],prepareDepth:async()=>({status:'skipped',views:[]}),start:async()=>({port:1,stop(){stopped=true;}}),runMcp:async()=>{called=true;return {threadId:'fixture'};},review:async()=>({status:'needs_revision'})};
 await assert.rejects(buildProMcpJob(options),e=>e.code==='VISUAL_REVISION_REQUIRED');assert.equal(stopped,true);stopped=false;
 const candidate=await buildProMcpJob({...options,allowReviewCandidate:true});assert.equal(candidate.status,'needs_review');assert.equal(candidate.qualityReview.status,'needs_revision');assert.equal(candidate.usage.visualStatus,'needs_revision');assert.equal(stopped,true);stopped=false;
 const result=await buildProMcpJob({...options,review:async()=>({status:'pass'})});
 assert.equal(called,true);assert.equal(stopped,true);assert.equal(result.metadata.notes.length,4);assert.equal(result.usage.mode,'direct-blender-mcp');assert.match(result.notes[0],/Observed/);
 const photoOnly=await buildProMcpJob({...options,depthMode:'photo-only',prepareDepth:async()=>{throw Error('Photo-only must never contact depth inference.');},review:async()=>({status:'pass'})});assert.equal(photoOnly.usage.depthMode,'photo-only');
 let reviewCalls=0;const runs=[];
 const corrected=await buildProMcpJob({...options,runMcp:async args=>{runs.push(args);if(args.auditLabel==='quality-repair')await fs.writeFile(path.join(dir,'metadata.json'),JSON.stringify({...metadata,notes:['Corrected candidate metadata.']}));return{threadId:'thread-'+runs.length};},review:async args=>{assert.ok(args.renderNames.includes('walk-left.png'));assert.ok(args.renderNames.includes('walk-right.png'));return ++reviewCalls===1?{status:'needs_revision',summary:'Wrong sofa silhouette',findings:[{severity:'major',category:'geometry',observed:'Wrong sofa silhouette'}]}:{status:'pass'};}});
 assert.equal(reviewCalls,2);assert.equal(runs.length,2);assert.equal(runs[0].timeoutMs,15*60*1000);assert.equal(runs[1].timeoutMs,5*60*1000);assert.equal(runs[1].auditLabel,'quality-repair');assert.match(runs[1].prompt,/Wrong sofa silhouette/);assert.deepEqual(corrected.metadata.notes,['Corrected candidate metadata.']);assert.deepEqual(corrected.usage.threadIds,['thread-1','thread-2']);assert.equal(corrected.usage.correctionRounds,1);
 assert.deepEqual(JSON.parse(await fs.readFile(path.join(dir,'first-pass/metadata.json'),'utf8')),metadata);
 let modelingCalls=0,finalizationCalls=0;
 const recovered=await buildProMcpJob({...options,runMcp:async()=>{modelingCalls++;await fs.writeFile(path.join(dir,'model-proof.json'),JSON.stringify({model:'gpt-6-astra',threadId:'timed-out-model'}));throw Object.assign(Error('Modeling deadline'),{code:'ASTRA_MCP_TIMEOUT'});},finalize:async()=>{finalizationCalls++;return{report:{modelCalls:0}};},review:async()=>({status:'pass'})});
 assert.equal(modelingCalls,1);assert.equal(finalizationCalls,1);assert.equal(recovered.usage.modelingTimedOut,true);assert.deepEqual(recovered.usage.threadIds,['timed-out-model']);assert.equal(recovered.usage.delivery.modelCalls,0);
 await assert.rejects(buildProMcpJob({...options,runMcp:async()=>{throw Object.assign(Error('Provider unavailable'),{code:'PROVIDER_FAILED'});},finalize:async()=>{throw Error('Must not finalize a provider failure.');}}),/Provider unavailable/);
 console.log('PASS: metadata notes normalized; failed visual review blocks completion; passing review reaches delivery; Blender stops on both paths. No AI or Blender calls.');
}finally{if(previousDependencyDir===undefined)delete process.env.ARKBOT_REFERENCE_DEPS_DIR;else process.env.ARKBOT_REFERENCE_DEPS_DIR=previousDependencyDir;assert.ok(path.resolve(dir).startsWith(jobs+path.sep));await fs.rm(dir,{recursive:true,force:true});}
