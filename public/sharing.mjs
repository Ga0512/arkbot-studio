const attr=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const id=value=>{if(!/^[a-zA-Z0-9_-]{1,80}$/.test(value||''))throw Error('Invalid tour ID.');return value;};
export function sharingLinks({origin,shareId,demoId}){
  const base=new URL(origin);if(!['https:','http:'].includes(base.protocol)||base.username||base.password)throw Error('Invalid sharing URL.');
  const root=base.origin;
  if(demoId)return {url:root+'/demo/'+id(demoId),embed:root+'/embed/demo/'+id(demoId)};
  const token=id(shareId);return {shareId:token,url:root+'/v/'+token,embed:root+'/embed/'+token};
}
export function embedCode({url,title='3D tour',height=600}){
  const parsed=new URL(url);if(!['https:','http:'].includes(parsed.protocol)||parsed.username||parsed.password)throw Error('Invalid embed URL.');
  const size=Number(height);if(!Number.isInteger(size)||size<300||size>1200)throw Error('Use a height between 300 and 1200 pixels.');
  return `<iframe src="${attr(parsed.href)}" title="${attr(title)}" width="100%" height="${size}" style="display:block;width:100%;max-width:100%;border:0;border-radius:12px" loading="lazy" allow="fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>`;
}
