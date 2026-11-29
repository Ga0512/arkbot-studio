import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {runAstraMcp} from '../worker/astra-mcp.mjs';
import {reviewAstraArtifacts} from '../worker/visual-quality.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const active=path.join(root,'runtime/astra-sofa-active.json');
const skillFile=path.join(root,'worker/skills/photo-faithful-blender/SKILL.md');
if(process.argv.includes('--prepare')){
 const source=path.join(root,'demo-source/living-astra-mcp');
 const jobDir=path.join(root,'runtime/jobs','astra-sofa-'+randomUUID());
 await fs.mkdir(path.join(jobDir,'textures'),{recursive:true});
 for(const [from,to] of [['scene.blend','baseline.blend'],['model.glb','baseline.glb'],['preview.png','before.png'],['reference.jpg','reference.jpg'],['metadata.json','baseline-metadata.json']])await fs.copyFile(path.join(source,from),path.join(jobDir,to));
 const previous=JSON.parse(await fs.readFile(path.join(root,'runtime/astra-mcp-active.json'),'utf8'));
 for(const entry of await fs.readdir(previous.jobDir,{withFileTypes:true}))if(entry.isFile()&&/\.png$/i.test(entry.name)&&entry.name!=='preview.png')await fs.copyFile(path.join(previous.jobDir,entry.name),path.join(jobDir,entry.name));
 for(const name of ['rough_linen-diff.jpg','rough_linen-nor_gl.jpg','rough_linen-rough.jpg','oak_veneer_01-nor_gl.jpg','oak_veneer_01-rough.jpg'])await fs.copyFile(path.join(root,'worker/assets',name),path.join(jobDir,'textures',name));
 const skill=await fs.readFile(skillFile,'utf8');await fs.writeFile(path.join(jobDir,'generation-skill.md'),skill);
 const settings={jobDir,port:9884,reference:path.join(jobDir,'reference.jpg'),skills:[{name:'photo-faithful-blender',sha256:createHash('sha256').update(skill).digest('hex')}]};
 await fs.writeFile(active,JSON.stringify(settings,null,2));console.log(JSON.stringify({prepared:true,...settings}));
}else{
 const job=JSON.parse(await fs.readFile(active,'utf8')),dir=job.jobDir.replaceAll('\\','/'),skill=await fs.readFile(path.join(job.jobDir,'generation-skill.md'),'utf8');
 if(createHash('sha256').update(skill).digest('hex')!==job.skills[0].sha256)throw Error('Generation skill changed after preparation.');
 const prompt=`Refine ONLY THE SOFA in the attached room photograph using Blender MCP. This is a focused visual-fidelity experiment with the existing room authored by GPT-6 Astra. Use only gpt-6-astra and the three supplied Blender tools. All actual scene code is yours. No SceneSpec, catalog templates, external models, generators, network, subprocesses, shell commands, package installation or subagents.
Your private input/output directory is ${dir}. You may open baseline.blend and read its existing scene data and the provided reference.jpg, baseline-metadata.json, before.png, generated PNG textures and the provided CC0 PBR maps in textures/. These baseline assets are the prior Astra MCP result, not an external model. Remap image file paths by basename to this directory (or textures/) after opening the baseline; do not read unrelated files. Write only inside this directory. Importing bpy/math/numpy/Python standard library for this Blender work is allowed.
Apply this project skill as task guidance:
${skill}
The sofa currently looks like smooth inflated rounded boxes. The photo has a particular low continuous grey upholstered L/chaise silhouette, thinner construction, separate cushion edges and small feet. Study it yourself rather than trusting this summary. Keep the architecture, stairs, other furniture, room camera, layout and their editable metadata intact. You may replace sofa meshes within its existing semantic parent, while keeping its intended placement. Remap old helper variables pointing to the prior job before any reuse. Each MCP code namespace is fresh.
Start by opening baseline.blend, describing the observed sofa and recording a reference-analysis.json with normalized silhouette landmarks and uncertainties. Produce a source crop of the sofa and a corresponding baseline render crop, and VIEW them using blender_view_render(imageName). Use Blender/Python image buffers for analysis crops; no new image generation. Compare shapes before materials. Save checkpoints. Model the upholstery's specific profile, seat/arm/back thickness, chaise, feet, cushion boundaries, modest seams and believable fabric. Match the photo without making a different sofa. Avoid overly thick piping and oversmoothed blob cushions.
Use draft Cycles renders around 900px/16 samples with 8 CPU threads. After each meaningful correction, inspect source/render comparisons and close-ups with the image tool. Aim for 2-3 focused correction rounds; preserve the best version. Keep original camera framing for comparisons. Do not redesign the room lighting to hide errors. Save final preview.png and comparison.png (source, before and after) with legible equal-scale crops. Final preview keeps 1200x772 and 32 adaptive samples/denoising. 45-minute hard budget; prioritize actual artifacts and verification over prolonged planning. The image tool supports job-local PNG/JPEG basenames; use it repeatedly on the comparisons, not just the full frame.
Deliver scene.blend with packed textures, model.glb with export_extras and real editable groups/image PBR materials, metadata.json with the same bounds/camera and count or list of editableObjects, model:'gpt-6-astra',method:'direct-blender-mcp', notes in Portuguese about remaining visual differences, and review.json reporting what you actually checked. Keep textures portable: UV albedo, normal and roughness, not Blender-only procedural shaders. Verify no accidental non-sofa geometry/transform changes by comparing against a before snapshot. Check sofa contacts, intersections and multi-view silhouette. Reimport the GLB into a TEMPORARY Blender scene and render a roundtrip.png with the reference camera and equivalent lighting, view it, then restore/save the native scene. Do not overwrite the native scene with the imported GLB. Preserve the original scene even if export verification fails.
Windows glTF ORM encoding may need an authorized job-local transient folder rather than the restricted system TemporaryDirectory. Final report should be candid: editable approximate reconstruction, not an exact survey or automatic claim of photorealism. Finish after saving and inspecting the files.`;
 await runAstraMcp({jobDir:job.jobDir,prompt,referencePath:job.reference,port:job.port,skills:job.skills,timeoutMs:45*60*1000});
 const review=await reviewAstraArtifacts({jobDir:job.jobDir,scope:'complete interior after a sofa-only refinement; distinguish improvements to the sofa from remaining defects elsewhere'});
 console.log(JSON.stringify({artifacts:job.jobDir,visualStatus:review.status,summary:review.summary}));
}
