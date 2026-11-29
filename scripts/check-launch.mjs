import {processorHealth} from '../worker/processor-health.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
try{
 const privateMode=process.argv.includes('--pro'),siteArg=process.argv.find(arg=>arg.startsWith('--site=')),siteUrl=siteArg?siteArg.slice('--site='.length):privateMode?'http://127.0.0.1:3004':undefined,report=await processorHealth({siteUrl,pro:privateMode,publicMode:!privateMode});
 const accountResponse=await fetch(report.siteUrl+'/api/account',{signal:AbortSignal.timeout(10000)});let account;try{account=await accountResponse.json();}catch{}
 report.checks.accountEndpoint=accountResponse.ok&&typeof account?.authenticated==='boolean';
 if(!privateMode){report.checks.platformKeyConfigured=report.apiKeyConfigured;const authResponse=await fetch(report.siteUrl+'/api/auth/config',{signal:AbortSignal.timeout(10000)});let auth;try{auth=await authResponse.json();}catch{}report.checks.managedAuthConfigured=authResponse.ok&&auth?.provider==='supabase'&&auth?.configured===true;}
 report.ready=Object.values(report.checks).every(Boolean);report.notes=['This probe performs no generation or provider call.','An end-to-end API generation still requires a configured funded API key.'];
 await fs.mkdir(path.join(root,'runtime'),{recursive:true});await fs.writeFile(path.join(root,'runtime/launch-readiness.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));if(!report.ready)process.exitCode=1;
}catch(error){console.error('Launch readiness failed: '+error.message);process.exitCode=1;}
