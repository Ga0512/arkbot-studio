// Fixed readiness check through Blender MCP. No model, reconstruction or provider.
import fs from 'node:fs/promises';import path from 'node:path';
import {startBlender} from '../worker/mcp-job.mjs';import {blenderCommand} from '../worker/mcp-client.mjs';
const jobs=path.resolve('runtime/jobs');await fs.mkdir(jobs,{recursive:true});const dir=await fs.mkdtemp(path.join(jobs,'processor-smoke-'));let blender;
try{blender=await startBlender(dir);const info=await blenderCommand('get_scene_info',{},blender.port);if(!info)throw Error('Blender MCP returned no scene information.');console.log(JSON.stringify({blenderMcpReady:true,paidCalls:0}));}
finally{if(blender)await blender.stop();await fs.rm(dir,{recursive:true,force:true});}
