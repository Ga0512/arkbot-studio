export const palettes = {
  original: {label:'Original',colors:null},
  areia: {label:'Sand',colors:{wall:'#d7d0c2',fabric:'#d8ccb7',accentGreen:'#a39d81',accentTerra:'#b89475',wood:'#c1a078',rug:'#d5cbb8'}},
  salvia: {label:'Sage',colors:{wall:'#c5ccc0',fabric:'#b8c1b0',accentGreen:'#617466',accentTerra:'#c49b7e',wood:'#ae916e',rug:'#dad3c4'}},
  noite: {label:'Contrast',colors:{wall:'#9a9d92',fabric:'#777e75',accentGreen:'#d3c8b2',accentTerra:'#b66f51',wood:'#987046',rug:'#c9c1ae'}}
};
export function materialRole(material){
  if(material.userData?.surfaceRole)return material.userData.surfaceRole;
  const name=material.name.toLowerCase();
  if(name.includes('parede'))return 'wall';
  if(name.includes('sálvia'))return 'accentGreen';
  if(name.includes('almofada')&&name.includes('terracota'))return 'accentTerra';
  if(name.includes('sofá'))return 'fabric';
  if(name.includes('madeira'))return 'wood';
  if(name.includes('tapete'))return 'rug';
  return '';
}
export function transmitsLight(material){return ['glass','curtain'].includes(materialRole(material))||material.transmission>=.8||material.transparent&&material.opacity<=.15;}
export function applyPalette(root,name){
  const palette=palettes[name];if(!palette)return;
  root.traverse(node=>{if(!node.isMesh)return;for(const material of Array.isArray(node.material)?node.material:[node.material]){
    const role=materialRole(material),color=palette.colors?.[role];
    if(name==='original'&&material.userData.originalColor)material.color.set(material.userData.originalColor);
    else if(color)material.color.set(color);
  }});
}
