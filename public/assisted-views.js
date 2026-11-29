const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function mountAssistedViews({host,localPro,getSource,api,onStateChange=()=>{}}){
 let enabled=false,available=false,busy=false,accepted=false,source=null,views=[],poll=0;
 if(!localPro){host.innerHTML='';return {get blocked(){return false;},get enabled(){return false;},setConnection(){},sourceChanged(){},async attachments(){return [];}};}
 host.innerHTML=`<label class="review-option"><input type="checkbox" id="assisted-enable"><span><strong>Add 4 AI-generated views · optional</strong><small>Off: use only your photos, including a single image. On: your Pro suggests other angles to help with modeling.</small></span></label><div id="assisted-panel" hidden><p class="tiny">Generated views are hypotheses and may differ. Your photo remains the primary reference.</p><button type="button" class="ghost full-width" id="assisted-generate">Generate 4 views with my Pro</button><p class="tiny" id="assisted-status" role="status" aria-live="polite"></p><div class="assisted-grid" id="assisted-results"></div><label class="review-option" id="assisted-accept-label" hidden><input type="checkbox" id="assisted-accept"><span><strong>Use these views as guidance</strong><small>I reviewed the images. They are not real photos of the property.</small></span></label></div>`;
 const $=id=>host.querySelector('#'+id);
 function notify(){onStateChange();}
 function connection(){ $('assisted-generate').disabled=busy||!available||!getSource();if(!busy&&!views.length)$('assisted-status').textContent=!getSource()?'Add a room photo to get started.':!available?'Connect your Pro and refresh the connection.':'Uses native Codex generation, subject to Pro limits. No API key required.';}
 function clear(){clearTimeout(poll);busy=false;views=[];source=null;accepted=false;$('assisted-results').replaceChildren();$('assisted-accept').checked=false;$('assisted-accept-label').hidden=true;connection();notify();}
 $('assisted-enable').onchange=()=>{enabled=$('assisted-enable').checked;$('assisted-panel').hidden=!enabled;connection();notify();};
 $('assisted-accept').onchange=()=>{accepted=$('assisted-accept').checked;notify();};
 async function inspect(id){
  const result=await api('/api/pro/views/'+id);
  if(getSource()?.file!==source){busy=false;clear();return;}
  $('assisted-status').textContent=result.error||result.stage;
  if(result.status==='generating'){poll=setTimeout(()=>inspect(id).catch(fail),2000);return;}
  busy=false;
  if(result.status!=='completed'||result.views.length!==4)throw Error(result.error||'The four views were not completed. You can continue without them.');
  views=result.views;
  $('assisted-results').innerHTML=views.map(view=>`<figure><a href="${esc(view.url)}" target="_blank" rel="noopener"><img src="${esc(view.url)}" alt="AI-generated hypothesis: ${esc(view.label)}"></a><figcaption><span>AI · hypothesis</span> ${esc(view.label)}</figcaption></figure>`).join('');
  $('assisted-accept-label').hidden=false;connection();notify();
 }
 function fail(error){busy=false;accepted=false;connection();$('assisted-status').textContent=error.message;notify();}
 $('assisted-generate').onclick=async()=>{
  if(busy||!available||!getSource())return;
  clear();source=getSource().file;busy=true;connection();notify();$('assisted-status').textContent='Preparing to generate four views…';
  try{const result=await api('/api/pro/views',{method:'POST',headers:{'Content-Type':source.type},body:source});await inspect(result.id);}catch(error){fail(error);}
 };
 return {
  get enabled(){return enabled;},get blocked(){return enabled&&(busy||!accepted||views.length!==4||getSource()?.file!==source);},
  setConnection(value){available=value===true;connection();},
  sourceChanged(){if(source&&getSource()?.file!==source)clear();else connection();},
  async attachments(){
   if(!enabled)return [];
   if(!accepted||views.length!==4||getSource()?.file!==source)throw Error('Review the four generated views or turn this option off to use only your photos.');
   return Promise.all(views.map(async view=>{const response=await fetch(view.url,{credentials:'same-origin'});if(!response.ok)throw Error('A generated view is no longer available.');const blob=await response.blob();return {...view,file:new File([blob],view.name,{type:blob.type})};}));
  }
 };
}
