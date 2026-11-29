import * as THREE from './vendor/build/three.module.js';
const vector=v=>Array.isArray(v)&&v.length===3&&v.every(n=>Number.isFinite(n)&&Math.abs(n)<=150);
export function validWindows(value){return (Array.isArray(value)?value:[]).filter(w=>w&&vector(w.position)&&vector(w.normal)&&Math.hypot(w.normal[0],w.normal[2])>.1&&Number.isFinite(w.width)&&w.width>.05&&w.width<=30&&Number.isFinite(w.height)&&w.height>.05&&w.height<=10).sort((a,b)=>b.width*b.height-a.width*a.height).slice(0,2);}
export function validPracticals(value){return (Array.isArray(value)?value:[]).filter(p=>p&&vector(p.position)&&/^#[0-9a-f]{6}$/i.test(p.color)&&Number.isFinite(p.intensity)&&p.intensity>0&&p.intensity<=120&&Number.isFinite(p.distance)&&p.distance>=.1&&p.distance<=12).slice(0,8);}
export function configureRoomLighting({scene,model,bounds,sun,fill,hemisphere}){
  const box=bounds?.min?.length===3&&bounds?.max?.length===3?new THREE.Box3(new THREE.Vector3(...bounds.min),new THREE.Vector3(...bounds.max)):new THREE.Box3().setFromObject(model),size=box.getSize(new THREE.Vector3()),center=box.getCenter(new THREE.Vector3()),span=Math.max(1,size.x,size.z),height=Math.max(2,size.y);
  const windows=validWindows(model.userData.roomstageLighting?.windows),practicals=validPracticals(model.userData.roomstageLighting?.practicals),lights=[];
  sun.visible=!windows.length;sun.position.set(box.min.x+size.x*.15,box.min.y+height*.82,box.min.z+size.z*.12);sun.target.position.copy(center).setY(box.min.y+.6);sun.intensity=1.15;
  const half=Math.max(2,span*.75);Object.assign(sun.shadow.camera,{left:-half,right:half,top:half,bottom:-half,near:.05,far:span*4+height});sun.shadow.camera.updateProjectionMatrix();sun.shadow.normalBias=Math.min(.02,span*.001);sun.shadow.bias=-.00008;
  fill.position.set(center.x+span*.3,box.min.y+height*.65,box.max.z);fill.target.position.copy(center);fill.intensity=windows.length?.16:.22;hemisphere.intensity=windows.length?.22:.28;scene.environmentIntensity=windows.length?.48:.42;
  for(const window of windows){const normal=new THREE.Vector3(...window.normal).normalize(),light=new THREE.SpotLight('#e6efff',Math.min(700,90*window.width*window.height),span*4,Math.PI*.44,.9,2);light.position.fromArray(window.position).addScaledVector(normal,.08);light.target.position.copy(light.position).addScaledVector(normal,Math.max(2,span*.55)).setY(box.min.y+height*.35);light.castShadow=true;light.shadow.mapSize.set(1024,1024);light.shadow.bias=-.0001;light.shadow.normalBias=.015;light.shadow.camera.near=.05;scene.add(light,light.target);lights.push(light);}
  // Source-positioned fixture accents supplement window light without adding
  // shadow maps or changing scenes that do not request them in their metadata.
  for(const practical of practicals){const light=new THREE.PointLight(practical.color,practical.intensity,practical.distance,2);light.position.fromArray(practical.position);light.castShadow=false;scene.add(light);lights.push(light);}
  return {windowCount:windows.length,practicalCount:practicals.length,dispose(){for(const light of lights){scene.remove(light);if(light.target)scene.remove(light.target);light.dispose();}}};
}
