// Variant IDs are mirrored by the trusted Blender builder. Dimensions remain
// width/height/depth, with the pivot at center and the local front toward +Z.
export const FURNITURE_CATALOG = [
  ...[['straight','Straight'],['chaise-left','Left chaise'],['chaise-right','Right chaise'],['sectional-left','Left sectional'],['sectional-right','Right sectional'],['curved','Curved'],['modular','Modular']].map(([id,label])=>({id,type:'sofa',label})),
  ...[['upholstered','Upholstered headboard'],['platform','Platform'],['tufted','Tufted headboard']].map(([id,label])=>({id,type:'bed',label})),
  ...[['rectangular','Rectangular'],['round','Round'],['oval','Oval'],['nesting','Nesting tables']].map(([id,label])=>({id,type:'table',label})),
  ...[['dining','Dining'],['armchair','Armchair'],['lounge','Lounge chair']].map(([id,label])=>({id,type:'chair',label})),
  ...[['sideboard','Sideboard'],['media','Media cabinet'],['kitchen','Kitchen cabinet'],['wardrobe','Wardrobe']].map(([id,label])=>({id,type:'cabinet',label})),
  ...[['floor','Floor lamp'],['pendant','Pendant'],['globe','Globe']].map(([id,label])=>({id,type:'lamp',label})),
];
export const variantsFor = type => FURNITURE_CATALOG.filter(item=>item.type===type);
export function variantForObject(obj={}) {
  const type=obj.type||obj.objectType||obj.userData?.objectType;
  const requested=obj.variant||obj.userData?.variant;
  if(variantsFor(type).some(item=>item.id===requested))return requested;
  if(type==='sofa')return 'straight';
  if(type==='table')return obj.style==='round'||obj.style==='rounded'?'round':'rectangular';
  return {bed:'upholstered',chair:'dining',cabinet:'sideboard',lamp:'floor'}[type]||'default';
}
