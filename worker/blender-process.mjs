import fs from'node:fs/promises';import path from'node:path';import{randomInt}from'node:crypto';
export function blenderEnvironment(jobDir,env=process.env){
 const safe={};for(const key of ['PATH','Path','SystemRoot','WINDIR','COMSPEC','PATHEXT','TEMP','TMP','TMPDIR','LD_LIBRARY_PATH','BLENDER_MCP_ADDON','ARKBOT_REFERENCE_DEPS_DIR'])if(env[key])safe[key]=env[key];
 safe.HOME=path.join(jobDir,'_blender_home');safe.USERPROFILE=safe.HOME;safe.BLENDER_USER_CONFIG=path.join(safe.HOME,'config');safe.BLENDER_USER_SCRIPTS=path.join(safe.HOME,'scripts');safe.BLENDERMCP_NO_UPDATE_CHECK='1';return safe;
}
export function publicApiWorkerAllowed(siteUrl,env=process.env){
 const url=new URL(siteUrl);return url.protocol==='http:'&&['127.0.0.1','localhost'].includes(url.hostname)||env.ARKBOT_PUBLIC_API==='1'&&env.ARKBOT_BLENDER_ISOLATION==='1'&&process.platform==='linux'&&process.geteuid?.()===0;
}
export async function isolatedBlenderLaunch(jobDir,executable,args,{env=process.env}={}){
 const safe=blenderEnvironment(jobDir,env);await fs.mkdir(safe.HOME,{recursive:true});
 if(env.ARKBOT_BLENDER_ISOLATION!=='1')return {command:executable,args,env:safe};
 if(process.platform!=='linux'||process.geteuid?.()!==0)throw Error('Isolated public Blender requires the dedicated Linux worker container.');
 const registry=path.join(path.dirname(jobDir),'..','blender-uids');await fs.mkdir(registry,{recursive:true,mode:0o700});let uid;
 for(let n=0;n<10;n++){const candidate=randomInt(200000,2000000000);try{await fs.writeFile(path.join(registry,String(candidate)),'',{flag:'wx',mode:0o600});uid=candidate;break}catch(e){if(e.code!=='EEXIST')throw e;}}
 if(!uid)throw Error('Could not reserve an isolated Blender identity.');
 const chown=async target=>{const stat=await fs.lstat(target);if(stat.isSymbolicLink())throw Error('Linked job files are not supported.');if(stat.isDirectory()){for(const item of await fs.readdir(target))await chown(path.join(target,item));await fs.chmod(target,0o700);}await fs.chown(target,uid,uid);};await chown(jobDir);
 return {command:'/usr/bin/setpriv',args:['--reuid='+uid,'--regid='+uid,'--clear-groups','--no-new-privs','--bounding-set=-all','--inh-caps=-all','--ambient-caps=-all',executable,...args],env:safe};
}
