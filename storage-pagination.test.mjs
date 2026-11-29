import assert from 'node:assert/strict';import fs from 'node:fs/promises';import os from 'node:os';import path from 'node:path';
import {LocalBucket} from './src/local-bucket.mjs';import {listObjects} from './src/storage-list.mjs';
const root=await fs.mkdtemp(path.join(os.tmpdir(),'arkbot-pages-')),bucket=new LocalBucket(root);
try{
 for(let i=0;i<9;i++)await bucket.put('files/'+i,'x');
 const first=await bucket.list({prefix:'files/',limit:2});assert.equal(first.truncated,true);assert.equal(first.objects.length,2);const second=await bucket.list({prefix:'files/',limit:2,cursor:first.cursor});assert.equal(second.objects[0].key,'files/2');
 assert.equal((await listObjects(bucket,{prefix:'files/',limit:2})).objects.length,9);
 for(const item of(await listObjects(bucket,{prefix:'files/',limit:2})).objects)await bucket.delete(item.key);assert.equal((await bucket.list({prefix:'files/'})).objects.length,0);
 await assert.rejects(()=>bucket.list({prefix:'other/',cursor:first.cursor}),/cursor/);
 await assert.rejects(()=>listObjects({list:async()=>({objects:[],truncated:true,cursor:'stuck'})},{}),/advance/);
 const {makeApi}=await import('./src/api.mjs');const {createHash,randomUUID}=await import('node:crypto'),cookie=randomUUID(),ownerHash=createHash('sha256').update(cookie).digest('hex');
 for(let i=0;i<105;i++){const id='room-'+String(i).padStart(3,'0');await bucket.put('owners/'+ownerHash+'/'+id+'.json',JSON.stringify({id}));await bucket.put('projects/'+id+'.json',JSON.stringify({id,ownerHash,title:id,status:'draft',references:[],createdAt:new Date().toISOString()}));}
 const response=await makeApi({BUCKET:bucket})(new Request('https://test.example/api/projects',{headers:{Cookie:'rs_session='+cookie}}));assert.equal((await response.json()).projects.length,105);
 console.log('PASS: real opaque cursor pages, complete collection/deletion, stuck cursor rejection and private project API beyond 100 records.');
}finally{await fs.rm(root,{recursive:true,force:true});}
