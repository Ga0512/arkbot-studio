import {validateAgentActions as validateCatalogActions} from './agent-catalog.mjs';
import * as THREE from './vendor/build/three.module.js';
const finiteTriple=v=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite);
export function materialSlots(object){
 const slots=new Map();object.traverse(n=>{if(!n.isMesh)return;for(const m of Array.isArray(n.material)?n.material:[n.material]){if(!m.color)continue;const key=(m.name||'Material')+'|'+(m.userData?.originalColor||'');if(!slots.has(key))slots.set(key,{id:'m'+slots.size,name:m.name||'Material',color:'#'+m.color.getHexString(),materials:[]});slots.get(key).materials.push(m);}});return [...slots.values()];
}
export function objectDimensions(object){
 object.updateWorldMatrix(true,true);const inverse=object.matrixWorld.clone().invert(),box=new THREE.Box3();
 object.traverse(n=>{if(!n.isMesh)return;if(!n.geometry.boundingBox)n.geometry.computeBoundingBox();box.union(n.geometry.boundingBox.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inverse,n.matrixWorld)));});
 return box.getSize(new THREE.Vector3()).multiply(new THREE.Vector3(Math.abs(object.scale.x),Math.abs(object.scale.y),Math.abs(object.scale.z))).toArray();
}
export function sceneCatalog(objects,{camera,selected,bounds}={}){
 return {objects:objects.map((object,i)=>({id:'o'+i,name:object.name,label:object.userData.label||object.name,kind:object.userData.kind||'furniture',selected:object===selected,visible:object.userData.kind==='furniture'?object.visible:true,position:object.position.toArray(),rotation:object.rotation.toArray().slice(0,3),dimensions:objectDimensions(object),materials:materialSlots(object).map(({materials,...slot})=>slot)})),camera:camera?{position:camera.position.toArray(),direction:camera.getWorldDirection(new THREE.Vector3()).toArray()}:null,bounds:bounds||null};
}
/** Validate the whole batch before any scene mutation. Unknown objects never get created. */
export function validateAgentActions(catalog,actions){return validateCatalogActions(catalog,actions);}
export function applySceneActions(objects,actions){
 validateAgentActions(sceneCatalog(objects),actions);
 for(const a of actions){const object=objects[Number(a.objectId.slice(1))];
  if(a.type==='color'){for(const slot of materialSlots(object))if(a.materialIds.includes(slot.id))for(const material of slot.materials)material.color.set(a.color);}
  if(a.type==='move')object.position.fromArray(a.position);
  if(a.type==='rotate')object.rotation.set(...a.rotation);
  if(a.type==='resize'){const dimensions=objectDimensions(object),bottom=new THREE.Box3().setFromObject(object).min.y;object.scale.multiply(new THREE.Vector3(...a.dimensions.map((n,i)=>n/dimensions[i])));object.updateWorldMatrix(true,true);object.position.y+=bottom-new THREE.Box3().setFromObject(object).min.y;}
  if(a.type==='visibility')object.visible=a.visible;
 }
}
