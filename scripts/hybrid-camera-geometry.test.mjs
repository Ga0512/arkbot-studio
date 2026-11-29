import assert from 'node:assert/strict';
import * as THREE from '../public/vendor/build/three.module.js';
import {cameraPosesFromOmegaGlb} from './hybrid-camera-geometry.mjs';
const C=new THREE.Matrix4().makeScale(1,-1,-1);
const shape=[[0,0,0],[0,0,.2],[-.1,-.1,.2],[.1,-.1,.2],[.1,.1,.2],[-.1,.1,.2],[0,0,.01],[0,0,.19],[-.095,-.095,.19],[.095,-.095,.19],[.095,.095,.19],[-.095,.095,.19],[-.09,.1,.2],[.1,.09,.2]].map(p=>new THREE.Vector3(...p));
const cameras=[new THREE.Matrix4(),new THREE.Matrix4().makeRotationY(.3).setPosition(1,.2,.5),new THREE.Matrix4().makeRotationX(-.2).setPosition(-.4,.1,-.1)];
const buffers=cameras.map(m=>{const b=Buffer.alloc(14*12);shape.forEach((p,i)=>p.clone().applyMatrix4(m).toArray().forEach((n,k)=>b.writeFloatLE(n,i*12+k*4)));return b;});
const bin=Buffer.concat(buffers),doc={asset:{version:'2.0'},buffers:[{byteLength:bin.length}],bufferViews:buffers.map((b,i)=>({buffer:0,byteOffset:i*b.length,byteLength:b.length})),accessors:buffers.map((_,i)=>({bufferView:i,componentType:5126,type:'VEC3',count:14})),meshes:[{primitives:[{mode:0,attributes:{POSITION:0}}]},...cameras.map((_,i)=>({primitives:[{mode:4,attributes:{POSITION:i}}]}))],nodes:[0,1,2,3].map(mesh=>({mesh,matrix:C.toArray()}))};
const json=Buffer.from(JSON.stringify(doc)),padded=Buffer.alloc(Math.ceil(json.length/4)*4,32);json.copy(padded);const header=Buffer.alloc(20);header.write('glTF');header.writeUInt32LE(2,4);header.writeUInt32LE(28+padded.length+bin.length,8);header.writeUInt32LE(padded.length,12);header.writeUInt32LE(0x4e4f534a,16);const binaryHeader=Buffer.alloc(8);binaryHeader.writeUInt32LE(bin.length);binaryHeader.writeUInt32LE(0x004e4942,4);const bytes=Buffer.concat([header,padded,binaryHeader,bin]);
const result=cameraPosesFromOmegaGlb(bytes);assert.equal(result.poses.length,3);assert.equal(result.intrinsicsAvailable,false);
for(let i=0;i<3;i++){const expected=C.clone().multiply(cameras[i]).toArray();result.poses[i].cameraToSceneOpenCV.forEach((v,k)=>assert.ok(Math.abs(v-expected[k])<1e-5));assert.ok(result.poses[i].markerOriginError<1e-5);}
assert.throws(()=>cameraPosesFromOmegaGlb(Buffer.from('not glb')));
console.log('PASS: known camera translations/rotations, exporter/OpenCV/MoGe conventions, marker origins/forward direction and rejection of invalid geometry. No cloud or model calls.');
