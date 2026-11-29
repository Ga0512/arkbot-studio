import {execFileSync} from 'node:child_process';import fs from 'node:fs/promises';
const files=execFileSync('git',['ls-files','-z','--cached','--others','--exclude-standard'],{encoding:'utf8'}).split('\0').filter(Boolean),violations=[];
for(const file of new Set(files)){
 if(/(^|\/)(runtime|demo-source|node_modules|playwright-report|test-results|\.sites-runtime|\.openai)(\/|$)|^public\/preview\//.test(file)){violations.push({file,reason:'Private/generated directory included in source'});continue;}
 if(/(^|\/)\.env(?:\.|$)|^deploy\/.*\.env$/.test(file)&&!file.endsWith('.example')){violations.push({file,reason:'Private environment file included in source'});continue;}
 if(!/\.(mjs|js|json|md|yml|yaml|txt|ps1|py|html)$/.test(file))continue;
 let text;try{text=await fs.readFile(file,'utf8');}catch{continue;}
 if(/\b(?:sk-proj-|fal_sk_|whsec_)[A-Za-z0-9_-]{24,}/.test(text)||/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/.test(text))violations.push({file,reason:'Credential-shaped source content'});
}
if(violations.length){console.error(JSON.stringify({violations}));process.exitCode=1;}else console.log(JSON.stringify({checkedFiles:new Set(files).size,sourceChecksPassed:true}));
