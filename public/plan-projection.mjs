const finite=n=>typeof n==='number'&&Number.isFinite(n);
export function planBounds(points){
  const valid=points.filter(p=>p?.length===2&&p.every(finite));if(!valid.length)return {minX:-1,minZ:-1,maxX:1,maxZ:1,width:2,depth:2};
  let minX=Math.min(...valid.map(p=>p[0])),maxX=Math.max(...valid.map(p=>p[0])),minZ=Math.min(...valid.map(p=>p[1])),maxZ=Math.max(...valid.map(p=>p[1]));
  const padding=Math.max(.25,Math.max(maxX-minX,maxZ-minZ)*.06);minX-=padding;maxX+=padding;minZ-=padding;maxZ+=padding;
  return {minX,minZ,maxX,maxZ,width:maxX-minX,depth:maxZ-minZ};
}
export function convexHull(points){
  const unique=[...new Map(points.filter(p=>p.every(finite)).map(p=>[p.map(v=>v.toFixed(5)).join(','),p])).values()].sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
  if(unique.length<3)return unique;
  const cross=(o,a,b)=>(a[0]-o[0])*(b[1]-o[1])-(a[1]-o[1])*(b[0]-o[0]),lower=[],upper=[];
  for(const p of unique){while(lower.length>1&&cross(lower.at(-2),lower.at(-1),p)<=0)lower.pop();lower.push(p);}
  for(const p of [...unique].reverse()){while(upper.length>1&&cross(upper.at(-2),upper.at(-1),p)<=0)upper.pop();upper.push(p);}
  return lower.slice(0,-1).concat(upper.slice(0,-1));
}
export function planPose(position,direction,bounds){
  if(![position.x,position.z,direction.x,direction.z].every(finite))return null;
  const margin=Math.min(bounds.width,bounds.depth)*.025,minX=bounds.minX+margin,maxX=bounds.maxX-margin,minZ=bounds.minZ+margin,maxZ=bounds.maxZ-margin;
  return {x:Math.max(minX,Math.min(maxX,position.x)),z:Math.max(minZ,Math.min(maxZ,position.z)),heading:Math.atan2(direction.x,-direction.z)*180/Math.PI,hasDirection:Math.hypot(direction.x,direction.z)>.01,outside:position.x<minX||position.x>maxX||position.z<minZ||position.z>maxZ};
}
export function horizontalFov(vertical,aspect){return Math.min(140,Math.max(15,2*Math.atan(Math.tan(vertical*Math.PI/360)*aspect)*180/Math.PI));}
export function viewCone(radius,fov){const a=fov*Math.PI/360,x=radius*Math.sin(a),z=-radius*Math.cos(a);return `M 0 0 L ${-x} ${z} A ${radius} ${radius} 0 0 1 ${x} ${z} Z`;}
export function floorPath(polygons){return polygons.map(points=>{const area=points.reduce((s,p,i)=>{const q=points[(i+1)%points.length];return s+p[0]*q[1]-q[0]*p[1];},0),ordered=area<0?[...points].reverse():points;return 'M '+ordered.map(p=>p.map(n=>n.toFixed(4)).join(' ')).join(' L ')+' Z';}).join(' ');}
