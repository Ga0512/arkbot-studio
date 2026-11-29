/** Evidence required for new reconstructions, shared by Pro and API jobs. */
import fs from 'node:fs/promises';
import path from 'node:path';
export const reconstructionRenders = ['structure.png', 'preview.png', 'walk-left.png', 'walk-right.png', 'roundtrip.png'];

export const reconstructionEvidence = `
FOCUS THE MODEL ON CONSTRUCTION AND VISUAL DECISIONS. APPLICATION CODE HANDLES DELIVERY.
1. Structure before finish: preserve the original-reference camera and source aspect ratio. Use cheap drafts to compare architecture, openings, major furniture silhouettes, proportions and supported contacts. Correct large differences before detailed surface work. A floor-plan input requires plan-overlay.png showing the modeled wall/opening projection over the ORIGINAL plan; inspect alignment and written dimensions before furnishing.
2. Finish: reference-specific fabric/wood scale, portable image PBR, plausible folds and source-like light. Keep separately recolorable regions. Do not conceal mismatches with clutter or grading. Mark exactly one native scene with scene['arkbot_native_room']=True and retain its perspective ReferenceCamera.
3. Leave the native geometry, materials, lighting and camera in memory when ready. Optional named WalkLeft/WalkRight cameras should be distinct accessible interior viewpoints. The application can choose clear walking positions if they are absent. These are validation viewpoints, not additional source observations.
4. The fixed Blender MCP finalizer saves packed scene.blend, exports ONLY the active native room, computes metadata.json camera/bounds, and renders structure.png (neutral inspection), preview.png, two walking images and the actual GLB reimport roundtrip.png. Do not author replacement delivery scripts, export/reimport scenes or large camera/metadata reports. Spend model operations on geometry and materials; a brief review.json may record observed/inferred limitations. Browser appearance remains separately unverified.
The independent review receives the app-generated evidence and any original-plan overlay. A review failure requests a bounded geometry/material correction, not another model-authored packaging process. No invented similarity scores or surveyed dimensions.
`;

export function reconstructionRenderNames(references = []) {
  return [...reconstructionRenders, ...(references.some(reference => reference.kind === 'floorplan' && reference.origin !== 'generated') ? ['plan-overlay.png'] : [])];
}

export function reconstructionImageRole(name) {
  return ({
    'structure.png': 'NEUTRAL STRUCTURE INSPECTION at the source camera; assess geometry/layout here, not final finish',
    'preview.png': 'FINAL RECONSTRUCTION at the original reference camera',
    'walk-left.png': 'FINAL WALK VIEW from a different interior eye-height camera; assess physical consistency, not pixel alignment with the source',
    'walk-right.png': 'FINAL WALK VIEW from a second distinct interior eye-height camera; assess physical consistency, not pixel alignment with the source',
    'roundtrip.png': 'EXPORTED GLB REIMPORTED INTO BLENDER at the same camera and lighting as preview.png',
    'plan-overlay.png': 'MODELED STRUCTURE projected over the ORIGINAL FLOOR PLAN; assess wall/opening alignment and visible dimensions'
  })[name] || 'RECONSTRUCTED render';
}

export async function preserveQualityCandidate(jobDir, renders) {
  const destination = path.join(jobDir, 'first-pass');
  await fs.mkdir(destination, {recursive: true});
  for (const name of ['scene.blend', 'model.glb', 'metadata.json', 'visual-review.json', 'quality-evidence.json', ...renders]) {
    try { await fs.copyFile(path.join(jobDir, name), path.join(destination, name)); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
}

/** A failed review gets one bounded repair; transport/provider errors are never retried. */
export async function reviewWithOneRepair({review, repair, preserve, onProgress = async () => {}}) {
  let assessment = await review();
  if (assessment.status !== 'needs_revision') return {assessment, correctionRounds: 0};
  const originalArtifacts = assessment.reviewedArtifacts;
  await preserve();
  await onProgress({stage: 'Correcting the differences found in the independent visual review'});
  await repair(assessment);
  await onProgress({stage: 'Reviewing the corrected reconstruction'});
  assessment = await review();
  const names = Object.keys(originalArtifacts || {});
  if (names.length && names.every(name => originalArtifacts[name] === assessment.reviewedArtifacts?.[name])) {
    assessment = {...assessment, status: 'needs_revision', correctionUnchanged: true, summary: 'The correction did not change any reviewed artifact. The previously failed candidate remains unapproved. ' + (assessment.summary || '')};
  }
  return {assessment, correctionRounds: 1};
}
