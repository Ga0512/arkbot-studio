import assert from 'node:assert/strict';
import {mapProjection,photoBasis,constrainPhotoWalk,validateFootprint} from './public/photo-footprint.mjs';
const crop={viewForwardThree:[0,0,-1],viewUpThree:[0,1,0],camera:{hfovDeg:90},bounds:{min:[-3,-1.5,-6],max:[3,1.5,-1]}};
assert.deepEqual(photoBasis(crop),{forward:[0,0,-1],right:[1,-0,0],up:[0,1,0]});
const projection=mapProjection(crop.bounds,260,260);for(const p of [[0,0],[-3,-6],[3,-1]]){const back=projection.unproject(...projection.project(...p));assert.ok(Math.abs(p[0]-back[0])<1e-9&&Math.abs(p[1]-back[1])<1e-9);}
const origin=projection.project(0,0);assert.ok(origin.every(v=>v>=0&&v<=260));
assert.ok(constrainPhotoWalk([0,0,100],crop)[2]<=0);
assert.ok(constrainPhotoWalk([100,20,-100],crop)[2]>=-6*.82-1e-8);
const constrained=constrainPhotoWalk([100,20,-2],crop);assert.ok(constrained[0]<2&&constrained[1]<=3*.17);
assert.throws(()=>validateFootprint({coordinateSystem:'three-y-up',stride:6,bounds:crop.bounds,points:[0,0,0,Infinity,0,0]}));
assert.throws(()=>validateFootprint({coordinateSystem:'opencv',stride:6,bounds:crop.bounds,points:[0,0,0,1,1,1]}));
assert.equal(validateFootprint({coordinateSystem:'three-y-up',stride:6,bounds:crop.bounds,points:[0,0,-2,200,30,5]}).points.length,6);
assert.throws(()=>constrainPhotoWalk([NaN,0,0],crop));
console.log('PASS: partial-photo navigation cannot walk behind the source origin or beyond the observed front extent; map coordinates round-trip and reject malformed point data. These are geometric UI checks, not metric accuracy or furniture collision tests.');
