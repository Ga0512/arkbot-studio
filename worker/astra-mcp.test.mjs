import assert from 'node:assert/strict';
import path from 'node:path';
import {reviewImagePath,runAstraMcp} from './astra-mcp.mjs';
const job=path.resolve('runtime/jobs/test');
assert.equal(reviewImagePath(job),path.join(job,'preview.png'));
assert.equal(reviewImagePath(job,'sofa-detail_2.jpg'),path.join(job,'sofa-detail_2.jpg'));
for(const name of ['../private.png','textures/source.jpg','C:\\secrets.png','file.txt','.png','a.jpg/../x.png','a\n.png'])assert.throws(()=>reviewImagePath(job,name));
for(const auditLabel of ['../other','A','repair/001','',null])if(auditLabel!=='')await assert.rejects(runAstraMcp({jobDir:job,auditLabel}),/Invalid MCP audit label/);
console.log('PASS: MCP review images stay within the current job and supported formats.');
