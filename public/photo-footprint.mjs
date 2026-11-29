// Pure navigation/map math for a partial photo-derived point cloud, not a survey.
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const unit=a=>{const n=Math.hypot(...a);if(!Number.isFinite(n)||n<1e-8)throw Error('Invalid photo camera basis.');return a.map(v=>v/n);};
const finite3=v=>Array.isArray(v)&&v.length===3&&v.every(Number.isFinite);
export function photoBasis(crop){
 const forward=unit(crop.viewForwardThree||[0,0,-1]),right=unit(cross(forward,crop.viewUpThree||[0,1,0])),up=unit(cross(right,forward));return {forward,right,up};
}
export function validateFootprint(plan){
 if(plan?.coordinateSystem!=='three-y-up'||plan.stride!==6||!finite3(plan.bounds?.min)||!finite3(plan.bounds?.max)||plan.bounds.max.some((n,i)=>n<plan.bounds.min[i]))throw Error('Invalid reference footprint.');
 if(!Array.isArray(plan.points)||!plan.points.length||plan.points.length%6||plan.points.length>600000||plan.points.some((n,i)=>!Number.isFinite(n)||(i%6>=3&&(n<0||n>255))))throw Error('Invalid footprint points.');return plan;
}
export function mapProjection(bounds,width,height,padding=18){
 const minX=Math.min(0,bounds.min[0]),maxX=Math.max(0,bounds.max[0]),minZ=Math.min(0,bounds.min[2]),maxZ=Math.max(0,bounds.max[2]);
 const spanX=Math.max(.01,maxX-minX),spanZ=Math.max(.01,maxZ-minZ),scale=Math.min((width-padding*2)/spanX,(height-padding*2)/spanZ);
 const left=(width-spanX*scale)/2,top=(height-spanZ*scale)/2;
 return {scale,project:(x,z)=>[left+(x-minX)*scale,top+(z-minZ)*scale],unproject:(x,y)=>[(x-left)/scale+minX,(y-top)/scale+minZ]};
}
export function constrainPhotoWalk(position,crop){
 const {forward,right,up}=photoBasis(crop),b=crop.bounds;
 if(!finite3(position)||!finite3(b?.min)||!finite3(b?.max))throw Error('Invalid walk boundary.');
 let maxDepth=0;for(const x of [b.min[0],b.max[0]])for(const y of [b.min[1],b.max[1]])for(const z of [b.min[2],b.max[2]])maxDepth=Math.max(maxDepth,dot([x,y,z],forward));
 const depth=Math.min(Math.max(0,dot(position,forward)),Math.max(.01,maxDepth*.82)),halfAngle=Math.min(75,Math.max(5,crop.camera?.hfovDeg/2||40))*Math.PI/180;
 const comfort=Math.max(.01,maxDepth*.012),sideLimit=Math.tan(halfAngle)*depth*.85+comfort,side=Math.max(-sideLimit,Math.min(sideLimit,dot(position,right)));
 const height=Math.max(.05,b.max[1]-b.min[1]),rise=Math.max(-height*.17,Math.min(height*.17,dot(position,up)));
 return forward.map((n,i)=>n*depth+right[i]*side+up[i]*rise);
}
