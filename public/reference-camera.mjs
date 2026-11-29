import {PerspectiveCamera,Vector3} from './vendor/build/three.module.js';
const vec3=value=>Array.isArray(value)&&value.length===3&&value.every(Number.isFinite);
export function photoIntrinsics(value){
 if(!value||!Array.isArray(value.imageSize)||!Array.isArray(value.principalPoint))return null;
 const [width,height]=value.imageSize,[cx,cy]=value.principalPoint,f=value.focalLengthPixels;
 if(![width,height,cx,cy,f].every(Number.isFinite)||width<1||height<1||f<=0||width>100000||height>100000||cx<-.5*width||cx>1.5*width||cy<-.5*height||cy>1.5*height)return null;
 const fov=2*Math.atan(height/(2*f))*180/Math.PI;
 return fov>5&&fov<150?{imageSize:[width,height],principalPoint:[cx,cy],focalLengthPixels:f}:null;
}
export function referenceCameraHome(metadata,embeddedCamera){
 const data=metadata?.camera,intrinsics=photoIntrinsics(data?.intrinsics);
 const fov=intrinsics?2*Math.atan(intrinsics.imageSize[1]/(2*intrinsics.focalLengthPixels))*180/Math.PI:data?.fov;
 if(vec3(data?.position)&&vec3(data?.target)&&Number.isFinite(fov)&&fov>5&&fov<150&&new Vector3(...data.position).distanceToSquared(new Vector3(...data.target))>1e-10){
  const camera=new PerspectiveCamera(fov);camera.position.fromArray(data.position);
  if(vec3(data.up)&&new Vector3(...data.up).lengthSq()>1e-10)camera.up.fromArray(data.up).normalize();
  camera.lookAt(...data.target);
  return {position:[...data.position],quaternion:camera.quaternion.toArray(),fov,intrinsics};
 }
 if(embeddedCamera?.isPerspectiveCamera){
  embeddedCamera.updateWorldMatrix(true,false);
  return {position:embeddedCamera.getWorldPosition(new Vector3()).toArray(),quaternion:embeddedCamera.getWorldQuaternion(embeddedCamera.quaternion.clone()).toArray(),fov:embeddedCamera.fov,intrinsics:null};
 }
 const fallback=new PerspectiveCamera(58);fallback.position.set(0,1.65,.15);fallback.lookAt(0,1.3,-4);
 return {position:fallback.position.toArray(),quaternion:fallback.quaternion.toArray(),fov:58,intrinsics:null};
}
/** Keep a calibrated principal point, including architectural lens shift, across viewport sizes. */
export function applyPhotoProjection(camera,intrinsics,width,height){
 const w=Math.max(1,width),h=Math.max(1,height),data=photoIntrinsics(intrinsics);camera.aspect=w/h;
 if(data){const [sw,sh]=data.imageSize,[cx,cy]=data.principalPoint;camera.setViewOffset(w,h,(sw/2-cx)*h/sh,(sh/2-cy)*h/sh,w,h);}
 else{camera.clearViewOffset();camera.updateProjectionMatrix();}
 return Boolean(data);
}
