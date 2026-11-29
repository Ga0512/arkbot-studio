import * as THREE from './vendor/build/three.module.js';
import {PLYExporter} from './vendor/examples/jsm/exporters/PLYExporter.js';

const linear=value=>value<=.04045?value/12.92:((value+.055)/1.055)**2.4;
const nextTask=()=>new Promise(resolve=>setTimeout(resolve,0));

function textureSampler(texture,cache,canvasFactory){
 if(!texture?.image)throw Error('A texture is not ready. Wait for the space to finish loading.');if(cache.has(texture))return cache.get(texture);
 const image=texture.image,width=image.width||image.videoWidth,height=image.height||image.videoHeight;
 if(!width||!height)throw Error('A texture is not ready. Wait for the space to finish loading.');
 const ratio=Math.min(1,1024/Math.max(width,height)),canvas=canvasFactory(Math.max(1,Math.round(width*ratio)),Math.max(1,Math.round(height*ratio))),context=canvas.getContext('2d',{willReadFrequently:true});
 if(!context)throw Error('This browser cannot read texture colors for PLY. Download GLB instead.');
 context.drawImage(image,0,0,canvas.width,canvas.height);const pixels=context.getImageData(0,0,canvas.width,canvas.height).data;
 if(texture.matrixAutoUpdate)texture.updateMatrix();
 const sample=uv=>{texture.transformUv(uv);const x=Math.min(canvas.width-1,Math.max(0,Math.floor(uv.x*canvas.width))),y=Math.min(canvas.height-1,Math.max(0,Math.floor(uv.y*canvas.height))),offset=(y*canvas.width+x)*4,r=pixels[offset]/255,g=pixels[offset+1]/255,b=pixels[offset+2]/255;
  return texture.colorSpace===THREE.SRGBColorSpace?[linear(r),linear(g),linear(b)]:[r,g,b];};
 cache.set(texture,sample);return sample;
}

/** Export the visible static room. Flatten temporary copies only; never change the scene. */
export async function exportRoomPly(model,{maxVertices=2_000_000,yieldTask=nextTask,canvasFactory=(w,h)=>{const canvas=typeof OffscreenCanvas==='function'?new OffscreenCanvas(w,h):document.createElement('canvas');canvas.width=w;canvas.height=h;return canvas;}}={}){
 if(!model)throw Error('The scene has not loaded yet.');model.updateWorldMatrix(true,true);
 const meshes=[];let count=0;
 model.traverseVisible(mesh=>{if(!mesh.isMesh||mesh.userData.moge_reference_only)return;if(mesh.isSkinnedMesh||mesh.isInstancedMesh)throw Error('PLY export currently supports static rooms. Download GLB for this model.');const geometry=mesh.geometry,position=geometry.getAttribute('position');if(!position)return;
  const available=geometry.index?.count||position.count,start=Math.ceil(Math.max(0,geometry.drawRange.start)/3)*3,end=Math.floor(Math.min(available,geometry.drawRange.start+geometry.drawRange.count)/3)*3;
  count+=Math.max(0,end-start);if(count>maxVertices)throw Error('This room is too large for browser PLY export. Download GLB instead.');if(end>start)meshes.push({mesh,start,end});});
 if(!count)throw Error('The scene has no visible mesh to export.');
 const root=new THREE.Group(),cache=new Map(),vertex=new THREE.Vector3(),uv=new THREE.Vector2();let processed=0;
 try{
  for(const {mesh,start,end}of meshes){const original=mesh.geometry,index=original.index,positions=original.getAttribute('position'),normals=original.getAttribute('normal'),uvs=original.getAttribute('uv'),colors=original.getAttribute('color'),length=end-start,output=new THREE.BufferGeometry(),xyz=new Float32Array(length*3),rgb=new Float32Array(length*3),normal=normals?new Float32Array(length*3):null,materialList=Array.isArray(mesh.material)?mesh.material:[mesh.material],groups=original.groups,mirror=mesh.matrixWorld.determinant()<0;
   for(let offset=0;offset<length;offset++){const triangle=start+Math.floor(offset/3)*3,corner=offset%3,sourceOffset=triangle+(mirror&&corner?3-corner:corner),sourceIndex=index?index.getX(sourceOffset):sourceOffset,group=groups.find(group=>sourceOffset>=group.start&&sourceOffset<group.start+group.count),material=materialList[group?.materialIndex||0]||materialList[0],base=material?.color||new THREE.Color(1,1,1);
    vertex.fromBufferAttribute(positions,sourceIndex).toArray(xyz,offset*3);let r=base.r,g=base.g,b=base.b;
    if(material?.vertexColors&&colors){r*=colors.getX(sourceIndex);g*=colors.getY(sourceIndex);b*=colors.getZ(sourceIndex);}
    const mapUvs=material?.map?.channel?original.getAttribute('uv'+material.map.channel):uvs;
    if(material?.map&&mapUvs){uv.fromBufferAttribute(mapUvs,sourceIndex);const sampled=textureSampler(material.map,cache,canvasFactory)(uv);r*=sampled[0];g*=sampled[1];b*=sampled[2];}
    rgb[offset*3]=Math.max(0,Math.min(1,r));rgb[offset*3+1]=Math.max(0,Math.min(1,g));rgb[offset*3+2]=Math.max(0,Math.min(1,b));if(normal)vertex.fromBufferAttribute(normals,sourceIndex).toArray(normal,offset*3);
    if(++processed%30000===0)await yieldTask();
   }
   output.setAttribute('position',new THREE.BufferAttribute(xyz,3));output.setAttribute('color',new THREE.BufferAttribute(rgb,3));if(normal)output.setAttribute('normal',new THREE.BufferAttribute(normal,3));else output.computeVertexNormals();
   const copy=new THREE.Mesh(output);copy.matrixAutoUpdate=false;copy.matrix.copy(mesh.matrixWorld);root.add(copy);
  }
  root.updateMatrixWorld(true);await yieldTask();const result=new PLYExporter().parse(root,undefined,{binary:true,littleEndian:true,excludeAttributes:['uv']});if(!(result instanceof ArrayBuffer))throw Error('PLY export did not finish.');return result;
 }finally{root.traverse(node=>{if(node.isMesh){node.geometry.dispose();node.material.dispose();}});cache.clear();}
}
