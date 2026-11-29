import * as THREE from './vendor/build/three.module.js';
import {PLYLoader} from './vendor/examples/jsm/loaders/PLYLoader.js';

/** Recorded MoGe camera -> Blender world -> the viewer's Three Y-up world. */
export function referencePlyMatrix(rows){
 if(!Array.isArray(rows)||rows.length!==4||rows.some(row=>!Array.isArray(row)||row.length!==4||row.some(n=>!Number.isFinite(n))))throw Error('A recorded 4 × 4 alignment is required.');
 if(rows[3].some((n,i)=>Math.abs(n-(i===3?1:0))>1e-6))throw Error('Invalid reference alignment.');
 const world=new THREE.Matrix4().set(...rows.flat());if(Math.abs(world.determinant())<1e-8)throw Error('The reference alignment is singular.');
 const blenderToThree=new THREE.Matrix4().set(1,0,0,0,0,0,1,0,0,-1,0,0,0,0,0,1);
 return blenderToThree.multiply(world);
}

export class ReferencePlyComparison {
 constructor({scene,camera,onMode=()=>{},loader=new PLYLoader()}){
  this.scene=scene;this.camera=camera;this.onMode=onMode;this.loader=loader;this.mode='blender';this.model=null;this.cloud=null;this.ghost=null;this.layers=new Map();this.pairs=[];this.cameraMask=camera.layers.mask;this.generation=0;
  this.settings={pointSize:1.5,pointOpacity:.9,blenderOpacity:.28,throughSurfaces:true};
 }
 setModel(model){this.restoreModel();this.removeGhost();this.model=model;this.layers.clear();model?.traverse(node=>{if(node.isMesh)this.layers.set(node,node.layers.mask);});this.applyMode();}
 restoreModel(){for(const [node,mask]of this.layers)node.layers.mask=mask;}
 removeGhost(){if(this.ghost){this.scene.remove(this.ghost);this.ghost.traverse(node=>{if(node.isMesh)for(const material of Array.isArray(node.material)?node.material:[node.material])material.dispose();});this.ghost=null;this.pairs=[];}}
 ensureGhost(){if(this.ghost||!this.model)return;this.ghost=this.model.clone(true);this.ghost.name='Reference comparison · temporary Blender ghost';const originals=[],copies=[];this.model.traverse(n=>originals.push(n));this.ghost.traverse(n=>copies.push(n));this.pairs=originals.map((node,i)=>[node,copies[i]]);
  this.ghost.traverse(node=>{node.layers.set(2);if(node.isMesh){node.material=Array.isArray(node.material)?node.material.map(m=>m.clone()):node.material.clone();for(const material of Array.isArray(node.material)?node.material:[node.material]){material.userData.referenceBaseOpacity=material.opacity;material.transparent=true;material.depthWrite=false;}node.castShadow=false;node.receiveShadow=false;}});this.scene.add(this.ghost);
 }
 syncModel(){if(this.mode!=='overlay'||!this.ghost)return;for(const [source,copy]of this.pairs){copy.visible=source.visible;copy.position.copy(source.position);copy.quaternion.copy(source.quaternion);copy.scale.copy(source.scale);copy.matrix.copy(source.matrix);copy.matrixWorldNeedsUpdate=true;}this.ghost.updateMatrixWorld(true);}
 async load(url,rows){const matrix=referencePlyMatrix(rows),generation=++this.generation,geometry=await this.loader.loadAsync(url);
  if(generation!==this.generation){geometry.dispose();return null;}
  const position=geometry.getAttribute('position');if(!position||position.count===0||position.count>1_000_000){geometry.dispose();throw Error('Use a PLY with up to one million reference points.');}
  for(let i=0;i<position.count;i++)if(![position.getX(i),position.getY(i),position.getZ(i)].every(Number.isFinite)){geometry.dispose();throw Error('The PLY contains invalid points.');}
  geometry.setIndex(null);for(const name of Object.keys(geometry.attributes))if(!['position','color'].includes(name))geometry.deleteAttribute(name);
  geometry.computeBoundingSphere();geometry.computeBoundingBox();
  if(this.cloud){this.scene.remove(this.cloud);this.cloud.geometry.dispose();this.cloud.material.dispose();}
  const material=new THREE.PointsMaterial({vertexColors:geometry.hasAttribute('color'),color:geometry.hasAttribute('color')?'#ffffff':'#a16af3',size:this.settings.pointSize,sizeAttenuation:false,transparent:true,toneMapped:false});
  this.cloud=new THREE.Points(geometry,material);this.cloud.name='Private MoGe PLY reference';this.cloud.userData.referenceOnly=true;this.cloud.layers.set(1);this.cloud.matrixAutoUpdate=false;this.cloud.matrix.copy(matrix);this.cloud.renderOrder=10;this.scene.add(this.cloud);this.applyMode();return{points:position.count,estimatedAlignment:true};
 }
 setMode(mode){if(!['blender','ply','overlay'].includes(mode))throw Error('Choose Blender, PLY or Overlay.');if(mode!=='blender'&&!this.cloud)throw Error('Load the PLY reference first.');this.mode=mode;this.applyMode();}
 setSettings(values){const settings={...this.settings,...values};if(!Number.isFinite(settings.pointSize)||settings.pointSize<.5||settings.pointSize>8||!Number.isFinite(settings.pointOpacity)||settings.pointOpacity<.1||settings.pointOpacity>1||!Number.isFinite(settings.blenderOpacity)||settings.blenderOpacity<.05||settings.blenderOpacity>1||typeof settings.throughSurfaces!=='boolean')throw Error('Invalid reference display settings.');this.settings=settings;this.applyMode();}
 applyMode(){const {mode,settings}=this;this.restoreModel();this.camera.layers.mask=this.cameraMask;
  if(mode!=='blender'){for(const node of this.layers.keys())node.layers.set(3);if(mode==='ply')this.camera.layers.set(1);else{this.ensureGhost();this.camera.layers.enable(1);this.camera.layers.enable(2);}}
  if(this.ghost){this.ghost.visible=mode==='overlay';this.ghost.traverse(node=>{if(node.isMesh)for(const material of Array.isArray(node.material)?node.material:[node.material])material.opacity=material.userData.referenceBaseOpacity*settings.blenderOpacity;});}
  if(this.cloud){this.cloud.visible=mode!=='blender';Object.assign(this.cloud.material,{size:settings.pointSize,opacity:settings.pointOpacity,depthTest:!(mode==='overlay'&&settings.throughSurfaces),depthWrite:mode==='ply'});}
  this.syncModel();this.onMode(mode);
 }
 dispose(){this.generation++;this.restoreModel();this.removeGhost();if(this.cloud){this.scene.remove(this.cloud);this.cloud.geometry.dispose();this.cloud.material.dispose();this.cloud=null;}this.camera.layers.mask=this.cameraMask;this.mode='blender';this.onMode('blender');}
}
