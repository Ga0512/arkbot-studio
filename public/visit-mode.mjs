/** Public visits and all embeds expose navigation; examples remain editable in the studio. */
export function canEditVisit({owner=false,demoId,embed=false}={}){
 return !embed&&(owner===true||Boolean(demoId));
}
export function configureReadOnlyVisit(root){
 const actions=root.querySelector('.header-actions'),download=root.querySelector('#download'),ply=root.querySelector('#download-ply');
 if(actions&&download)actions.replaceChildren(...[download,ply].filter(Boolean));else actions?.remove();
 for(const selector of ['.studio-sidebar','#compare-dialog','#share-dialog','#controls-dialog p:last-child'])root.querySelector(selector)?.remove();
 root.querySelector('.studio-shell')?.classList.add('navigation-only');
}
