import fs from 'node:fs/promises';
import path from 'node:path';
const root=path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/,'$1'));
const mime={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.json':'application/json','.svg':'image/svg+xml','.txt':'text/plain; charset=utf-8'};
const assets={};
// Local model studies can contain private photographs and geometry. Never
// include them in a production bundle, even when the caller omits CLI flags.
const excludedPublic=['/preview/',...process.argv.filter(arg=>arg.startsWith('--exclude-public=')).map(arg=>arg.slice('--exclude-public='.length))];
async function walk(dir,prefix=''){for(const entry of await fs.readdir(dir,{withFileTypes:true})){const file=path.join(dir,entry.name),key=prefix+'/'+entry.name;if(excludedPublic.some(p=>key===p||p.endsWith('/')&&(key.startsWith(p)||key+'/'===p)))continue;if(entry.isDirectory())await walk(file,key);else assets[key]={type:mime[path.extname(file)]||'text/plain',body:await fs.readFile(file,'utf8')};}}
await walk(path.join(root,'public'));
await fs.mkdir(path.join(root,'dist/server'),{recursive:true});await fs.mkdir(path.join(root,'dist/.openai'),{recursive:true});
const modules=new Map(),chunks=[];
async function bundle(file){
  file=path.resolve(file);if(modules.has(file))return modules.get(file);
  const name='module'+modules.size;modules.set(file,name);
  let source=await fs.readFile(file,'utf8');const bindings=[];
  const imports=[...source.matchAll(/^import\s+\{([^}]+)\}\s+from\s+['"]([^'"]+)['"];?\s*$/gm)];
  for(const item of imports){if(!item[2].startsWith('.'))throw Error('Unsupported server import: '+item[2]);const dependency=await bundle(path.resolve(path.dirname(file),item[2]));bindings.push('const {'+item[1].replace(/\s+as\s+/g,':')+'}='+dependency+';');source=source.replace(item[0],'');}
  const exports=[...source.matchAll(/^export\s+(?:async\s+)?(?:function|const|let|class)\s+([\w$]+)/gm)].map(m=>m[1]);
  source=source.replace(/^export\s+/gm,'');
  chunks.push('const '+name+'=(()=>{\n'+bindings.join('\n')+'\n'+source+'\nreturn {'+exports.join(',')+'};\n})();');return name;
}
const worker=await bundle(path.join(root,'src/worker.mjs'));
await fs.writeFile(path.join(root,'dist/server/index.js'),chunks.join('\n')+'\nconst assets='+JSON.stringify(assets)+';\nexport default '+worker+'.createWorker(assets);\n');
let hosting={r2:'BUCKET',d1:null};
try{hosting=JSON.parse(await fs.readFile(path.join(root,'.openai/hosting.json'),'utf8'));}catch(error){if(error.code!=='ENOENT')throw error;}
await fs.writeFile(path.join(root,'dist/.openai/hosting.json'),JSON.stringify(hosting,null,2));
console.log(JSON.stringify({assets:Object.keys(assets).length,bundleBytes:(await fs.stat(path.join(root,'dist/server/index.js'))).size}));
