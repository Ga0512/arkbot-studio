import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {blenderCommand} from './mcp-client.mjs';
const digest=b=>createHash('sha256').update(b).digest('hex');
const fail=message=>Object.assign(Error(message),{code:'MOGE_GUIDE_REQUIRED',publicMessage:true});
const py=file=>JSON.stringify(file.replaceAll('\\','/'));
const sourceFile=new URL('./moge-guide.py',import.meta.url);
export async function stageMogeGuide(jobDir){
 const source=await fs.readFile(sourceFile);await fs.writeFile(path.join(jobDir,'moge_guide.py'),source);
 const proof={helperSha256:digest(source),manifestSha256:digest(await fs.readFile(path.join(jobDir,'moge/manifest.json')))};
 await fs.writeFile(path.join(jobDir,'moge-guide-proof.json'),JSON.stringify(proof,null,2));return proof;
}
/** Supply the reviewer the actual dependency, not a comment claiming it is safe. */
export async function verifiedMogeContext(jobDir,proof){
 const source=await fs.readFile(path.join(jobDir,'moge_guide.py')),manifest=await fs.readFile(path.join(jobDir,'moge/manifest.json'));
 if(digest(source)!==proof.helperSha256||digest(await fs.readFile(sourceFile))!==proof.helperSha256||digest(manifest)!==proof.manifestSha256)throw fail('The depth guide changed after verification. Generation was stopped.');
 const jobRoot=await fs.realpath(jobDir),data=JSON.parse(manifest);
 for(const v of data.views){const target=await fs.realpath(v.ply),relative=path.relative(path.join(jobRoot,'moge'),target);if(!relative||relative==='..'||relative.startsWith('..'+path.sep)||path.isAbsolute(relative))throw fail('The depth reference is outside this space.');}
 return `\nAPP-VERIFIED MoGe dependency: ${JSON.stringify(proof)}. This exact application-authored source is staged in the CURRENT JOB as moge_guide.py, not model-authored or an external scene/model. Its entire implementation follows so you can assess its actual reads, writes and Blender operations. Normal import of this exact module and calls to load/sample_uv/keep_camera/remove_guides are within the authorized reconstruction scope. It reads already-computed cloud PLY and writes job-local usage evidence; it performs no inference or network calls. This does not authorize other unseen modules or operations outside the job.\nVERIFIED MANIFEST (data):\n${manifest.toString()}\nFULL VERIFIED HELPER SOURCE:\n${source.toString()}\nEND VERIFIED HELPER\n`;
}
export async function initializeMogeGuide({jobDir,proof,primaryIndex,port,command=blenderCommand,reviewCode}){
 await verifiedMogeContext(jobDir,proof);
 const code=`import sys,importlib.util,json\nfrom pathlib import Path\njob=Path(${py(jobDir)})\nspec=importlib.util.spec_from_file_location('moge_guide',job/'moge_guide.py')\nmoge_guide=importlib.util.module_from_spec(spec)\nsys.modules['moge_guide']=moge_guide\nspec.loader.exec_module(moge_guide)\nguide=moge_guide.load(${primaryIndex})\nimport bpy\nbpy.context.view_layer.update()\nprint('MOGE_READY:'+json.dumps({'referenceIndex':${primaryIndex},'points':len(guide['guide'].data.vertices),'sourcePoints':moge_guide.view(${primaryIndex})['points']}))`;
 if(reviewCode){const review=await reviewCode({code,jobDir,guideEvidence:proof});await fs.writeFile(path.join(jobDir,'moge-init-review.json'),JSON.stringify(review,null,2));if(!review.allow)throw fail('The MoGe guide review was not approved. Modeling has not started.');}
 const response=await command('execute_code',{code},port),text=response.result?.result||'',at=text.indexOf('MOGE_READY:');if(at<0)throw fail('Blender did not load the MoGe guide. Modeling has not started.');
 const loaded=JSON.parse(text.slice(at+11).trim());if(loaded.referenceIndex!==primaryIndex||!(loaded.points>0))throw fail('The MoGe guide is empty. Modeling has not started.');
 const record={...proof,...loaded,initializedAt:new Date().toISOString()};await fs.writeFile(path.join(jobDir,'moge-initialized.json'),JSON.stringify(record,null,2));return record;
}
export async function assertMogeUsed({jobDir,proof,primaryIndex}){
 await verifiedMogeContext(jobDir,proof);let audit;try{audit=JSON.parse(await fs.readFile(path.join(jobDir,'moge/usage.json'),'utf8'));}catch{throw fail('The reconstruction did not demonstrate MoGe depth usage. Files have been preserved for review.');}
 const samples=(audit.samples||[]).filter(s=>s.referenceIndex===primaryIndex&&s.samples>0&&Array.isArray(s.camera_xyz)&&s.camera_xyz.length===3&&s.camera_xyz.every(Number.isFinite)&&Array.isArray(s.uv)&&s.uv.length===2&&s.uv.every(n=>Number.isFinite(n)&&n>=0&&n<=1));
 if(!(audit.loads||[]).includes(primaryIndex)||new Set(samples.map(s=>JSON.stringify(s.uv))).size<4)throw fail('More depth references are needed to check proportions. The reconstruction needs review.');
 return {primaryIndex,distinctSamples:new Set(samples.map(s=>JSON.stringify(s.uv))).size};
}
