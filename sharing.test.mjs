import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {makeApi} from './src/api.mjs';
import {LocalBucket} from './src/local-bucket.mjs';
import {setupSharing} from './public/share-dialog.js';

class Element {
 constructor(){this.dataset={};this.open=false;this.value='';this.children=[];}
 setAttribute(name,value){this[name]=value;}
 removeAttribute(name){delete this[name];}
 append(...items){this.children.push(...items);}
 before(){}
 showModal(){assert.equal(this.open,false);this.open=true;}
 focus(){this.focused=true;}
 select(){this.selected=true;}
}
const ids=['share','share-settings','quick-copy-link','quick-copy-embed','copy-link','copy-embed','embed-height','share-url','share-embed','share-status','open-tour','open-embed','share-dialog'];
function dom(){const elements=new Map(ids.map(id=>[id,new Element()]));elements.get('embed-height').value='600';globalThis.document={getElementById:id=>elements.get(id),createElement:()=>new Element()};return id=>elements.get(id);}
const root=await fs.mkdtemp(path.join(os.tmpdir(),'arkbot-sharing-'));
const bucket=new LocalBucket(root),server=makeApi({BUCKET:bucket}),id=randomUUID(),session=randomUUID();
const project={id,title:'Sala',owner:true,status:'completed',ownerHash:createHash('sha256').update(session).digest('hex'),references:[],scene:{bounds:{min:[0,0,0],max:[4,3,5]}},revision:0};
// The real generated Console decor group has 204 meshes, which blocked all share buttons.
const edits={objects:[{name:'Console decor',position:[0,0,0],rotation:[0,0,0],scale:[1,1,1],visible:true,colors:Array.from({length:204},(_,i)=>({name:'Flower '+i,colors:['437d69']}))}]};
const copied=[],notices=[];let failEdits=false;
Object.defineProperty(globalThis,'navigator',{configurable:true,value:{clipboard:{writeText:async value=>copied.push(value)}}});
const api=async(route,options={})=>{
 if(failEdits&&route.endsWith('/edits'))throw Error('Falha ao salvar.');
 const r=await server(new Request('https://share.test'+route,{...options,headers:{...options.headers,Cookie:'rs_session='+session,Origin:'https://share.test'}}));
 const data=await r.json();if(!r.ok)throw Error(data.error);return data;
};
try{
 await bucket.put('projects/'+id+'.json',JSON.stringify(project));
 const $=dom();setupSharing({project,origin:'https://share.test',api,getEdits:()=>edits,toast:text=>notices.push(text)});
 const opening=$('share-settings').onclick();assert.equal($('share-dialog').open,true,'settings must open immediately, before network work');await opening;
 const link=$('share-url').value;assert.match(link,/^https:\/\/share.test\/v\//);
 await $('quick-copy-link').onclick();assert.equal(copied.at(-1),link);
 await $('quick-copy-embed').onclick();assert.ok(copied.at(-1).includes('/embed/'));assert.ok(copied.at(-1).includes('height="600"'));
 $('embed-height').value='800';$('embed-height').onchange();await $('copy-embed').onclick();assert.ok(copied.at(-1).includes('height="800"'));
 const token=new URL(link).pathname.split('/').pop();const publicView=await server(new Request('https://share.test/api/shares/'+token));assert.equal(publicView.status,200);const visit=await publicView.json();assert.deepEqual(visit.references,[]);assert.deepEqual(visit.edits,edits);
 navigator.clipboard.writeText=async()=>{throw Error('Blocked');};await $('quick-copy-link').onclick();assert.equal($('share-url').selected,true);assert.match($('share-status').textContent,/Ctrl\+C/);
 failEdits=true;await $('quick-copy-embed').onclick();assert.match($('share-status').textContent,/Falha ao salvar/);assert.equal($('share-url').value,'');assert.equal($('open-tour').href,undefined);
 const demo=dom();navigator.clipboard.writeText=async value=>copied.push(value);setupSharing({project:{owner:false,title:'Demo'},demoId:'sample-room',origin:'https://public.test',api:()=>{throw Error('Demo must not save private edits');},getEdits:()=>edits,toast(){}});await demo('quick-copy-link').onclick();assert.equal(copied.at(-1),'https://public.test/demo/sample-room');await demo('quick-copy-embed').onclick();assert.ok(copied.at(-1).includes('https://public.test/embed/demo/sample-room'));
 console.log('PASS: all share buttons, 204-part generated group, immediate settings, public edits, embed height, clipboard fallback, save errors and demo URLs.');
}finally{await fs.rm(root,{recursive:true,force:true});}
