let panelNumber=0;
const validColor=value=>/^#[a-fA-F0-9]{6}$/.test(value||'');
const element=(tag,className,text)=>{const node=document.createElement(tag);if(className)node.className=className;if(text!==undefined)node.textContent=text;return node;};

/** Uses only the presentation fields returned by the API; never references photos. */
export function mountPropertyPanel({project,host,api,toast=()=>{}}){
  if(typeof host==='string')host=document.querySelector(host);
  if(!host)return {element:null,update(){},destroy(){}};
  const panel=element('section','property-panel sidebar-section'),preview=element('div','property-brand-preview');
  const prefix='property-panel-'+(++panelNumber);let current=project,destroyed=false,busy=false;
  panel.append(element('span','sidebar-label',project.owner?'Property presentation':'Presented by'));
  panel.append(preview);host.append(panel);
  function renderPreview(){
    const presentation=current.presentation||{},color=validColor(presentation.brandColor)?presentation.brandColor:'#90a37d';
    panel.style.setProperty('--property-brand',color);preview.replaceChildren();
    if(presentation.agency)preview.append(element('strong','property-agency',presentation.agency));
    if(presentation.propertyCode)preview.append(element('span','property-code','Property '+presentation.propertyCode));
    if(presentation.showContact===true){
      if(presentation.agent)preview.append(element('span','property-agent',presentation.agent));
      if(/^\d{8,15}$/.test(presentation.whatsapp||'')){
        const contact=element('a','property-contact','Chat on WhatsApp');contact.href='https://wa.me/'+presentation.whatsapp;contact.target='_blank';contact.rel='noopener noreferrer';preview.append(contact);
      }
    }
    preview.hidden=!preview.childElementCount;
    panel.hidden=!current.owner&&!preview.childElementCount;
  }
  let form,fieldset,status,saveButton;const controls={};
  if(project.owner){
    form=element('form','property-form');fieldset=element('fieldset','property-fieldset');
    const addInput=(name,label,type='text',hint)=>{
      const row=element('div','property-field'),id=prefix+'-'+name,input=element('input','text-input');
      input.id=id;input.name=name;input.type=type;input.maxLength=name==='whatsapp'?30:100;
      const caption=element('label','field-label',label);caption.htmlFor=id;row.append(caption,input);
      if(hint){const description=element('p','property-hint',hint);description.id=id+'-hint';input.setAttribute('aria-describedby',description.id);row.append(description);}
      if(type==='tel'){input.autocomplete='tel';input.inputMode='tel';input.placeholder='+1 415 555 0100';}
      if(type==='color'){input.className='property-color';input.removeAttribute('maxlength');}
      controls[name]=input;fieldset.append(row);
    };
    addInput('agency','Agency or brand');addInput('agent','Agent or contact');addInput('whatsapp','WhatsApp','tel','Include the country and area codes.');addInput('propertyCode','Property code');addInput('brandColor','Brand color','color');
    const checkLabel=element('label','property-contact-option'),checkbox=element('input');checkbox.type='checkbox';checkbox.name='showContact';checkbox.id=prefix+'-showContact';controls.showContact=checkbox;
    checkLabel.append(checkbox,element('span',null,'Show contact and WhatsApp on the public tour'));fieldset.append(checkLabel);
    fieldset.append(element('p','property-hint','Your brand and property code identify the listing. Contact details appear only when this option is selected.'));
    saveButton=element('button','light property-save','Save presentation');saveButton.type='submit';fieldset.append(saveButton);
    status=element('p','property-status');status.setAttribute('role','status');status.setAttribute('aria-live','polite');form.append(fieldset,status);panel.append(form);
    const loadControls=()=>{const presentation=current.presentation||{};for(const key of ['agency','agent','whatsapp','propertyCode'])controls[key].value=presentation[key]||'';controls.brandColor.value=validColor(presentation.brandColor)?presentation.brandColor:'#90a37d';controls.showContact.checked=presentation.showContact===true;};
    loadControls();
    form.addEventListener('submit',async event=>{
      event.preventDefault();if(busy||!form.reportValidity())return;
      const payload={agency:controls.agency.value.trim(),agent:controls.agent.value.trim(),whatsapp:controls.whatsapp.value.replace(/\D/g,''),propertyCode:controls.propertyCode.value.trim(),brandColor:controls.brandColor.value,showContact:controls.showContact.checked};
      if(payload.whatsapp&&!/^\d{8,15}$/.test(payload.whatsapp)){status.textContent='Enter a WhatsApp number with 8 to 15 digits, including country and area codes.';controls.whatsapp.focus();return;}
      busy=true;fieldset.disabled=true;saveButton.textContent='Saving…';status.textContent='';
      try{
        const saved=await api('/api/projects/'+current.id+'/presentation',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
        if(destroyed)return;Object.assign(current,saved);current.presentation=saved.presentation||payload;renderPreview();loadControls();status.textContent='Presentation saved. Published tours now use these details.';toast('Presentation saved.');
      }catch(error){if(!destroyed){status.textContent=error.message;toast(error.message,true);}}
      finally{busy=false;if(!destroyed){fieldset.disabled=false;saveButton.textContent='Save presentation';}}
    });
  }
  renderPreview();
  return {element:panel,update(nextProject){current=nextProject;renderPreview();if(form&&!busy){const presentation=current.presentation||{};for(const key of ['agency','agent','whatsapp','propertyCode'])controls[key].value=presentation[key]||'';controls.brandColor.value=validColor(presentation.brandColor)?presentation.brandColor:'#90a37d';controls.showContact.checked=presentation.showContact===true;}},destroy(){destroyed=true;panel.remove();}};
}
