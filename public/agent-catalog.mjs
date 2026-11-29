export function validAgentCatalog(c){
 if(!c||!Array.isArray(c.objects)||!c.objects.length||c.objects.length>600||JSON.stringify(c).length>55000)return false;
 const ids=new Set();for(const o of c.objects){if(!/^o\d{1,3}$/.test(o.id)||ids.has(o.id)||typeof o.name!=='string'||o.name.length>250||!['floor','wall','ceiling','furniture','window','door','rug'].includes(o.kind))return false;ids.add(o.id);
  for(const field of ['position','rotation','dimensions'])if(!Array.isArray(o[field])||o[field].length!==3||o[field].some(n=>!Number.isFinite(n)||Math.abs(n)>1000))return false;
  if(!Array.isArray(o.materials)||o.materials.length>150||o.materials.some(m=>!/^m\d{1,3}$/.test(m.id)||typeof m.name!=='string'||m.name.length>250||!/^#[a-f\d]{6}$/i.test(m.color)))return false;
 }return true;
}

const finiteTriple=v=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite);
export function validateAgentActions(catalog,actions){
 if(!Array.isArray(actions)||actions.length>32)throw Error('Use up to 32 changes per message.');
 const objects=new Map(catalog.objects.map(o=>[o.id,o]));
 for(const action of actions){
  const object=objects.get(action.objectId);if(!object)throw Error('The requested object no longer exists in this scene.');
  if(!['color','move','rotate','resize','visibility'].includes(action.type))throw Error('This test changes the colors, position, rotation, size and visibility of existing objects.');
  if(action.type!=='color'&&object.kind!=='furniture')throw Error('Only color changes are available for walls and structure in this test.');
  if(action.type==='color'){
   if(!/^#[a-f\d]{6}$/i.test(action.color||'')||!Array.isArray(action.materialIds)||!action.materialIds.length||action.materialIds.some(id=>!object.materials.some(m=>m.id===id)))throw Error('The requested color or materials are invalid.');
  }
  if(action.type==='move'&&(!finiteTriple(action.position)||action.position.some(n=>Math.abs(n)>100)))throw Error('Invalid position.');
  if(action.type==='rotate'&&(!finiteTriple(action.rotation)||action.rotation.some(n=>Math.abs(n)>Math.PI*4)))throw Error('Invalid rotation.');
  if(action.type==='resize'&&(!finiteTriple(action.dimensions)||action.dimensions.some(n=>n<.02||n>30)||object.dimensions.some(n=>n<=0||!Number.isFinite(n))))throw Error('Use dimensions between 0.02 and 30 meters.');
  if(action.type==='visibility'&&typeof action.visible!=='boolean')throw Error('Invalid visibility.');
 }
 return actions;
}
