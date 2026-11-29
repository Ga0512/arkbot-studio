import {sharingLinks,embedCode} from './sharing.mjs';

export function setupSharing({project,demoId,origin,api,getEdits,toast,beforeSave=async()=>{}}){
  const $=id=>document.getElementById(id);let sharing=project.sharing||null,pending,visibilityPending;
  let visibilityButton,visibilityState,visibilityHelp;
  if(project.owner){
    let controls=$('share-visibility-controls');
    if(!controls){
      controls=document.createElement('div');controls.id='share-visibility-controls';controls.className='share-visibility-controls';
      const copy=document.createElement('div');copy.className='share-visibility-copy';
      visibilityState=document.createElement('span');visibilityState.id='share-visibility-state';visibilityState.className='share-visibility-state';visibilityState.setAttribute('role','status');
      visibilityHelp=document.createElement('span');visibilityHelp.id='share-visibility-help';visibilityHelp.className='share-visibility-help';
      copy.append(visibilityState,visibilityHelp);visibilityButton=document.createElement('button');visibilityButton.type='button';visibilityButton.id='share-visibility-toggle';visibilityButton.className='light';controls.append(copy,visibilityButton);$('share-status').before(controls);
    }else{visibilityButton=$('share-visibility-toggle');visibilityState=$('share-visibility-state');visibilityHelp=$('share-visibility-help');}
  }
  const isPublished=()=>!project.owner||(sharing?.published??project.published??Boolean(project.shareId))===true;
  function renderVisibility(){
    if(!visibilityButton)return;const published=isPublished();visibilityState.textContent=published?'Tour published':'Tour hidden';visibilityState.dataset.published=String(published);
    visibilityHelp.textContent=published?'Anyone with the link can explore the tour. Original photos remain private.':'The link and embed are disabled for visitors. Copying the code does not republish the tour.';
    visibilityButton.textContent=visibilityPending?'Updating…':published?'Hide tour':'Publish tour';visibilityButton.disabled=Boolean(visibilityPending||pending);
  }
  async function ensureSharing(){
    if(visibilityPending)await visibilityPending;
    if(pending)return pending;
    pending=(async()=>{
      if(project.owner){await beforeSave();await api('/api/projects/'+project.id+'/edits',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(getEdits())});sharing=await api('/api/projects/'+project.id+'/share',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});project.published=sharing.published!==false;project.shareId=sharing.shareId;}
      else if(!sharing&&demoId)sharing=sharingLinks({origin,demoId});
      if(!sharing)throw Error('Could not get the link for this tour.');
      return sharing;
    })();
    renderVisibility();try{return await pending;}finally{pending=null;renderVisibility();}
  }
  function fillDialog(share){
    $('share-url').value=share.url;
    $('share-embed').value=embedCode({url:share.embed,title:'3D tour — '+project.title,height:Number($('embed-height').value)});
    $('open-tour').href=share.url;$('open-embed').href=share.embed;
    $('share-status').textContent=project.owner?(isPublished()?'Link ready. Your current edits have been saved to the shared tour.':'The tour is hidden. You can keep the link and HTML; publish it when you want to allow access.'):'This link opens the tour without signing in. Changes you try stay in this session.';
    renderVisibility();
  }
  async function toggleVisibility(){
    if(visibilityPending)return;
    if(pending)await pending.catch(()=>{});
    const published=!isPublished();
    visibilityPending=(async()=>{
      if(published){await beforeSave();await api('/api/projects/'+project.id+'/edits',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(getEdits())});}
      const result=await api('/api/projects/'+project.id+'/visibility',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({published})});
      Object.assign(project,result);if(result.sharing)sharing={...result.sharing,published};else if(sharing)sharing={...sharing,published};
      if(sharing)fillDialog(sharing);toast(published?'Tour published. The link is now available.':'Tour hidden. The link and embed have been disabled.');
    })();renderVisibility();
    try{await visibilityPending;}catch(error){toast(error.message,true);}finally{visibilityPending=null;renderVisibility();}
  }
  if(visibilityButton)visibilityButton.onclick=toggleVisibility;
  function showDialog(){if(!$('share-dialog').open)$('share-dialog').showModal();}
  function shareError(error){showDialog();for(const id of ['share-url','share-embed'])$(id).value='';for(const id of ['open-tour','open-embed'])$(id).removeAttribute('href');$('share-status').textContent='Could not prepare sharing: '+error.message;toast(error.message,true);}
  async function openDialog(){showDialog();$('share-status').textContent='Preparing the link and embed…';try{fillDialog(await ensureSharing());}catch(error){shareError(error);}}
  async function copy(kind){$('share-status').textContent='Preparing sharing…';try{const share=await ensureSharing();fillDialog(share);const field=$(kind==='link'?'share-url':'share-embed');try{if(!navigator.clipboard?.writeText)throw Error('Clipboard unavailable');await navigator.clipboard.writeText(field.value);toast(kind==='link'?'Tour link copied.':'Embed HTML copied.');}catch{showDialog();field.focus();field.select();$('share-status').textContent='Your browser blocked automatic copying. The text is selected; use Copy or Ctrl+C.';}}catch(error){shareError(error);}}
  $('share').onclick=openDialog;$('share').disabled=false;
  $('share-settings').onclick=openDialog;$('quick-copy-link').onclick=()=>copy('link');$('quick-copy-embed').onclick=()=>copy('embed');
  $('copy-link').onclick=()=>copy('link');$('copy-embed').onclick=()=>copy('embed');
  $('embed-height').onchange=()=>{if(sharing)fillDialog(sharing);};
  $('share-url').onclick=event=>event.currentTarget.select();$('share-embed').onclick=event=>event.currentTarget.select();
  renderVisibility();
}
