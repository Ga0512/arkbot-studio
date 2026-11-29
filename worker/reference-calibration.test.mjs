import assert from 'node:assert/strict';
import path from 'node:path';
import {referenceCalibration} from './reference-calibration.mjs';

const root=path.resolve('.'),previous=process.env.ARKBOT_REFERENCE_DEPS_DIR;
try{
 process.env.ARKBOT_REFERENCE_DEPS_DIR=path.join(root,'runtime','missing-calibration-fixture');
 const result=await referenceCalibration(root);
 assert.equal(result.provenance.license,'MIT');
 assert.match(result.guidance,/packages are not installed/);
 assert.match(result.guidance,/does not prevent ordinary single-photo modeling/);
 assert.doesNotMatch(result.readScope,/missing-calibration-fixture/);
 console.log('PASS: optional camera calibration degrades clearly when numerical packages are absent.');
}finally{if(previous===undefined)delete process.env.ARKBOT_REFERENCE_DEPS_DIR;else process.env.ARKBOT_REFERENCE_DEPS_DIR=previous;}
