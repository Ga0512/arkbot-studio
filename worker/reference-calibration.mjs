import fs from 'node:fs/promises';
import path from 'node:path';

/** Supply the inspected upstream camera workflow when its numerical packages are installed. */
export async function referenceCalibration(root){
 const toolkit=path.join(root,'worker/vendor/ref2scene'),dependencies=path.resolve(process.env.ARKBOT_REFERENCE_DEPS_DIR||path.join(root,'runtime/reference-deps'));
 const origin=JSON.parse(await fs.readFile(path.join(toolkit,'ORIGIN.json'),'utf8'));
 let numericalDependenciesAvailable=true;
 try{await Promise.all(['scipy/__init__.py','PIL/__init__.py','cv2/__init__.py'].map(file=>fs.access(path.join(dependencies,file))));}catch{numericalDependenciesAvailable=false;}
 const clean=value=>value.replaceAll('\\','/');
 const dependencyScope=numericalDependenciesAvailable?` and installed numerical dependencies at ${clean(dependencies)}`:'';
 const cameraGuidance=numericalDependenciesAvailable
  ?`Before detailed modeling, use the actual r2s.camera detect_lines, fit, residuals, blender_params and overlay functions. Inspect the numbered line image with Blender MCP before selecting real orthogonal architectural lines. Record source annotations and explicitly assumed scale anchors. Inspect residuals and parameter identifiability, compare level/lens-shift versus free camera when justified, and verify Blender's world_to_camera_view against the solver. Save camera-fit.json with assumptions, residuals, uncertainty and source provenance ${JSON.stringify({repository:origin.repository,commit:origin.commit})}. Do not accept a numerically plausible camera without checking the reference overlay. Use inexpensive drafts and actual visible mesh silhouettes before detailed modeling or texture work. Save camera.intrinsics as {imageSize:[W,H],principalPoint:[cx,cy],focalLengthPixels:f} in metadata, alongside the Three Y-up camera pose and vertical fov. Include camera.up from the camera world-space local +Y direction, converted to Three Y-up, to preserve fitted roll.\n\nUpstream camera documentation:\n${await fs.readFile(path.join(toolkit,'docs/CAMERA.md'),'utf8')}`
  :`The optional numerical camera-fitting packages are not installed in this processor. Do not import r2s.camera or claim a solver fit. Match the visible reference directly with Blender camera controls, compare a render overlay against the source photo, and record any assumed focal length or scale. This does not prevent ordinary single-photo modeling.`;
 return {
  provenance:{repository:origin.repository,commit:origin.commit,license:origin.license},
  readScope:`The pinned MIT camera helper at ${clean(toolkit)} (r2s/__init__.py, camera.py, project.py, report.py, docs/CAMERA.md and ORIGIN.json)${dependencyScope} are authorized task inputs. Add these directories to sys.path inside Blender as needed. No other external code or scene templates are authorized.`,
  guidance:cameraGuidance
 };
}
