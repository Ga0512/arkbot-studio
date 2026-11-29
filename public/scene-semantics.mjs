const clean=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[_-]/g,' ').toLowerCase();
const kinds=new Set(['floor','wall','ceiling','furniture','window','door','rug']);
function namedRole(name){
 const n=clean(name);
 if(/\b(ceiling|forro|teto|roof)\b/.test(n))return 'ceiling';
 if(/\b(floor|piso|chao)\b/.test(n)&&!/lamp|luminaria|light/.test(n))return 'floor';
 if(/\b(rug|carpet|tapete)\b/.test(n))return 'rug';
 if(/\b(curtain|curtains|cortina|flower|flowers|ceramics?|sculpture|plant|basket|throw|pendant|lamp|downlight|sconce|slats?|panels?|backing|recess|light|fixing|leaf|leaves|stem|petal|vase|book|screen|tv|seam|stitch)\b/.test(n))return 'detail';
 if(/\b(window|glazing|janela|pane)\b/.test(n))return 'window';
 if(/\b(door|porta)\b/.test(n))return 'door';
 if(/\b(wall|walls|parede|paredes|pier|skirting)\b/.test(n)&&!/media|tv|cabinet|clock/.test(n))return 'wall';
 if(/\b(sofa|couch|sectional|table|tables|mesa|mesas|chair|cadeira|bed|cama|cabinet|console|rack|armario|stair|stairs|staircase|escada|bench|banco)\b/.test(n))return 'furniture';
 return null;
}
export function planRole(node){
 if(kinds.has(node.userData?.planRole)||node.userData?.planRole==='detail')return node.userData.planRole;
 if(kinds.has(node.userData?.kind))return node.userData.kind;
 const named=namedRole(node.name);if(named)return named;
 for(let p=node.parent;p;p=p.parent){if(kinds.has(p.userData?.planRole)||p.userData?.planRole==='detail')return p.userData.planRole;if(kinds.has(p.userData?.kind))return p.userData.kind;const inherited=namedRole(p.name);if(inherited)return inherited;}
 return null;
}
export function furnitureLabel(node){
 const n=clean(node?.name);
 if(/sofa|couch|sectional/.test(n))return 'Sofa';if(/table|mesa/.test(n))return 'Table';if(/chair|cadeira/.test(n))return 'Chair';if(/bed|cama/.test(n))return 'Bed';if(/stair|escada/.test(n))return 'Stairs';if(/media|console|rack/.test(n))return 'Media console';if(/cabinet|armario/.test(n))return 'Cabinet';return '';
}
/** Accept original flags and both Astra group conventions in existing exports. */
export function normalizeSceneSemantics(root){
 root.traverse(node=>{
  const semanticGroup=typeof node.userData?.semanticGroup==='string'&&node.userData.semanticGroup.trim();
  if((node.userData?.editableGroup!==true&&!semanticGroup)||node.userData.editable===true)return;
  if(/\b(architecture|arquitetura)\b/.test(clean(node.name))){
   node.traverse(mesh=>{if(!mesh.isMesh)return;const role=planRole(mesh);if(['floor','wall','ceiling','window','door'].includes(role)){mesh.userData.kind=role;mesh.userData.editable=true;}});
  }else{node.userData.editable=true;const role=namedRole(node.name);if(role==='detail'||role==='rug')node.userData.planRole=role;node.userData.kind=role==='floor'||role==='wall'||role==='ceiling'?role:'furniture';}
 });
 return root;
}
