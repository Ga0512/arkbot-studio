import {demoHasPhoto} from './demo-provenance.mjs';
export const featuredSceneId='owner-reviewed-living';
export function featuredSpace(demos,{local=false}={}){
 const usable=demos.filter(d=>d?.model&&d.thumbnail&&demoHasPhoto(d)&&(!d.localOnly||local)&&(local||d.publishable===true&&d.showcaseApproved===true));
 return usable.find(d=>d.id===featuredSceneId||d.canonicalSceneId===featuredSceneId)||usable.find(d=>d.localOnly)||usable.find(d=>d.featured===true)||usable[0]||null;
}
