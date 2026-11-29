import {showcaseExamples,showcaseGroup} from './landing-selection.mjs';
import {demoHasPhoto} from './demo-provenance.mjs';
const filters={all:'All spaces',interiors:'Interiors',layouts:'Homes & layouts',hospitality:'Hospitality'};
const descriptions={
 'contemporary-living':'A connected living area with a staircase and space to gather.',
 'warm-bedroom':'Linen, warm wood and a quieter furniture arrangement.',
 'white-island-kitchen':'A bright kitchen with an island at the center.',
 'two-bedroom-apartment':'Two bedrooms, connected living spaces and a balcony.',
 'garden-bungalow':'A single-storey home with three bedrooms and outdoor space.',
 'two-storey-villa':'Explore the connection between two floors and an internal staircase.',
 'hotel-lobby':'A reception desk, lounge seating and a shared arrival space.',
 'junior-suite':'A guest suite with its own sitting area.',
 'accessible-suite':'A guest-room layout with a roll-in shower.'
};
const groupNames={interiors:'Interior',layouts:'Home & layout',hospitality:'Hospitality'};
export function galleryMarkup(){return `<div class="showcase-gallery"><div class="showcase-filter-bar"><div class="showcase-filters" role="group" aria-label="Filter spaces">${Object.entries(filters).map(([key,label])=>`<button id="showcase-filter-${key}" type="button" data-showcase-filter="${key}" aria-pressed="${key==='all'}">${label}<span id="showcase-count-${key}"></span></button>`).join('')}</div><span id="showcase-results" class="showcase-results" role="status" aria-live="polite"></span></div><div id="showcase-grid" class="showcase-grid"><p role="status">Loading spaces…</p></div><p class="showcase-disclosure">Every reconstruction includes its original photograph. Curated models are a separate collection for exploring the editor; they are not ArkBot AI reconstructions.</p><dialog id="showcase-dialog" class="showcase-dialog" aria-labelledby="showcase-dialog-title"><div class="showcase-dialog-top"><div><span id="showcase-dialog-kind" class="showcase-kicker"></span><h2 id="showcase-dialog-title">Explore a space</h2></div><button id="showcase-close" class="light" type="button" aria-label="Close the space preview">Close</button></div><div id="showcase-preview-content" class="showcase-preview-content"><figure id="showcase-original" class="showcase-original" hidden><figcaption>Original photo</figcaption><img id="showcase-original-image" alt="Original reference photograph"></figure><div id="showcase-player" class="showcase-player"></div></div><div class="showcase-dialog-bottom"><div><p id="showcase-dialog-description"></p><p id="showcase-credit" class="showcase-credit"></p></div><a id="showcase-editor" class="button accent" href="/new">Open the editor</a></div></dialog></div>`;}

