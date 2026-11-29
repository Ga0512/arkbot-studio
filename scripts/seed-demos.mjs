import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {demoAssetLinks} from './publish-demo.mjs';
import {loadConfig,makeClient} from '../worker/run.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
export async function seedDemos(config=undefined){config||=await loadConfig();const call=makeClient(config),demos=JSON.parse(await fs.readFile(path.join(root,'demo-source/manifest.json'),'utf8'));let order=0;for(const demo of demos){const revision=createHash('sha256').update(await fs.readFile(path.join(root,'demo-source',demo.folder,'model.glb'))).digest('hex').slice(0,16);for(const [name,mime]of [['model.glb','model/gltf-binary'],['preview.png','image/png'],['reference.jpg','image/jpeg']])await call('/api/admin/demos/'+demo.id+'/'+name,{method:'PUT',bytes:await fs.readFile(path.join(root,'demo-source',demo.folder,name)),mime});const prefix='/api/demos/'+demo.id+'/';await call('/api/admin/demos/'+demo.id+'/metadata.json',{method:'PUT',json:{...demo,folder:undefined,blend:undefined,...demoAssetLinks(demo.id,revision),revision,order:order++}});console.log('Exemplo publicado:',demo.id);}}
if(typeof process!=='undefined'&&process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))seedDemos().catch(()=>{console.error('Não foi possível enviar a galeria. Confira a configuração.');process.exitCode=1;});
