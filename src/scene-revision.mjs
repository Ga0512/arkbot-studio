export async function sceneRevisionFiles(form){
 const model=form.get('model'),preview=form.get('preview'),blend=form.get('blend');
 if(!model||typeof model.arrayBuffer!=='function'||model.size<24||model.size>45*1024*1024)throw Error('Upload a GLB model up to 45 MB.');
 if(model.size+(preview?.size||0)+(blend?.size||0)>65*1024*1024)throw Error('The edit exceeded the file size limit.');
 const bytes=await model.arrayBuffer(),view=new DataView(bytes);if(view.getUint32(0,true)!==0x46546c67||view.getUint32(4,true)!==2||view.getUint32(8,true)!==bytes.byteLength||view.getUint32(16,true)!==0x4e4f534a||view.getUint32(12,true)>bytes.byteLength-20)throw Error('Invalid GLB model.');
 let doc;try{doc=JSON.parse(new TextDecoder().decode(bytes.slice(20,20+view.getUint32(12,true))));}catch{throw Error('Invalid GLB model.');}
 if(!doc.meshes?.length||doc.buffers?.some(b=>b.uri&&!b.uri.startsWith('data:'))||doc.images?.some(i=>i.uri&&!i.uri.startsWith('data:')))throw Error('Include geometry and textures inside the GLB.');
 const files=[{name:'model.glb',bytes,type:'model/gltf-binary'}];
 if(preview){if(preview.size>5*1024*1024)throw Error('Preview too large.');const data=await preview.arrayBuffer(),magic=new Uint8Array(data);if(magic.length<8||magic[0]!==137||magic[1]!==80||magic[2]!==78||magic[3]!==71)throw Error('Invalid PNG preview.');files.push({name:'preview.png',bytes:data,type:'image/png'});}
 if(blend){if(blend.size>50*1024*1024)throw Error('Arquivo Blender muito grande.');const data=await blend.arrayBuffer(),magic=new TextDecoder().decode(data.slice(0,7)),bytes=new Uint8Array(data);if(magic!=='BLENDER'&&!(bytes[0]===0x28&&bytes[1]===0xb5&&bytes[2]===0x2f&&bytes[3]===0xfd)&&!(bytes[0]===0x1f&&bytes[1]===0x8b))throw Error('Invalid Blender file.');files.push({name:'scene.blend',bytes:data,type:'application/octet-stream'});}
 return files;
}
