import assert from 'node:assert/strict';
import {gzipSync} from 'node:zlib';
import {readSpz,filterSpz,photoBasis,projectPhoto,cropPhoto,buildPlan} from './splat-photo-crop.mjs';
function fixture(points,{version=3,degree=1}={}){
 const strides=[9,1,3,3,version===3?4:3,[0,9,24,45,72][degree]],raw=Buffer.alloc(16+points.length*strides.reduce((a,b)=>a+b,0));raw.writeUInt32LE(0x5053474e,0);raw.writeUInt32LE(version,4);raw.writeUInt32LE(points.length,8);raw[12]=degree;raw[13]=12;let offset=16;
 for(let stream=0;stream<strides.length;stream++){const stride=strides[stream];for(let i=0;i<points.length;i++){const p=offset+stride*i;if(stream===0){for(let axis=0;axis<3;axis++){let v=Math.round(points[i][axis]*(axis===0?1:-1)*4096);if(v<0)v+=0x1000000;raw.writeUIntLE(v,p+axis*3,3);}}else for(let j=0;j<stride;j++)raw[p+j]=stream===1?255:stream===3?0:((i+1)*17+j+stream)%256;}offset+=stride*points.length;}
 return gzipSync(raw);
}
const original=fixture([[0,0,-2],[0,0,-6],[2,0,-2],[0,0,2],[-.2,.1,-2],[0,2,-2]]),parsed=readSpz(original),camera={hfovDeg:60,aspect:1.5,pitchDeg:0,rollDeg:0};
assert.deepEqual(parsed.point(4),[-.199951171875,.10009765625,-2]);
const crop=cropPhoto(parsed,camera);assert.deepEqual(crop.retained,[0,4]);
for(const index of crop.retained){const p=projectPhoto(parsed.point(index),crop.basis);assert(p.depth>0&&Math.abs(p.u)<=1&&Math.abs(p.v)<=1);}
const filtered=readSpz(filterSpz(parsed,crop.retained));assert.equal(filtered.count,2);
for(const [name,stream]of Object.entries(parsed.streams))for(let k=0;k<crop.retained.length;k++)assert.deepEqual(filtered.raw.subarray(filtered.streams[name].offset+k*stream.stride,filtered.streams[name].offset+(k+1)*stream.stride),parsed.raw.subarray(stream.offset+crop.retained[k]*stream.stride,stream.offset+(crop.retained[k]+1)*stream.stride),name+' retained attributes');
assert.deepEqual(parsed.raw,readSpz(original).raw,'source bytes remain untouched');
const plan=buildPlan(parsed,crop,{sampleLimit:10});assert.equal(plan.coordinateSystem,'three-y-up');assert.equal(plan.stride,6);assert.equal(plan.points.length,12);assert(Math.abs(plan.floorEstimateY)<1e-12);assert.deepEqual(plan.bounds,crop.bounds);
const tilted=photoBasis({...camera,pitchDeg:17,rollDeg:8}),center=projectPhoto(tilted.forward,tilted);assert(Math.abs(center.u)<1e-12&&Math.abs(center.v)<1e-12&&Math.abs(center.depth-1)<1e-12);
assert.throws(()=>photoBasis({...camera,hfovDeg:NaN}),/Invalid/);assert.throws(()=>readSpz(Buffer.from('bad')),/gzip/);assert.throws(()=>filterSpz(parsed,[]),/no splats/);
const v2=readSpz(fixture([[0,0,-1]],{version:2,degree:0}));assert.equal(readSpz(filterSpz(v2,[0])).version,2);
const malformed=Buffer.from(parsed.raw);malformed.writeUInt32LE(12000001,8);assert.throws(()=>readSpz(gzipSync(malformed)),/Unsupported/);
console.log('PASS: source-photo frustum and occlusion filtering remove rear/outside points, preserve packed Gaussian attributes and coordinate conventions, and derive the approximate map only from retained samples. No provider, neural model or Blender calls.');
