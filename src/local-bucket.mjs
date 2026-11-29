import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
// Small filesystem-backed R2-compatible store for local development and single-node self-hosting.
export class LocalBucket{
  constructor(root){this.root=path.resolve(root);this.locks=new Map();}
  file(key){const file=path.resolve(this.root,key);if(!file.startsWith(this.root+path.sep)||key.includes('\\'))throw Error('Invalid storage key');return file;}
  async get(key){try{const body=await fs.readFile(this.file(key)),etag=createHash('sha256').update(body).digest('hex');return {body,etag,json:async()=>JSON.parse(body.toString()),arrayBuffer:async()=>body.buffer.slice(body.byteOffset,body.byteOffset+body.byteLength)};}catch(e){if(e.code==='ENOENT')return null;throw e;}}
  async head(key){const obj=await this.get(key);return obj?{etag:obj.etag}:null;}
  async put(key,value,options={}){
    const previous=this.locks.get(key)||Promise.resolve();let release;const gate=new Promise(r=>release=r);this.locks.set(key,gate);await previous;
    try{if(options.onlyIf?.etagMatches&&(await this.head(key))?.etag!==options.onlyIf.etagMatches)return null;if(options.onlyIf?.etagDoesNotMatch==='*'&&await this.head(key))return null;
      const file=this.file(key);await fs.mkdir(path.dirname(file),{recursive:true});let bytes;if(typeof value==='string')bytes=Buffer.from(value);else if(value instanceof ArrayBuffer)bytes=Buffer.from(value);else if(ArrayBuffer.isView(value))bytes=Buffer.from(value.buffer,value.byteOffset,value.byteLength);else bytes=Buffer.from(await new Response(value).arrayBuffer());
      const temp=file+'.'+randomUUID()+'.tmp';await fs.writeFile(temp,bytes);await fs.rename(temp,file);return {etag:createHash('sha256').update(bytes).digest('hex')};
    }finally{release();if(this.locks.get(key)===gate)this.locks.delete(key);}
  }
  async delete(key){await fs.rm(this.file(key),{force:true});}
  async list({prefix='',limit=1000,cursor}={}){const objects=[];const walk=async(dir,rel='')=>{let entries;try{entries=await fs.readdir(dir,{withFileTypes:true});}catch(e){if(e.code==='ENOENT')return;throw e;}for(const e of entries){const key=rel+e.name;if(e.isDirectory())await walk(path.join(dir,e.name),key+'/');else if(key.startsWith(prefix)&&!key.endsWith('.tmp'))objects.push({key});}};await walk(this.root);if(!Number.isInteger(limit)||limit<1||limit>1000)throw Error('Invalid listing limit');let after='';if(cursor){try{const data=JSON.parse(Buffer.from(cursor,'base64url').toString());if(data.prefix!==prefix||typeof data.after!=='string')throw Error();after=data.after;}catch{throw Error('Invalid storage cursor');}}const remaining=objects.sort((a,b)=>a.key<b.key?-1:a.key>b.key?1:0).filter(o=>o.key>after),page=remaining.slice(0,limit),truncated=remaining.length>page.length;return {objects:page,truncated,...(truncated?{cursor:Buffer.from(JSON.stringify({prefix,after:page.at(-1).key})).toString('base64url')}:{})};}
}
