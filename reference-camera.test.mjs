import assert from 'node:assert/strict';
import {PerspectiveCamera,Vector3} from './public/vendor/build/three.module.js';
import {photoIntrinsics,referenceCameraHome,applyPhotoProjection} from './public/reference-camera.mjs';
const intrinsics={imageSize:[1200,772],principalPoint:[560,430],focalLengthPixels:800};
const metadata={camera:{position:[2,1.4,3],target:[2,1.4,-1],fov:60,intrinsics}};
const embedded=new PerspectiveCamera(45);embedded.position.set(10,10,10);
const home=referenceCameraHome(metadata,embedded);assert.deepEqual(home.position,metadata.camera.position);
const rolled=referenceCameraHome({camera:{...metadata.camera,up:[1,1,0]}},embedded);
const rolledCamera=new PerspectiveCamera();rolledCamera.quaternion.fromArray(rolled.quaternion);
const projectedUp=new Vector3(0,1,0).applyQuaternion(rolledCamera.quaternion);
assert.ok(projectedUp.distanceTo(new Vector3(1,1,0).normalize())<1e-10);
assert.ok(Math.abs(home.fov-2*Math.atan(772/1600)*180/Math.PI)<1e-10);
const camera=new PerspectiveCamera(home.fov,1200/772,.01,100);
const point=new Vector3(1,.5,-4);
for(const [w,h]of [[1200,772],[600,386],[900,386]]){
 applyPhotoProjection(camera,intrinsics,w,h);const p=point.clone().project(camera),u=(p.x+1)*w/2,v=(1-p.y)*h/2;
 const scale=h/772;assert.ok(Math.abs(u-(w/2+(560-600)*scale+800*scale/4))<1e-8);assert.ok(Math.abs(v-(h/2+(430-386)*scale-800*scale*.5/4))<1e-8);
}
applyPhotoProjection(camera,null,900,600);assert.equal(camera.view.enabled,false);assert.equal(camera.aspect,1.5);
assert.equal(referenceCameraHome({camera:{...metadata.camera,target:[2,1.4,3]}},embedded).fov,45);
assert.equal(photoIntrinsics({...intrinsics,focalLengthPixels:NaN}),null);
assert.equal(photoIntrinsics({...intrinsics,principalPoint:[Infinity,0]}),null);
console.log('PASS: metadata camera overrides fallback; calibrated projection matches pixel coordinates and survives resizing; invalid inputs rejected.');
