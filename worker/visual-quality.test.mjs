import assert from 'node:assert/strict';
import {visualCriteria,visualDecision} from './visual-quality.mjs';
import {reviewAstraArtifacts} from './visual-quality.mjs';
import {reconstructionRenderNames,reconstructionImageRole,reviewWithOneRepair} from './reconstruction-quality.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
const pass={criteria:Object.fromEntries(visualCriteria.map(k=>[k,{pass:true,evidence:'Visible comparison supports the criterion.'}])),findings:[]};
assert.equal(visualDecision(pass),'pass');
const missedShape=structuredClone(pass);missedShape.criteria.geometry.pass=false;assert.equal(visualDecision(missedShape),'needs_revision');
const contradictory=structuredClone(pass);contradictory.findings.push({severity:'major',category:'materials',region:'sofa',observed:'Smooth white upholstery',expected:'Coarse grey weave',suggestedFix:'Match the fabric and color against the source crop.'});assert.equal(visualDecision(contradictory),'needs_revision');
const incomplete=structuredClone(pass);delete incomplete.criteria.camera;assert.throws(()=>visualDecision(incomplete));
const noEvidence=structuredClone(pass);noEvidence.criteria.realism.evidence=' ';assert.throws(()=>visualDecision(noEvidence));
console.log('PASS: visual failures and major findings cannot be classified as a pass; evidence is required.');

const runtime=path.resolve('runtime');await fs.mkdir(runtime,{recursive:true});
const dir=await fs.mkdtemp(path.join(runtime,'quality-evidence-test-'));
try{
 const references=['photo.png'],renders=reconstructionRenderNames([{kind:'photo'}]);
 for(const name of [...references,...renders,'model.glb'])await fs.writeFile(path.join(dir,name),'fixture:'+name);
 let calls=0;
 const runJson=async input=>{calls++;assert.equal(input.imagePaths.length,6);assert.match(input.prompt,/NEUTRAL STRUCTURE INSPECTION/);assert.match(input.prompt,/not final finish/);assert.match(input.prompt,/second distinct interior eye-height camera/);assert.match(input.prompt,/EXPORTED GLB REIMPORTED/);return structuredClone(pass);};
 const result=await reviewAstraArtifacts({jobDir:dir,referenceNames:references,renderNames:renders,runJson});
 assert.equal(result.status,'pass');assert.equal(result.browserVisuallyChecked,false);assert.equal(result.reviewedImages.length,6);
 // Missing evidence must fail BEFORE any provider call, rather than reviewing an incomplete packet.
 await fs.rename(path.join(dir,'walk-right.png'),path.join(dir,'withheld.png'));
 await assert.rejects(reviewAstraArtifacts({jobDir:dir,referenceNames:references,renderNames:renders,runJson}),e=>e.code==='ENOENT');assert.equal(calls,1);
 await fs.rename(path.join(dir,'withheld.png'),path.join(dir,'walk-right.png'));
 // A review cannot approve artifacts that changed while it was evaluating the images.
 const changed=await reviewAstraArtifacts({jobDir:dir,referenceNames:references,renderNames:renders,runJson:async()=>{await fs.writeFile(path.join(dir,'model.glb'),'changed scene');return structuredClone(pass);}});
 assert.equal(changed.status,'needs_revision');assert.equal(changed.artifactsUnchanged,false);
 assert.ok(reconstructionRenderNames([{kind:'floorplan',origin:'uploaded'}]).includes('plan-overlay.png'));
 assert.equal(reconstructionRenderNames([{kind:'floorplan',origin:'generated'}]).includes('plan-overlay.png'),false);
 assert.match(reconstructionImageRole('plan-overlay.png'),/ORIGINAL FLOOR PLAN/);
 console.log('PASS: complete multi-view evidence is reviewed with explicit roles; missing evidence avoids a provider call; changed artifacts cannot pass.');
}finally{assert.ok(dir.startsWith(runtime+path.sep));await fs.rm(dir,{recursive:true,force:true});}

const events=[];let reviewCalls=0;
const bounded=await reviewWithOneRepair({review:async()=>{events.push('review');reviewCalls++;return{status:'needs_revision'};},preserve:async()=>events.push('checkpoint'),repair:async()=>events.push('repair')});
assert.equal(bounded.assessment.status,'needs_revision');assert.equal(bounded.correctionRounds,1);assert.equal(reviewCalls,2);assert.deepEqual(events,['review','checkpoint','repair','review']);
let repairCalls=0;
await assert.rejects(reviewWithOneRepair({review:async()=>{throw Error('provider unavailable');},preserve:async()=>{},repair:async()=>{repairCalls++;}}),/provider unavailable/);assert.equal(repairCalls,0);
const noRepair=await reviewWithOneRepair({review:async()=>({status:'pass'}),preserve:async()=>{throw Error('Unexpected checkpoint');},repair:async()=>{throw Error('Unexpected repair');}});assert.equal(noRepair.correctionRounds,0);
let repeatedReview=0;
const unchanged=await reviewWithOneRepair({review:async()=>({status:++repeatedReview===1?'needs_revision':'pass',reviewedArtifacts:{'model.glb':'same','preview.png':'same'}}),preserve:async()=>{},repair:async()=>{}});
assert.equal(unchanged.assessment.status,'needs_revision');assert.equal(unchanged.assessment.correctionUnchanged,true);
console.log('PASS: independent review permits one checkpointed repair only; provider failures are not automatically retried and accepted scenes incur no repair.');
