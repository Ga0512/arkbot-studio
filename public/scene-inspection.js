import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {PLYLoader} from 'three/addons/loaders/PLYLoader.js';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';
import {referencePlyMatrix} from './reference-ply.mjs';
import {referenceCameraHome,applyPhotoProjection} from './reference-camera.mjs';
import {configureRoomLighting} from './room-lighting.mjs';
import {navigationKeys,updateWalk} from './navigation.mjs';
import {disposeSparkRenderer} from './spark-lifecycle.mjs';

const $=id=>document.getElementById(id), params=new URLSearchParams(location.search);
const modes=new Set(['blender','ply','splats','overlay']);
let mode=modes.has(params.get('view'))?params.get('view'):'blender';
let overlaySource='ply',navigation='orbit',disposed=false,revision=0,demo,home,activeIntrinsics;
let model,cloud,splat,splatQuality,lighting,ghost,spark,renderer,controls,resizeObserver,scene,camera,environmentMap;
const pending=new Map(),keys=new Set(),originalMaterials=new Map();
let counts={};

function status(message){$('status').textContent=message;}
function busy(message){$('loading').hidden=false;$('loading').textContent=message;}
function safeAsset(value){
 if(typeof value!=='string'||!value)throw Error('This example has no matching inspection asset.');
 const url=new URL(value,location.origin);
 if(url.origin!==location.origin||!['http:','https:'].includes(url.protocol))throw Error('Inspection assets must be hosted by ArkBot.');
 return url.href;
}
async function json(url){const response=await fetch(safeAsset(url));if(!response.ok)throw Error('The inspection asset is unavailable.');return response.json();}
function once(key,load){if(!pending.has(key)){const promise=load().catch(error=>{pending.delete(key);throw error;});pending.set(key,promise);}return pending.get(key);}
function disposeModel(object){const geometries=new Set(),materials=new Set(),textures=new Set();object?.traverse(node=>{if(node.geometry)geometries.add(node.geometry);for(const material of node.material?(Array.isArray(node.material)?node.material:[node.material]):[]){materials.add(material);for(const value of Object.values(material))if(value?.isTexture)textures.add(value);}});for(const item of [...geometries,...materials,...textures])item.dispose();}
function restoreMaterials(){for(const [node,material]of originalMaterials)node.material=material;}
function makeGhostMaterials(){if(ghost)return;ghost=new Map();model.traverse(node=>{if(!node.isMesh)return;originalMaterials.set(node,node.material);const copies=(Array.isArray(node.material)?node.material:[node.material]).map(material=>{const copy=material.clone();copy.transparent=true;copy.opacity=.22;copy.depthWrite=false;return copy;});ghost.set(node,Array.isArray(node.material)?copies:copies[0]);});}

