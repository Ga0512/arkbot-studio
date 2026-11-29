import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),args=process.argv.slice(2),value=name=>{const i=args.indexOf(name);return i<0?null:args[i+1];};
if(args.includes('--help')){console.log('Grant: npm run beta:manage -- --email person@example.com --limit 2\nRevoke: npm run beta:manage -- --email person@example.com --revoke\nList: npm run beta:manage -- --list\nUses the private local runtime/config.json or ARKBOT_SITE_URL / ARKBOT_WORKER_TOKEN / ARKBOT_OWNER_TEST_TOKEN. No email is sent.');process.exit(0);}
let saved={};try{saved=JSON.parse(await fs.readFile(path.join(root,'runtime/config.json'),'utf8'));}catch{}
const siteUrl=process.env.ARKBOT_SITE_URL||saved.siteUrl,token=process.env.ARKBOT_WORKER_TOKEN||saved.workerToken,owner=process.env.ARKBOT_OWNER_TEST_TOKEN||saved.ownerTestToken;
try{
 if(!siteUrl||!token||!owner)throw Error('Configure the private site URL and both operator tokens.');
 const url=new URL(siteUrl);if(url.protocol!=='https:'&&!(url.protocol==='http:'&&['127.0.0.1','localhost'].includes(url.hostname)))throw Error('Use HTTPS or a loopback site.');
 const list=args.includes('--list'),email=value('--email'),limit=Number(value('--limit')||2);
 if(!list&&(!email||! /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||!Number.isInteger(limit)||limit<1||limit>100))throw Error('Provide --email and a --limit from 1 to 100.');
 const response=await fetch(url.origin+'/api/admin/beta',{method:list?'GET':'POST',headers:{Authorization:'Bearer '+token,'X-Owner-Test':owner,'Content-Type':'application/json'},body:list?undefined:JSON.stringify({email,enabled:!args.includes('--revoke'),dailyLimit:limit}),signal:AbortSignal.timeout(15000)});
 let data;try{data=await response.json();}catch{throw Error('The site did not return JSON. Deploy the updated backend first.');}
 if(!response.ok)throw Error(data.error||'Beta access update failed ('+response.status+').');console.log(JSON.stringify(data,null,2));
}catch(error){console.error('Beta administration failed: '+error.message);process.exitCode=1;}