function publicLink(value){try{if(typeof value==='string'&&value.startsWith('/preview/')&&!/[\\\r\n]/.test(value)){const local=new URL(value,'https://arkbot.invalid');return local.pathname.startsWith('/preview/')?local.pathname+local.search:null;}const url=new URL(value);return ['https:','http:'].includes(url.protocol)&&!url.username&&!url.password?url.href:null;}catch{return null;}}
const sourceLabel=d=>d.sourceKind==='study'?(d.galleryLabel||'Owner-reviewed study'):d.sourceKind==='library'?'Curated model':'Editable example';
function nativeView(demo){return ['walk','orbit','top'].includes(demo.initialView)?demo.initialView:showcaseGroup(demo)==='layouts'?'orbit':'walk';}
export function mountShowcaseGallery({demos=[],escape,root=document,excludeIds=[],excludeScenes=[]}={}){
 if(typeof escape!=='function')throw TypeError('An HTML escaping function is required.');
 const $=id=>root.getElementById(id),spaces=showcaseExamples(demos,{excludeIds,excludeScenes}),available=new Map(spaces.map(d=>[d.id,d])),grid=$('showcase-grid'),dialog=$('showcase-dialog'),player=$('showcase-player');
 let filter='all',openedId=null,opener=null;
 const title=d=>d.titleEn||d.title||'Explore a space';
 const description=d=>d.galleryDescription||descriptions[d.id]||'Explore this model, inspect its layout and try the editing tools.';
 const image=(d,url,label)=>`<span class="showcase-image-frame"><img src="${escape(url)}" alt="${escape(label+': '+title(d))}" width="900" height="650" loading="lazy" decoding="async" data-showcase-image="${escape(d.id)}"><span class="showcase-image-fallback" hidden>${escape(label)} unavailable.</span><span class="showcase-frame-label">${escape(label)}</span></span>`;
 const card=d=>{
  const group=showcaseGroup(d),library=d.sourceKind==='library',comparison=demoHasPhoto(d);
  const pictures=comparison?image(d,d.reference,'Original photo')+image(d,d.thumbnail,'3D reconstruction'):image(d,d.thumbnail,'3D model');
  return `<article class="showcase-card showcase-card-${group}${comparison?' showcase-card-comparison':''}${d.showcaseFeatured&&!comparison?' showcase-card-featured':''}"><button class="showcase-image${comparison?' showcase-comparison':''}" type="button" data-showcase-open="${escape(d.id)}" aria-label="Explore ${escape(title(d))} in 3D${comparison?' and compare its original photograph':''}">${pictures}${comparison?'':`<span class="showcase-model-tag">${escape(sourceLabel(d))}</span>`}<span class="showcase-image-action">Explore in 3D</span></button><div class="showcase-card-copy"><span class="showcase-kicker">${escape(d.galleryCategory||groupNames[group])}</span><h3><button type="button" data-showcase-open="${escape(d.id)}">${escape(title(d))}</button></h3><p>${escape(description(d))}</p><div class="showcase-card-footer"><span>${library?escape(d.author||'Licensed collection'):d.sourceKind==='study'?'Attended refinement':'Reference-based interpretation'}</span><a href="/demo/${encodeURIComponent(d.id)}">Open editor</a></div>${comparison?`<p class="showcase-photo-credit">Original photo${d.photoAuthor?' by '+escape(d.photoAuthor):' supplied for this reconstruction'}.</p>`:''}</div></article>`;
 };
 const section=(label,description,items)=>items.length?`<div class="showcase-collection-heading"><h3>${label}</h3><p>${description}</p></div>`+items.map(card).join(''):'';
 const render=()=>{
  const visible=spaces.filter(d=>filter==='all'||showcaseGroup(d)===filter);
  for(const key of Object.keys(filters)){const button=$('showcase-filter-'+key),count=spaces.filter(d=>key==='all'||showcaseGroup(d)===key).length;button.setAttribute('aria-pressed',String(key===filter));$('showcase-count-'+key).textContent=String(count);button.disabled=key!=='all'&&count===0;}
  $('showcase-results').textContent=visible.length+' '+(visible.length===1?'space':'spaces')+' to explore';
  grid.innerHTML=visible.length?section('From real photographs','Original photo and reconstruction, shown together for comparison.',visible.filter(d=>demoHasPhoto(d)))+section('More spaces to explore','Curated 3D demonstrations. These models do not have an original-photo reconstruction comparison.',visible.filter(d=>!demoHasPhoto(d))):`<div class="showcase-empty"><h3>No spaces in this category yet.</h3><p>Choose another category to explore the available models.</p><button type="button" data-showcase-reset class="light">View all spaces</button></div>`;
 };
 const preview=id=>{
  const d=available.get(id);if(!d)return;openedId=id;opener=root.activeElement;const path=encodeURIComponent(d.id),view=nativeView(d);$('showcase-dialog-title').textContent=title(d);$('showcase-dialog-kind').textContent=d.sourceKind==='study'?sourceLabel(d):d.sourceKind==='library'?'Curated editor demo · '+(d.galleryCategory||groupNames[showcaseGroup(d)]):'Reference-based example';$('showcase-dialog-description').textContent=description(d);$('showcase-editor').href='/demo/'+path+'?view='+view;
  const library=d.sourceKind==='library',source=publicLink(d.sourceURL),license=publicLink(d.licenseURL||d.photoLicenseURL),author=d.author||d.photoAuthor;
  $('showcase-credit').innerHTML=(author?(source?`By <a href="${escape(source)}" target="_blank" rel="noopener noreferrer">${escape(author)}</a>`:'By '+escape(author)):'Source credit available in the editor')+(license?` · <a href="${escape(license)}" target="_blank" rel="noopener noreferrer">${escape(d.license||d.photoLicense||'License')}</a>`:'')+(d.sourceKind==='study'?'. Private owner-reviewed study, refined with assistance; not a fresh automatic-generation benchmark.':library?'. Curated model for trying the tools; not generated by ArkBot.':'. Approximate interpretation; dimensions are not verified.');
  const hasPhoto=demoHasPhoto(d);$('showcase-original').hidden=!hasPhoto;$('showcase-preview-content').classList.toggle('has-original',hasPhoto);if(hasPhoto){$('showcase-original-image').src=d.reference;$('showcase-original-image').alt='Original photograph: '+title(d);}else $('showcase-original-image').removeAttribute('src');
  player.replaceChildren();player.innerHTML=`<iframe src="/embed/demo/${path}?view=${view}" title="${escape(title(d))} — view-only 3D preview" allow="fullscreen" allowfullscreen></iframe>`;dialog.showModal();$('showcase-close').focus();
 };
 for(const key of Object.keys(filters))$('showcase-filter-'+key).onclick=()=>{filter=key;render();};
 grid.onclick=event=>{const button=event.target.closest('[data-showcase-open]');if(button)preview(button.dataset.showcaseOpen);else if(event.target.closest('[data-showcase-reset]')){filter='all';render();}};
 // A missing thumbnail never substitutes a different room or a stock photograph.
 const imageError=event=>{const img=event.target;if(!img?.dataset?.showcaseImage)return;img.hidden=true;const fallback=img.parentElement?.querySelector('.showcase-image-fallback');if(fallback)fallback.hidden=false;};
 grid.addEventListener?.('error',imageError,true);
 $('showcase-close').onclick=()=>dialog.close();dialog.onclose=()=>{player.replaceChildren();const trigger=root.querySelector?.(`[data-showcase-open="${openedId}"]`);if(trigger)trigger.focus();else if(opener?.isConnected)opener.focus();};
 dialog.onclick=event=>{if(event.target===dialog)dialog.close();};
 render();
 return{get count(){return spaces.length;},destroy(){player.replaceChildren();grid.removeEventListener?.('error',imageError,true);grid.onclick=null;dialog.onclose=null;dialog.onclick=null;for(const key of Object.keys(filters))$('showcase-filter-'+key).onclick=null;}};
}
