export async function saveAgentGeometry({project,viewer,api}){
 if(!project.owner||!viewer.geometryDirty())return;
 const key=viewer.geometryState().id,form=new FormData(),buffer=await viewer.exportAgentGlb(),revision=viewer.sceneRevision();
 form.set('model',new Blob([buffer],{type:'model/gltf-binary'}),'model.glb');
 if(revision?.previewUrl){const response=await fetch(revision.previewUrl,{credentials:'same-origin'});if(!response.ok)throw Error('Could not read the edit preview.');form.set('preview',await response.blob(),'preview.png');}
 if(revision?.blendUrl){const response=await fetch(revision.blendUrl,{credentials:'same-origin'});if(!response.ok)throw Error('Could not read the edited Blender file.');form.set('blend',await response.blob(),'scene.blend');}
 form.set('metadata',JSON.stringify({expectedSceneRevision:project.sceneRevision||null}));
 const saved=await api('/api/projects/'+project.id+'/scene',{method:'PUT',body:form});project.sceneRevision=saved.sceneRevision;if(viewer.geometryState().id===key)viewer.markGeometrySaved();
}
