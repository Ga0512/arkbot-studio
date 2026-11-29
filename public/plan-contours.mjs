import {planBounds} from './plan-projection.mjs';
const key=(x,y)=>x+','+y;
/** Union small 2D footprints into readable contours, retaining concavity and openings. */
export function unionFootprints(polygons,resolution=160){
 const points=polygons.flat();if(!points.length)return [];
 const b=planBounds(points),span=Math.max(b.width,b.depth),step=span/resolution;
 const w=Math.ceil(b.width/step),h=Math.ceil(b.depth/step),cells=new Uint8Array(w*h);
 for(const polygon of polygons){
  if(polygon.length<3)continue;
  const ys=polygon.map(p=>p[1]),first=Math.max(0,Math.floor((Math.min(...ys)-b.minZ)/step)),last=Math.min(h-1,Math.ceil((Math.max(...ys)-b.minZ)/step));
  for(let row=first;row<=last;row++){
   const z=b.minZ+(row+.5)*step,cross=[];
   for(let i=0,j=polygon.length-1;i<polygon.length;j=i++){const a=polygon[j],c=polygon[i];if((a[1]>z)!==(c[1]>z))cross.push(a[0]+(z-a[1])*(c[0]-a[0])/(c[1]-a[1]));}
   cross.sort((a,c)=>a-c);
   for(let i=0;i+1<cross.length;i+=2){const start=Math.max(0,Math.ceil((cross[i]-b.minX)/step-.5)),end=Math.min(w-1,Math.floor((cross[i+1]-b.minX)/step-.5));for(let col=start;col<=end;col++)cells[row*w+col]=1;}
  }
 }
 const edges=[],outgoing=new Map(),add=(x,y,xx,yy,dir)=>{const edge={a:[x,y],b:[xx,yy],dir,used:false};edges.push(edge);const k=key(x,y);if(!outgoing.has(k))outgoing.set(k,[]);outgoing.get(k).push(edge);};
 for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(cells[y*w+x]){
  if(!y||!cells[(y-1)*w+x])add(x,y,x+1,y,0);
  if(x===w-1||!cells[y*w+x+1])add(x+1,y,x+1,y+1,1);
  if(y===h-1||!cells[(y+1)*w+x])add(x+1,y+1,x,y+1,2);
  if(!x||!cells[y*w+x-1])add(x,y+1,x,y,3);
 }
 const contours=[];
 for(const start of edges){
  if(start.used)continue;const ring=[];let edge=start;
  while(edge&&!edge.used){edge.used=true;ring.push(edge.a);if(key(...edge.b)===key(...start.a))break;const options=(outgoing.get(key(...edge.b))||[]).filter(e=>!e.used),rank=d=>[1,0,3,2].indexOf(d);options.sort((a,c)=>rank((a.dir-edge.dir+4)%4)-rank((c.dir-edge.dir+4)%4));edge=options[0];}
  if(ring.length<4)continue;
  const simplified=ring.filter((p,i)=>{const a=ring[(i+ring.length-1)%ring.length],c=ring[(i+1)%ring.length];return (p[0]-a[0])*(c[1]-p[1])!==(p[1]-a[1])*(c[0]-p[0]);});
  if(simplified.length>=3)contours.push(simplified.map(p=>[b.minX+p[0]*step,b.minZ+p[1]*step]));
 }
 return contours;
}
export const contourPath=polygons=>polygons.map(p=>'M '+p.map(v=>v.map(n=>Number(n.toFixed(4))).join(' ')).join(' L ')+' Z').join(' ');