async function loadModel(){return once('model',async()=>{
 const gltf=await new GLTFLoader().loadAsync(safeAsset(demo.model));
 if(disposed){disposeModel(gltf.scene);return null;}
 model=gltf.scene;model.visible=false;
 model.traverse(node=>{if(node.userData.roomstageHidden)node.visible=false;if(node.isMesh){node.castShadow=true;node.receiveShadow=true;for(const material of Array.isArray(node.material)?node.material:[node.material])for(const texture of [material.map,material.normalMap,material.roughnessMap])if(texture)texture.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());}});
 scene.add(model);model.updateMatrixWorld(true);
 lighting=configureRoomLighting({scene,model,bounds:demo.bounds,sun,fill,hemisphere});
 renderer.shadowMap.needsUpdate=true;return model;
});}
async function alignment(){return once('alignment',async()=>{
 const value=await json(demo.inspection.alignment);
 return referencePlyMatrix(value.mogeCameraToBlenderWorld);
});}
async function loadPoints(){return once('points',async()=>{
 // Validate the recorded transform before allocating the large geometry.
 const matrix=await alignment();
 const geometry=await new PLYLoader().loadAsync(safeAsset(demo.inspection.pointCloud));
 if(disposed){geometry.dispose();return null;}
 const position=geometry.getAttribute('position');
 if(!position||!position.count||position.count>1_000_000){geometry.dispose();throw Error('The reference point cloud is too large or empty.');}
 for(let i=0;i<position.count;i++)if(!Number.isFinite(position.getX(i))||!Number.isFinite(position.getY(i))||!Number.isFinite(position.getZ(i))){geometry.dispose();throw Error('The reference cloud has invalid coordinates.');}
 geometry.setIndex(null);for(const name of Object.keys(geometry.attributes))if(!['position','color'].includes(name))geometry.deleteAttribute(name);
 const material=new THREE.PointsMaterial({size:Number($('point-size').value),sizeAttenuation:false,vertexColors:geometry.hasAttribute('color'),color:0xffffff,transparent:true,opacity:.9,toneMapped:false});
 cloud=new THREE.Points(geometry,material);cloud.name='Original MoGe camera point cloud';cloud.matrixAutoUpdate=false;cloud.matrix.copy(matrix);cloud.visible=false;cloud.renderOrder=10;scene.add(cloud);counts.points=position.count;return cloud;
});}
async function loadSplats(){
 const quality=$('splat-quality').value;
 return once('splats:'+quality,async()=>{
 const [{SplatMesh,SparkRenderer},matrix]=await Promise.all([import('./vendor/spark/spark.module.js'),alignment()]);
 if(disposed)return null;
 if(!spark){spark=new SparkRenderer({renderer});scene.add(spark);}
 const source=quality==='mobile'&&demo.inspection.splatsMobile?demo.inspection.splatsMobile:demo.inspection.splats;
 const mesh=new SplatMesh({url:safeAsset(source)});mesh.visible=false;
 try{await mesh.initialized;}catch(error){mesh.dispose();throw error;}
 if(disposed){mesh.dispose();return null;}
 mesh.name='Initialized Gaussian reference · '+quality;mesh.matrixAutoUpdate=false;mesh.matrix.copy(matrix);scene.add(mesh);
 counts[quality]=mesh.numSplats;return {mesh,quality};
 });
}
function hasCloud(){return Boolean(demo?.inspection?.pointCloud&&demo?.inspection?.alignment);}
function hasSplats(){return Boolean(demo?.inspection?.splats&&demo?.inspection?.alignment);}
function applyVisible(){
 restoreMaterials();if(model)model.visible=mode==='blender'||mode==='overlay';
 if(cloud)cloud.visible=mode==='ply'||(mode==='overlay'&&overlaySource==='ply');
 for(const [key,promise]of pending)if(key.startsWith('splats:'))promise.then(value=>{if(value?.mesh)value.mesh.visible=!disposed&&value.mesh===splat&&(mode==='splats'||mode==='overlay'&&overlaySource==='splats');}).catch(()=>{});
 if(mode==='overlay'&&model){makeGhostMaterials();for(const [node,material]of ghost)node.material=material;}
 if(cloud){cloud.material.depthTest=mode!=='overlay';cloud.material.depthWrite=mode!=='overlay';}
 $('overlay-setting').hidden=mode!=='overlay';$('size-setting').hidden=!(mode==='ply'||mode==='overlay'&&overlaySource==='ply');
 $('quality-setting').hidden=!(mode==='splats'||mode==='overlay'&&overlaySource==='splats');
 for(const button of document.querySelectorAll('[data-view]'))button.setAttribute('aria-pressed',String(button.dataset.view===mode));
 const label=mode==='ply'?`${counts.points?.toLocaleString('en-US')||'—'} source points`:mode==='splats'||mode==='overlay'&&overlaySource==='splats'?`${counts[splatQuality]?.toLocaleString('en-US')||'—'} initialized Gaussians`:mode==='overlay'?'Estimated alignment · shared camera':'Read-only Blender reconstruction';status(label);
}
async function setMode(next){
 if(!modes.has(next))return;const current=++revision;mode=next;busy('Loading '+(next==='ply'?'source points':next==='splats'?'Gaussian splats':next==='overlay'?'comparison':'Blender scene')+'…');
 // Hide the previous representation immediately; async completions may only reveal the latest choice.
 applyVisible();
 try{
 const needPoints=next==='ply'||next==='overlay'&&overlaySource==='ply';
 const needSplats=next==='splats'||next==='overlay'&&overlaySource==='splats';
 if((needPoints&&!hasCloud())||(needSplats&&!hasSplats()))throw Error('This example has no matching reference data.');
 const requests=[];if(next==='blender'||next==='overlay')requests.push(loadModel());if(needPoints)requests.push(loadPoints());if(needSplats)requests.push(loadSplats());
 const loaded=await Promise.all(requests);if(disposed||current!==revision)return;
 const gaussian=loaded.find(value=>value?.mesh);if(gaussian){splat=gaussian.mesh;splatQuality=gaussian.quality;}
 applyVisible();$('loading').hidden=true;
 const query=new URLSearchParams();query.set('id',demo.id);query.set('view',mode);history.replaceState(null,'',location.pathname+'?'+query);
 }catch(error){if(disposed||current!==revision)return;busy(error.message||'The scene could not be loaded.');status('Try another representation.');}
}
function resetCamera(){if(!home)return;keys.clear();camera.position.fromArray(home.position);camera.quaternion.fromArray(home.quaternion);camera.up.set(0,1,0);camera.fov=home.fov;activeIntrinsics=home.intrinsics;const forward=new THREE.Vector3(0,0,-1).applyQuaternion(camera.quaternion);controls.target.copy(camera.position).addScaledVector(forward,3);controls.update();resize();}
function resize(){if(!renderer)return;const box=$('viewport');renderer.setSize(Math.max(1,box.clientWidth),Math.max(1,box.clientHeight));applyPhotoProjection(camera,activeIntrinsics,box.clientWidth,box.clientHeight);}
function setNavigation(next){navigation=next;keys.clear();controls.enabled=next==='orbit';$('orbit').setAttribute('aria-pressed',String(next==='orbit'));$('walk').setAttribute('aria-pressed',String(next==='walk'));$('touch-walk').hidden=next!=='walk';$('hint').textContent=next==='walk'?'Drag to look. WASD / arrows or the on-screen buttons to walk. Q / E move vertically.':'Drag to orbit. Scroll or pinch to zoom. WASD and arrow keys to move.';}
let drag=null;
function pointerMove(event){if(!drag||navigation!=='walk'||drag.id!==event.pointerId)return;const dx=event.clientX-drag.x,dy=event.clientY-drag.y;drag={id:event.pointerId,x:event.clientX,y:event.clientY};const euler=new THREE.Euler().setFromQuaternion(camera.quaternion,'YXZ');euler.y-=dx*.003;euler.x=THREE.MathUtils.clamp(euler.x-dy*.003,-1.45,1.45);camera.quaternion.setFromEuler(euler);}
let sun,fill,hemisphere;
async function initialize(){
 try{
 const id=params.get('id');if(!id||!/^[a-zA-Z0-9_-]{1,100}$/.test(id))throw Error('Choose an example from the ArkBot gallery.');
 const data=await json('/api/gallery');demo=data.demos?.find(item=>item.id===id);if(!demo)throw Error('This example is not available.');
 document.title=demo.title+' · ArkBot inspection';
 for(const button of document.querySelectorAll('[data-view]')){button.disabled=button.dataset.view==='ply'&&!hasCloud()||button.dataset.view==='splats'&&!hasSplats()||button.dataset.view==='overlay'&&!hasCloud()&&!hasSplats();button.addEventListener('click',()=>setMode(button.dataset.view));}
 $('overlay-source').querySelector('[value=ply]').disabled=!hasCloud();$('overlay-source').querySelector('[value=splats]').disabled=!hasSplats();if(!hasCloud()&&hasSplats()){overlaySource='splats';$('overlay-source').value='splats';}
 if(!demo.inspection?.splatsMobile){$('splat-quality').value='full';$('splat-quality').querySelector('[value=mobile]').disabled=true;}
 renderer=new THREE.WebGLRenderer({antialias:true});renderer.setPixelRatio(Math.min(devicePixelRatio,1.5));renderer.setClearColor('#e7e9df');renderer.toneMapping=THREE.AgXToneMapping;renderer.toneMappingExposure=1;renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;renderer.shadowMap.autoUpdate=false;
 renderer.domElement.tabIndex=0;renderer.domElement.setAttribute('aria-label','Read-only 3D comparison. WASD and arrow keys move the camera.');$('viewport').prepend(renderer.domElement);
 scene=new THREE.Scene();camera=new THREE.PerspectiveCamera(58,1,.03,150);home=referenceCameraHome(demo);
 controls=new OrbitControls(camera,renderer.domElement);controls.enableDamping=false;controls.minDistance=.05;controls.maxDistance=30;
 const environment=new RoomEnvironment(),pmrem=new THREE.PMREMGenerator(renderer);environmentMap=pmrem.fromScene(environment);scene.environment=environmentMap.texture;environment.dispose();pmrem.dispose();
 hemisphere=new THREE.HemisphereLight('#f2f5f7','#a49a86',.3);sun=new THREE.DirectionalLight('#f6f8ff',1.7);fill=new THREE.DirectionalLight('#fff4e7',.22);sun.castShadow=true;sun.shadow.mapSize.set(2048,2048);scene.add(hemisphere,sun,sun.target,fill,fill.target);
 resizeObserver=new ResizeObserver(resize);resizeObserver.observe($('viewport'));resetCamera();
 $('reset').addEventListener('click',resetCamera);$('orbit').addEventListener('click',()=>setNavigation('orbit'));$('walk').addEventListener('click',()=>setNavigation('walk'));
 $('overlay-source').addEventListener('change',()=>{overlaySource=$('overlay-source').value;setMode(mode);});$('splat-quality').addEventListener('change',()=>setMode(mode));$('point-size').addEventListener('input',()=>{if(cloud)cloud.material.size=Number($('point-size').value);});
 const canvas=renderer.domElement;
 canvas.addEventListener('webglcontextlost',event=>{event.preventDefault();keys.clear();renderer.setAnimationLoop(null);busy('The graphics context was interrupted. Reload this preview to continue.');});
 canvas.addEventListener('pointerdown',event=>{canvas.focus();if(navigation==='walk'){drag={id:event.pointerId,x:event.clientX,y:event.clientY};canvas.setPointerCapture(event.pointerId);}});canvas.addEventListener('pointermove',pointerMove);for(const name of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(name,()=>{drag=null;});
 canvas.addEventListener('keydown',event=>{if(navigationKeys.has(event.code)||event.code==='ShiftLeft'){event.preventDefault();keys.add(event.code);}});canvas.addEventListener('keyup',event=>keys.delete(event.code));canvas.addEventListener('blur',()=>keys.clear());window.addEventListener('blur',()=>keys.clear());
 for(const button of document.querySelectorAll('[data-key]')){button.addEventListener('pointerdown',event=>{event.preventDefault();button.setPointerCapture(event.pointerId);keys.add(button.dataset.key);});for(const name of ['pointerup','pointercancel','lostpointercapture'])button.addEventListener(name,()=>keys.delete(button.dataset.key));}
 const clock=new THREE.Clock();renderer.setAnimationLoop(()=>{if(disposed)return;const dt=clock.getDelta();if(keys.size){updateWalk(camera,keys,dt);if(navigation==='orbit'){const forward=new THREE.Vector3(0,0,-1).applyQuaternion(camera.quaternion);controls.target.copy(camera.position).addScaledVector(forward,3);}}if(controls.enabled)controls.update();renderer.render(scene,camera);});
 await setMode(mode);
 }catch(error){busy(error.message||'The 3D inspector could not start.');status('Open a supported example from the gallery.');}
}
function dispose(){if(disposed)return;disposed=true;revision++;keys.clear();renderer?.setAnimationLoop(null);resizeObserver?.disconnect();controls?.dispose();lighting?.dispose();restoreMaterials();if(ghost)for(const value of ghost.values())for(const material of Array.isArray(value)?value:[value])material.dispose();disposeModel(model);if(cloud){cloud.geometry.dispose();cloud.material.dispose();}for(const [key,promise]of pending)if(key.startsWith('splats:'))promise.then(value=>value?.mesh?.dispose()).catch(()=>{});disposeSparkRenderer(spark);environmentMap?.dispose();renderer?.dispose();}
window.addEventListener('pagehide',dispose,{once:true});
initialize();
