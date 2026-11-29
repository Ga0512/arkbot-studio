import fs from 'node:fs/promises';
import {reviewAstraArtifacts} from '../worker/visual-quality.mjs';
const active=process.argv[2]||'runtime/astra-sofa-active.json';
const job=JSON.parse(await fs.readFile(active,'utf8'));
const result=await reviewAstraArtifacts({jobDir:job.jobDir,scope:'complete interior, including the sofa refinement; all supplied visible elements must match the source photograph'});
console.log(JSON.stringify(result,null,2));
