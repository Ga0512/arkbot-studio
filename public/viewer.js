import {normalizeSceneSemantics} from './scene-semantics.mjs';
import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {TransformControls} from 'three/addons/controls/TransformControls.js';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';
import {EffectComposer} from 'three/addons/postprocessing/EffectComposer.js';
import {RenderPass} from 'three/addons/postprocessing/RenderPass.js';
import {SSAOPass} from 'three/addons/postprocessing/SSAOPass.js';
import {OutputPass} from 'three/addons/postprocessing/OutputPass.js';
import {updateWalk,navigationKeys} from './navigation.mjs';
import {applyPalette,materialRole,transmitsLight} from './palettes.mjs';
import {createMinimap} from './minimap.js';
import {configureRoomLighting} from './room-lighting.mjs';
import {referenceCameraHome,applyPhotoProjection} from './reference-camera.mjs';
import {sceneCatalog,validateAgentActions,applySceneActions} from './agent-scene.mjs';
import {englishObjectLabel} from './english.mjs';
import {exportRoomPly} from './ply-export.mjs';
import {ReferencePlyComparison} from './reference-ply.mjs';

const box=document.getElementById('viewer');
const renderer=new THREE.WebGLRenderer({antialias:true});
renderer.setPixelRatio(Math.min(devicePixelRatio,1.75));renderer.setClearColor('#e7e9df');
renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;
renderer.shadowMap.autoUpdate=false;renderer.shadowMap.needsUpdate=true;
renderer.toneMapping=THREE.AgXToneMapping;renderer.toneMappingExposure=1.0;
renderer.domElement.tabIndex=0;renderer.domElement.setAttribute('aria-label','3D space. Use WASD to walk; arrow keys to walk and turn.');
box.prepend(renderer.domElement);
const scene=new THREE.Scene(), camera=new THREE.PerspectiveCamera(58,1,.03,100);
let activeIntrinsics=null;
const orbit=new OrbitControls(camera,renderer.domElement);orbit.enableDamping=true;orbit.maxDistance=18;orbit.minDistance=.25;
const transform=new TransformControls(camera,renderer.domElement);transform.setMode('translate');transform.showY=false;transform.setTranslationSnap(.05);scene.add(transform.getHelper());
const hemisphere=new THREE.HemisphereLight('#f2f5f7','#a49a86',.30);scene.add(hemisphere);
const environment=new RoomEnvironment(),pmrem=new THREE.PMREMGenerator(renderer);
scene.environment=pmrem.fromScene(environment,.04).texture;scene.environmentIntensity=.35;environment.dispose();pmrem.dispose();
const sun=new THREE.DirectionalLight('#f6f8ff',1.7);sun.position.set(-.4,2.4,-6.35);sun.target.position.set(-.3,.4,-2.2);sun.castShadow=true;sun.shadow.mapSize.set(2048,2048);sun.shadow.camera.left=-4;sun.shadow.camera.right=4;sun.shadow.camera.top=5;sun.shadow.camera.bottom=-5;sun.shadow.camera.near=.1;sun.shadow.camera.far=16;sun.shadow.normalBias=.018;sun.shadow.bias=-.0001;scene.add(sun,sun.target);
const fill=new THREE.DirectionalLight('#f2f5ff',.30);fill.position.set(.2,2.4,.3);fill.target.position.set(0,1,-3.5);scene.add(fill,fill.target);
const composer=new EffectComposer(renderer);composer.addPass(new RenderPass(scene,camera));
const ao=new SSAOPass(scene,camera,512,512,16);ao.kernelRadius=.22;ao.minDistance=.0001;ao.maxDistance=.004;composer.addPass(ao);composer.addPass(new OutputPass());
const minimap=createMinimap({host:box,camera,button:document.getElementById('minimap-toggle')});
let model,metadata,home,referenceHome,selected,outline,mode='walk',dragging=false,moveEnabled=false,wallsHidden=false,highQuality=true,obstacles=[];
let selectable=[],history=[],onSelect=()=>{},savedOnce=false,editingEnabled=true;
let roomLighting;
const referenceComparison=new ReferencePlyComparison({scene,camera,onMode:mode=>{ao.enabled=highQuality&&mode==='blender';}});
export async function loadReferencePly(url,alignment){return referenceComparison.load(url,alignment);}
export function setReferenceRepresentation(mode,settings){select('');transform.detach();if(settings)referenceComparison.setSettings(settings);referenceComparison.setMode(mode);renderer.shadowMap.needsUpdate=true;}
export function setReferenceDisplay(settings){referenceComparison.setSettings(settings);}

