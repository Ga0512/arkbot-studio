import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {blenderCommand} from './mcp-client.mjs';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');

/** Inspect the dedicated process; never load a new native file to establish trust. */
export async function verifyNativeCheckpoint({jobDir,port,command=blenderCommand,checkpointName='first-pass'}) {
 if(!/^[a-z][a-z0-9-]{0,30}$/.test(checkpointName))throw Error('Invalid native checkpoint name.');
 const relativePath=checkpointName+'/scene.blend',current=path.join(jobDir,'scene.blend'),snapshot=path.join(jobDir,relativePath);
 const before=sha(await fs.readFile(current)),saved=sha(await fs.readFile(snapshot));
 if(before!==saved)throw Error('The native checkpoint differs from the reviewed candidate.');
 const code=`import bpy,json,pathlib\njob=pathlib.Path(${JSON.stringify(jobDir.replaceAll('\\','/'))}).resolve()\ninside=lambda p: p==job or job in p.parents\nloaded=pathlib.Path(bpy.data.filepath).resolve()\nbad=[]\nfor image in bpy.data.images:\n if image.source=='FILE' and not image.packed_file:\n  p=pathlib.Path(bpy.path.abspath(image.filepath)).resolve()\n  if not inside(p): bad.append(image.name)\nproof={'loadedNativeIsCurrentJob':loaded==job/'scene.blend','noLinkedLibraries':len(bpy.data.libraries)==0,'fileBackedImagesPackedOrJobLocal':not bad}\nprint('ARKBOT_NATIVE_CHECKPOINT:'+json.dumps(proof))`;
 const response=await command('execute_code',{code},port),output=response.result?.result||'',line=output.split(/\r?\n/).find(line=>line.startsWith('ARKBOT_NATIVE_CHECKPOINT:'));
 if(!line)throw Error('Native checkpoint inspection produced no evidence.');
 const proof=JSON.parse(line.slice('ARKBOT_NATIVE_CHECKPOINT:'.length));
 if(!proof.loadedNativeIsCurrentJob||!proof.noLinkedLibraries||!proof.fileBackedImagesPackedOrJobLocal)throw Error('Native checkpoint dependencies are not confined to this job.');
 if(sha(await fs.readFile(current))!==before||sha(await fs.readFile(snapshot))!==saved)throw Error('The native checkpoint changed during inspection.');
 return {role:'app-preserved-model-authored-checkpoint',relativePath,sha256:saved,...proof};
}
