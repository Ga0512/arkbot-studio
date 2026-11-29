// Curated after inspecting the actual nine public previews on 2026-11-24.
// Keep legacy examples accessible, without using them as landing-page proof.
const selected=['white-island-kitchen','warm-bedroom'];
export function landingExamples(demos=[]){
 const models=new Set(),result=[];
 for(const id of selected){const demo=demos.find(d=>d.id===id);if(!demo?.model||!demo.thumbnail)continue;const model=demo.geometrySha256||new URL(demo.model,'https://arkbot.invalid').pathname;if(models.has(model))continue;models.add(model);result.push(demo);}
 return result;
}
export const landingExampleNotes={
 'white-island-kitchen':{name:'A kitchen to explore.',description:'Inspect the island and circulation. Open the editor to try colors and furniture placement.',tag:'Kitchen'},
 'warm-bedroom':{name:'A room to make your own.',description:'Explore the bedroom layout, compare finishes and save an alternative direction.',tag:'Bedroom'}
};

const sceneId=value=>typeof value==='string'&&/^[a-zA-Z0-9_-]{1,80}$/.test(value);
const identityValue=value=>typeof value==='string'&&value.trim()&&value.length<=256?value.trim().toLowerCase():null;
function stableAsset(value,base='https://arkbot.invalid/'){
 if(typeof value!=='string'||!value||value.length>4096)return null;
 try{const url=new URL(value,base);if(!['https:','http:'].includes(url.protocol)||url.username||url.password)return null;url.search='';url.hash='';return url.href;}catch{return null;}
}

/** One room can have several exports, cameras and asset URLs. These are aliases,
 * not different gallery examples. Only explicit provenance joins rooms; a shared
 * publisher homepage or category never does. */
export function sceneIdentityKeys(demo){
 if(!demo||typeof demo!=='object')return [];
 const keys=[];
 for(const id of [demo.id,demo.canonicalSceneId,...(Array.isArray(demo.sceneAliases)?demo.sceneAliases.slice(0,20):[])])if(sceneId(id))keys.push('scene:'+id);
 const geometry=identityValue(demo.geometrySha256);if(geometry)keys.push('geometry:'+geometry);
 const model=stableAsset(demo.model);if(model)keys.push('model:'+model);
 if(demo.sourceKind!=='library'){
  for(const field of ['referenceSha256','sourcePhotoSha256','photoSha256']){const value=identityValue(demo[field]);if(value)keys.push('photo:'+value);}
  const reference=stableAsset(demo.reference,model||undefined);if(reference)keys.push('reference:'+reference);
  for(const value of [demo.sourcePhotoURL,demo.originalPhotoURL]){const source=stableAsset(value);if(source)keys.push('source-photo:'+source.replace(/\/$/,''));}
  const source=stableAsset(demo.sourceURL);if(source&&/\/(?:photo|photos)\/[^/]+/.test(new URL(source).pathname))keys.push('source-photo:'+source.replace(/\/$/,''));
 }
 return [...new Set(keys)];
}

/** Excluding the hero reserves all its aliases, even through a chain of exports
 * sharing different pieces of provenance. No image or model is downloaded. */
export function showcaseExamples(demos=[],{excludeIds=[],excludeScenes=[]}={}){
 const records=[...demos,...excludeScenes],parents=records.map((_,i)=>i),owners=new Map();
 const find=i=>{while(parents[i]!==i){parents[i]=parents[parents[i]];i=parents[i];}return i;};
 const join=(a,b)=>{a=find(a);b=find(b);if(a!==b)parents[b]=a;};
 records.forEach((demo,i)=>{for(const key of sceneIdentityKeys(demo)){if(owners.has(key))join(i,owners.get(key));else owners.set(key,i);}});
 const excludedIds=new Set(excludeIds),blocked=new Set();
 records.forEach((demo,i)=>{if(i>=demos.length||excludedIds.has(demo?.id))blocked.add(find(i));});
 const seen=new Set(),result=[];
 for(let i=0;i<demos.length;i++){
  const demo=demos[i],identity=find(i);
  if(!demo||!sceneId(demo.id)||typeof demo.model!=='string'||!stableAsset(demo.model)||typeof demo.thumbnail!=='string'||!demo.thumbnail||blocked.has(identity)||seen.has(identity))continue;
  seen.add(identity);result.push(demo);
 }
 return result;
}

export function showcaseGroup(demo){
 const category=String(demo.category||demo.roomType||'').toLowerCase();
 if(['home','layout','layouts','floorplan','floor-plan','apartment','house'].includes(category))return 'layouts';
 if(['hospitality','hotel','suite','lobby'].includes(category))return 'hospitality';
 return 'interiors';
}
