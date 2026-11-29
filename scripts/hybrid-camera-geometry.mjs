import * as THREE from '../public/vendor/build/three.module.js';

/** Adapter for the camera meshes intentionally exported by VGGT-Omega's public visual_util.py.
 * This recovers relative poses only. The fixed decorative frustums contain no lens calibration.
 */
export function cameraPosesFromOmegaGlb(bytes){
 if(bytes.toString('ascii',0,4)!=='glTF'||bytes.readUInt32LE(8)!==bytes.length)throw Error('Invalid VGGT GLB.');
 const jsonSize=bytes.readUInt32LE(12),doc=JSON.parse(bytes.toString('utf8',20,20+jsonSize)),binaryStart=20+jsonSize+8;
 const nodes=(doc.nodes||[]).filter(n=>n.mesh!==undefined),pointNodes=nodes.filter(n=>doc.meshes[n.mesh].primitives[0].mode===0),cameraNodes=nodes.filter(n=>doc.meshes[n.mesh].primitives[0].mode===4);
 if(pointNodes.length!==1||cameraNodes.length<2)throw Error('Expected one point cloud and at least two camera meshes.');
 const alignment=new THREE.Matrix4().fromArray(pointNodes[0].matrix||new THREE.Matrix4().toArray());
 const vertices=node=>{
  if(JSON.stringify(node.matrix)!==JSON.stringify(pointNodes[0].matrix))throw Error('Camera and cloud alignment differ.');
  const primitive=doc.meshes[node.mesh].primitives[0],a=doc.accessors[primitive.attributes.POSITION],v=doc.bufferViews[a.bufferView];
  if(a.componentType!==5126||a.type!=='VEC3'||a.count!==14||v.buffer!==0)throw Error('Unrecognized Omega camera mesh; cannot infer a pose safely.');
  const start=binaryStart+(v.byteOffset||0)+(a.byteOffset||0),stride=v.byteStride||12;
  return Array.from({length:a.count},(_,i)=>new THREE.Vector3(...[0,1,2].map(k=>bytes.readFloatLE(start+i*stride+k*4))));
 };
 const base=vertices(cameraNodes[0]);let pair,area=0;
 for(let i=1;i<base.length;i++)for(let j=i+1;j<base.length;j++){const a=base[i].clone().sub(base[0]),b=base[j].clone().sub(base[0]),s=a.cross(b).lengthSq();if(s>area){area=s;pair=[i,j];}}
 if(!pair||area<1e-12)throw Error('Degenerate camera markers.');
 const basis=p=>{const x=p[pair[0]].clone().sub(p[0]).normalize(),y=p[pair[1]].clone().sub(p[0]);y.addScaledVector(x,-y.dot(x)).normalize();return new THREE.Matrix4().makeBasis(x,y,x.clone().cross(y));};
 const baseBasisInverse=basis(base).invert(),conversion=new THREE.Matrix4().makeScale(1,-1,-1);
 // Exporter alignment A = inverse(E0) * conversion, hence camera-to-world C0 = A * conversion.
 const firstCamera=alignment.clone().multiply(conversion);
 const result=cameraNodes.map((node,index)=>{
  const current=vertices(node),delta=basis(current).multiply(baseBasisInverse);
  delta.setPosition(current[0].clone().sub(base[0].clone().applyMatrix4(delta)));
  const error=Math.max(...base.map((p,i)=>p.clone().applyMatrix4(delta).distanceTo(current[i])));
  if(error>1e-5)throw Error('Camera marker shapes do not match; pose extraction refused.');
  const cameraToSceneCv=alignment.clone().multiply(delta).multiply(firstCamera),cameraToSceneMoGe=cameraToSceneCv.clone().multiply(conversion);
  const position=new THREE.Vector3().setFromMatrixPosition(cameraToSceneCv),worldPoints=current.map(p=>p.clone().applyMatrix4(alignment));
  const originError=Math.min(...worldPoints.map(p=>p.distanceTo(position))),inverse=cameraToSceneCv.clone().invert(),depths=worldPoints.map(p=>p.clone().applyMatrix4(inverse).z);
  if(originError>1e-5||Math.min(...depths)<-1e-5||Math.max(...depths)<1e-5)throw Error('Recovered camera origin or forward direction does not match its exported marker.');
  return {referenceIndex:index,cameraToSceneOpenCV:cameraToSceneCv.toArray(),cameraToSceneMoGe:cameraToSceneMoGe.toArray(),position:position.toArray(),markerFitMaxError:error,markerOriginError:originError};
 });
 return {method:'Relative camera poses recovered from the exported Omega camera-marker geometry using its documented exporter transform',units:'VGGT relative scene units, not metres',intrinsicsAvailable:false,matrixConvention:'column-major camera-to-exported-GLB-scene',poses:result};
}