const keys=new Set(),ray=new THREE.Raycaster(),pointer=new THREE.Vector2(),clock=new THREE.Clock();
const $=id=>document.getElementById(id);
const hint=text=>{if($('hint'))$('hint').textContent=text;};
const setActive=id=>['orbit','walk','top','reference-view'].forEach(name=>$(name)?.classList.toggle('active',name===id));
function resize(){const width=Math.max(box.clientWidth,1),height=Math.max(box.clientHeight,1);renderer.setSize(width,height);composer.setSize(width,height);applyPhotoProjection(camera,activeIntrinsics,width,height);}
new ResizeObserver(resize).observe(box);
function stateOf(object){const colors=[];object.traverse(n=>{if(n.isMesh)colors.push({name:n.name,colors:(Array.isArray(n.material)?n.material:[n.material]).map(m=>m.color?.getHexString()||null)});});return {name:object.name,position:object.position.toArray(),rotation:object.rotation.toArray().slice(0,3),scale:object.scale.toArray(),visible:object.userData.kind==='furniture'?object.visible:true,colors};}
function applyState(state){const object=selectable.find(n=>n.name===state.name);if(!object)return;if(state.position?.length===3)object.position.fromArray(state.position);if(state.rotation?.length===3)object.rotation.set(...state.rotation);if(state.scale?.length===3)object.scale.fromArray(state.scale);if(typeof state.visible==='boolean'&&object.userData.kind==='furniture')object.visible=state.visible;for(const item of state.colors||[]){const node=object.getObjectByName(item.name);if(node?.isMesh){const mats=Array.isArray(node.material)?node.material:[node.material];mats.forEach((m,i)=>{if(/^[a-f0-9]{6}$/i.test(item.colors?.[i]))m.color?.set('#'+item.colors[i]);});}}}
export function getEdits(){return {objects:selectable.map(stateOf)};}
export function canUndo(){return history.length>0&&!undoing;}
export function getAgentContext(){return sceneCatalog(selectable,{camera,selected,bounds:metadata?.bounds});}
export function applyAgentActions(actions){validateAgentActions(getAgentContext(),actions);if(!actions.length)return;snapshot([...new Set(actions.map(a=>selectable[Number(a.objectId.slice(1))]))]);applySceneActions(selectable,actions);savedOnce=false;persist();onSelect(selected);}
export function captureAgentView(){composer.render();const canvas=document.createElement('canvas'),ratio=Math.min(1,768/renderer.domElement.width);canvas.width=Math.max(1,Math.round(renderer.domElement.width*ratio));canvas.height=Math.max(1,Math.round(renderer.domElement.height*ratio));canvas.getContext('2d').drawImage(renderer.domElement,0,0,canvas.width,canvas.height);return canvas.toDataURL('image/jpeg',.65);}
export function applyEdits(data){if(Array.isArray(data?.objects)){data.objects.forEach(applyState);persist();}}
function updateObstacles(){obstacles=[];model?.updateMatrixWorld(true);for(const node of selectable){if(!node.visible)continue;if(node.userData.kind==='furniture'){const bounds=new THREE.Box3().setFromObject(node);if(bounds.min.y<1.3&&bounds.max.y>.25)obstacles.push(bounds);}else if(node.userData.kind==='wall')node.traverse(mesh=>{if(mesh.isMesh){const bounds=new THREE.Box3().setFromObject(mesh);if(bounds.min.y<1.3&&bounds.max.y>.9)obstacles.push(bounds);}});}}
function insideStart(){if(!home||!metadata?.bounds)return;const min=new THREE.Vector3().fromArray(metadata.bounds.min).add(new THREE.Vector3(.3,.3,.3)),max=new THREE.Vector3().fromArray(metadata.bounds.max).sub(new THREE.Vector3(.3,.3,.3));const desired=new THREE.Vector3().fromArray(home.position).clamp(min,max);const blocked=p=>obstacles.some(b=>p.x>b.min.x-.18&&p.x<b.max.x+.18&&p.z>b.min.z-.18&&p.z<b.max.z+.18);if(blocked(desired)){let nearest=null,distance=Infinity;const step=Math.max(.3,(max.x-min.x)/64,(max.z-min.z)/64);for(let x=min.x;x<=max.x;x+=step)for(let z=min.z;z<=max.z;z+=step){const candidate=new THREE.Vector3(x,desired.y,z);if(!blocked(candidate)&&candidate.distanceToSquared(desired)<distance){nearest=candidate;distance=candidate.distanceToSquared(desired);}}if(nearest)desired.copy(nearest);}home.position=desired.toArray();}
function persist(){try{localStorage.setItem('interior-edits-'+metadata.id,JSON.stringify(selectable.map(stateOf)));}catch{}outline?.update();updateObstacles();minimap.invalidate();renderer.shadowMap.needsUpdate=true;}
function snapshot(objects=selected?[selected]:[]){if(objects.length){history.push(objects.map(stateOf));if(history.length>50)history.shift();document.dispatchEvent(new CustomEvent('edit-history',{detail:history.length}));}}
function restoreEdits(){if(!editingEnabled)return;try{const raw=JSON.parse(localStorage.getItem('interior-edits-'+metadata.id)||'[]');raw.forEach(applyState);}catch{}}
export function selectionHandler(fn){onSelect=fn;}
export function selectionDimensions(){
  if(!selected||selected.userData.kind!=='furniture')return null;
  selected.updateWorldMatrix(true,true);const inverse=selected.matrixWorld.clone().invert(),bounds=new THREE.Box3();
  selected.traverse(node=>{if(!node.isMesh)return;if(!node.geometry.boundingBox)node.geometry.computeBoundingBox();bounds.union(node.geometry.boundingBox.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inverse,node.matrixWorld)));});
  return bounds.getSize(new THREE.Vector3()).multiply(selected.scale.clone().set(Math.abs(selected.scale.x),Math.abs(selected.scale.y),Math.abs(selected.scale.z))).toArray();
}
export function setDimensions(dimensions){
  const current=selectionDimensions();if(!current)return;if(dimensions.length!==3||dimensions.some(n=>!Number.isFinite(n)||n<.02||n>30))throw Error('Use dimensions between 0.02 and 30 meters.');
  const ratios=dimensions.map((n,i)=>n/current[i]);if(ratios.some(n=>!Number.isFinite(n)))throw Error('Could not measure this object.');
  snapshot();const bottom=new THREE.Box3().setFromObject(selected).min.y;selected.scale.multiply(new THREE.Vector3(...ratios));selected.updateWorldMatrix(true,true);selected.position.y+=bottom-new THREE.Box3().setFromObject(selected).min.y;persist();onSelect(selected);
}
export function selectionColor(){
  if(!selected)return null;let candidate=null,priority=-1;
  selected.traverse(node=>{if(!node.isMesh)return;for(const material of Array.isArray(node.material)?node.material:[node.material]){
    const role=materialRole(material),score=['fabric','accentGreen','accentTerra','wall'].includes(role)?2:1;
    if(material.color&&score>priority){candidate=material;priority=score;}
  }});return candidate?'#'+candidate.color.getHexString():null;
}
export function select(name){if(!editingEnabled&&name)return null;selected=selectable.find(n=>n.name===name)||null;if(outline){scene.remove(outline);outline.geometry.dispose();outline.material.dispose();outline=null;}transform.detach();if(selected){outline=new THREE.BoxHelper(selected,'#74906a');scene.add(outline);if(moveEnabled&&selected.userData.kind==='furniture')transform.attach(selected);}onSelect(selected);return selected;}
transform.addEventListener('dragging-changed',e=>{dragging=e.value;orbit.enabled=!e.value&&mode==='orbit';if(!e.value)persist();});
transform.addEventListener('mouseDown',()=>snapshot());
transform.addEventListener('objectChange',()=>{selected?.scale.clampScalar(.01,50);outline?.update();renderer.shadowMap.needsUpdate=true;minimap.invalidate();});
export function toggleMove(){moveEnabled=!moveEnabled;select(selected?.name);return moveEnabled;}
export function editMode(next){if(!selected||selected.userData.kind!=='furniture')return;moveEnabled=true;if(mode!=='orbit')setMode('orbit');transform.setMode(next);transform.showY=next!=='translate';transform.setRotationSnap(Math.PI/36);transform.setScaleSnap(.05);transform.attach(selected);hint('Drag the object control to edit. Undo restores the change.');}
export function hideSelection(){if(!selected)return;snapshot();selected.visible=false;persist();select('');}
export function navigationKey(code,pressed){if(!navigationKeys.has(code))return;if(pressed){if(mode!=='walk')setMode('walk');keys.add(code);}else keys.delete(code);}
export function selectionMaterials(){const materials=new Map();selected?.traverse(n=>{if(n.isMesh)for(const m of Array.isArray(n.material)?n.material:[n.material])materials.set(m.uuid,{id:m.uuid,label:englishObjectLabel(m.userData.label||m.name),color:'#'+m.color.getHexString()});});return [...materials.values()];}
export function changeColor(hex,materialId=''){if(!selected)return;if(!savedOnce){snapshot();savedOnce=true;}const sofa=selected.userData.objectType==='sofa'||/sofa/i.test(selected.name);selected.traverse(n=>{if(n.isMesh)(Array.isArray(n.material)?n.material:[n.material]).forEach(m=>{if(materialId?m.uuid===materialId:!sofa||materialRole(m)==='fabric')m.color?.set(hex);});});persist();}
export function endColorChange(){savedOnce=false;}
let undoing=false;
export async function undo(){if(undoing)return;const states=history.at(-1);if(!states)return;undoing=true;document.dispatchEvent(new CustomEvent('edit-history',{detail:0}));try{if(states.geometry)await switchAgentScene(states.geometry.url,{...states.geometry.metadata,_geometryDirty:true});else{states.forEach(applyState);persist();onSelect(selected);}history.pop();}finally{undoing=false;document.dispatchEvent(new CustomEvent('edit-history',{detail:history.length}));}}
export function setPalette(name){if(!model)return;snapshot(selectable);applyPalette(model,name);persist();onSelect(selected);}
export function toggleQuality(){highQuality=!highQuality;ao.enabled=highQuality&&referenceComparison.mode==='blender';renderer.setPixelRatio(Math.min(devicePixelRatio,highQuality?1.75:1));composer.setPixelRatio(renderer.getPixelRatio());resize();return highQuality;}
function wallVisibility(){model?.traverse(n=>{if(n.userData.kind==='ceiling')n.visible=(mode==='walk'||mode==='reference')&&!wallsHidden;else if(n.userData.kind==='wall')n.visible=!wallsHidden;});renderer.shadowMap.needsUpdate=true;}
export function toggleWalls(){wallsHidden=!wallsHidden;wallVisibility();return wallsHidden;}
export function setMode(next){
  mode=next;keys.clear();wallVisibility();orbit.enabled=next==='orbit';transform.detach();setActive(next);
  if(next!=='walk'){activeIntrinsics=null;camera.fov=58;applyPhotoProjection(camera,null,box.clientWidth,box.clientHeight);}
  if(next==='walk'){
    resetCamera(false);hint('WASD / ↑↓: walk · ←→: turn · drag: look · Shift: move faster');renderer.domElement.focus({preventScroll:true});
  }else if(next==='top'){
    const bounds=new THREE.Box3().setFromObject(model),center=bounds.getCenter(new THREE.Vector3()),size=bounds.getSize(new THREE.Vector3());camera.position.set(center.x,Math.max(size.x,size.z)*1.35,center.z);camera.up.set(0,0,-1);camera.lookAt(center.x,0,center.z);orbit.target.set(center.x,0,center.z);wallsHidden=true;wallVisibility();hint('Illustrative top view · estimated dimensions');document.dispatchEvent(new CustomEvent('wall-visibility',{detail:wallsHidden}));
  }else{
    const bounds=new THREE.Box3().setFromObject(model),center=bounds.getCenter(new THREE.Vector3()),size=bounds.getSize(new THREE.Vector3()),span=Math.max(size.x,size.z);camera.up.set(0,1,0);orbit.target.copy(center);camera.position.copy(center).add(new THREE.Vector3(span*.8,span*.65,span*.8));orbit.maxDistance=span*4;orbit.update();if(moveEnabled&&selected&&selected.userData.kind==='furniture')transform.attach(selected);hint('Drag to orbit · scroll to zoom · click to select');
  }
}
export function resetCamera(updateMode=true){
  if(!home)return;if(updateMode)mode='walk';wallsHidden=false;wallVisibility();document.dispatchEvent(new CustomEvent('wall-visibility',{detail:false}));
  camera.position.fromArray(home.position);camera.quaternion.fromArray(home.quaternion);camera.up.set(0,1,0);camera.fov=home.fov;activeIntrinsics=home.intrinsics;applyPhotoProjection(camera,activeIntrinsics,box.clientWidth,box.clientHeight);
  const forward=new THREE.Vector3(0,0,-1).applyQuaternion(camera.quaternion);orbit.target.copy(camera.position).addScaledVector(forward,3);
  if(updateMode){orbit.enabled=false;setActive('walk');hint('WASD / ↑↓: walk · ←→: turn · drag: look · Shift: move faster');}
}
export function referenceView(){
  if(!referenceHome)return;mode='reference';keys.clear();orbit.enabled=false;transform.detach();wallsHidden=false;wallVisibility();setActive('reference-view');
  camera.position.fromArray(referenceHome.position);camera.quaternion.fromArray(referenceHome.quaternion);camera.up.set(0,1,0);camera.fov=referenceHome.fov;activeIntrinsics=referenceHome.intrinsics;applyPhotoProjection(camera,activeIntrinsics,box.clientWidth,box.clientHeight);hint('Original reference angle · Walk starts navigation inside the space.');
}
let down=null,last=null;
renderer.domElement.addEventListener('pointerdown',e=>{renderer.domElement.focus({preventScroll:true});down={x:e.clientX,y:e.clientY};last=down;if(mode==='walk')renderer.domElement.setPointerCapture(e.pointerId);});
renderer.domElement.addEventListener('pointermove',e=>{if(!last||mode!=='walk'||dragging)return;const angles=new THREE.Euler().setFromQuaternion(camera.quaternion,'YXZ');angles.y-=(e.clientX-last.x)*.004;angles.x=THREE.MathUtils.clamp(angles.x-(e.clientY-last.y)*.004,-1.45,1.45);camera.quaternion.setFromEuler(angles);last={x:e.clientX,y:e.clientY};});
renderer.domElement.addEventListener('pointerup',e=>{last=null;if(!down)return;const distance=Math.hypot(e.clientX-down.x,e.clientY-down.y);down=null;if(!editingEnabled||distance>5||dragging||transform.axis)return;const rect=renderer.domElement.getBoundingClientRect();pointer.set((e.clientX-rect.left)/rect.width*2-1,-(e.clientY-rect.top)/rect.height*2+1);ray.setFromCamera(pointer,camera);const hits=ray.intersectObject(model||new THREE.Group(),true);for(const hit of hits){let visible=true;for(let ancestor=hit.object;ancestor;ancestor=ancestor.parent){if(!ancestor.visible){visible=false;break;}}if(!visible)continue;let n=hit.object;while(n&&!n.userData.editable)n=n.parent;if(n){select(n.name);return;}}select('');});
renderer.domElement.addEventListener('pointercancel',()=>{last=null;down=null;});
window.addEventListener('keydown',e=>{
  if(document.querySelector('dialog[open]'))return;
  if(e.ctrlKey||e.metaKey||e.altKey)return;
  if(/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)||e.target.isContentEditable)return;
  if(model&&navigationKeys.has(e.code)){
    e.preventDefault();if(mode!=='walk')setMode('walk');keys.add(e.code);
  }else if(e.code==='ShiftLeft')keys.add(e.code);
});
window.addEventListener('keyup',e=>keys.delete(e.code));window.addEventListener('blur',()=>keys.clear());
document.addEventListener('visibilitychange',()=>{if(document.hidden)keys.clear();});
renderer.setAnimationLoop(()=>{
  const dt=clock.getDelta();
  if(mode==='walk'&&!dragging)updateWalk(camera,keys,dt,metadata?.bounds,obstacles);
  else if(mode==='orbit')orbit.update();
  referenceComparison.syncModel();outline?.update();minimap.tick(performance.now(),mode);composer.render();
});
export async function loadScene(data){editingEnabled=data.editable!==false;const gltf=await new GLTFLoader().loadAsync(data.glb);metadata=data;select('');if(model)scene.remove(model);model=gltf.scene;normalizeSceneSemantics(model);selectable=[];model.traverse(n=>{if(n.userData.roomstageHidden)n.visible=false;if(n.isMesh){n.castShadow=!(Array.isArray(n.material)?n.material:[n.material]).some(transmitsLight);n.receiveShadow=true;n.material=Array.isArray(n.material)?n.material.map(m=>m.clone()):n.material.clone();for(const material of Array.isArray(n.material)?n.material:[n.material]){material.userData.originalColor=material.userData.originalColor||'#'+material.color.getHexString();material.userData.surfaceRole=materialRole(material);material.envMapIntensity=material.name.includes('TV') ? .25 : 1;for(const texture of [material.map,material.normalMap,material.roughnessMap])if(texture)texture.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());}}if(n.userData.editable)selectable.push(n);});scene.add(model);model.updateMatrixWorld(true);referenceComparison.setModel(model);roomLighting?.dispose();roomLighting=configureRoomLighting({scene,model,bounds:data.bounds,sun,fill,hemisphere});const source=gltf.cameras.find(c=>c.name==='ReferenceCamera')||gltf.cameras[0];home=referenceCameraHome(data,source);referenceHome=structuredClone(home);activeIntrinsics=home.intrinsics;minimap.setScene(model);restoreEdits();updateObstacles();insideStart();wallVisibility();resize();resetCamera();$('empty')?.classList.add('hidden');if($('scene-info'))$('scene-info').textContent=editingEnabled?selectable.length+' editable elements':'3D tour';return selectable.map(n=>({name:n.name,label:englishObjectLabel(n.userData.label||n.name),kind:n.userData.kind}));}
async function switchAgentScene(url,data){const pose={position:camera.position.clone(),quaternion:camera.quaternion.clone(),up:camera.up.clone(),mode,wallsHidden,intrinsics:activeIntrinsics,target:orbit.target.clone()},name=selected?.name;const items=await loadScene({...data,glb:url});camera.position.copy(pose.position);camera.quaternion.copy(pose.quaternion);camera.up.copy(pose.up);mode=pose.mode;wallsHidden=pose.wallsHidden;activeIntrinsics=pose.intrinsics;orbit.target.copy(pose.target);orbit.enabled=mode==='orbit';wallVisibility();resize();setActive(mode==='reference'?'reference-view':mode);select(name);persist();document.dispatchEvent(new CustomEvent('scene-updated',{detail:items}));document.dispatchEvent(new CustomEvent('scene-revision',{detail:geometryState()}));return items;}
export function sceneRevision(){return metadata?.agentRevision||null;}
export function geometryState(){return {url:metadata.glb,id:metadata.id,revision:sceneRevision(),dirty:metadata._geometryDirty===true};}
export function geometryDirty(){return metadata?._geometryDirty===true;}
export function markGeometrySaved(){metadata._geometryDirty=false;document.dispatchEvent(new CustomEvent('scene-geometry-saved'));}
export async function restoreAgentGeometry(state){await switchAgentScene(state.url,{...metadata,id:state.id,agentRevision:state.revision,_geometryDirty:true});}
export async function replaceAgentScene(result,{restoring=false}={}){const old={...metadata},revision={id:result.id,url:result.sceneUrl,baselineUrl:result.baselineUrl,previewUrl:result.previewUrl,blendUrl:result.blendUrl};await switchAgentScene(result.sceneUrl,{...metadata,id:metadata.id.split('@agent:')[0]+'@agent:'+result.id,agentRevision:revision,_geometryDirty:true});if(!restoring){history.push({geometry:{url:result.baselineUrl,metadata:old}});if(history.length>50)history.shift();document.dispatchEvent(new CustomEvent('edit-history',{detail:history.length}));}}
export async function exportAgentGlb(){if(!model)throw Error('The scene has not loaded yet.');transform.detach();const previous=[];model.traverse(n=>{previous.push([n,n.visible,n.userData.roomstageHidden,n.userData.agentObjectId]);if(['floor','wall','ceiling'].includes(n.userData.kind))n.visible=true;n.userData.roomstageHidden=!n.visible;});selectable.forEach((n,i)=>n.userData.agentObjectId='o'+i);try{return await new GLTFExporter().parseAsync(model,{binary:true,onlyVisible:false});}finally{for(const[n,visible,hidden,id]of previous){n.visible=visible;if(hidden===undefined)delete n.userData.roomstageHidden;else n.userData.roomstageHidden=hidden;if(id===undefined)delete n.userData.agentObjectId;else n.userData.agentObjectId=id;}select(selected?.name);}}
export async function downloadGlb(){if(!model)return;transform.detach();const hidden=[];model.traverse(n=>{if(n.userData.kind==='wall'||n.userData.kind==='ceiling'){hidden.push([n,n.visible]);n.visible=true;}});let buffer;try{buffer=await new GLTFExporter().parseAsync(model,{binary:true,onlyVisible:true});}finally{hidden.forEach(([n,v])=>n.visible=v);select(selected?.name);}const url=URL.createObjectURL(new Blob([buffer],{type:'model/gltf-binary'}));const a=document.createElement('a');a.href=url;a.download='ambiente-arkbot.glb';a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);}
export async function downloadPly(){if(!model)throw Error('The scene has not loaded yet.');transform.detach();const hidden=[];model.traverse(n=>{if(n.userData.kind==='wall'||n.userData.kind==='ceiling'){hidden.push([n,n.visible]);n.visible=true;}});let buffer;try{buffer=await exportRoomPly(model);}finally{hidden.forEach(([n,v])=>n.visible=v);select(selected?.name);}const url=URL.createObjectURL(new Blob([buffer],{type:'application/octet-stream'})),a=document.createElement('a');a.href=url;a.download='arkbot-room.ply';a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);}
