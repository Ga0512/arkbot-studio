import * as THREE from './vendor/build/three.module.js';
import {convexHull,planBounds} from './plan-projection.mjs';
import {unionFootprints} from './plan-contours.mjs';
import {planRole,furnitureLabel,normalizeSceneSemantics} from './scene-semantics.mjs';
const cache=new WeakMap();
export const polygonArea=p=>Math.abs(p.reduce((sum,a,i)=>{const b=p[(i+1)%p.length];return sum+a[0]*b[1]-b[0]*a[1];},0))/2;
function footprint(mesh){
 const positions=mesh.geometry.attributes.position;if(!positions)return null;
 const previous=cache.get(mesh),matrix=mesh.matrixWorld.elements;
 if(previous&&previous.positions===positions&&previous.version===positions.version&&matrix.every((n,i)=>n===previous.matrix[i]))return previous;
 const points=[],bounds=new THREE.Box3(),p=new THREE.Vector3();
 for(let i=0;i<positions.count;i++){p.fromBufferAttribute(positions,i).applyMatrix4(mesh.matrixWorld);bounds.expandByPoint(p);points.push([p.x,p.z]);}
 const result={points:convexHull(points),minY:bounds.min.y,maxY:bounds.max.y,matrix:[...matrix],positions,version:positions.version};cache.set(mesh,result);return result;
}
function floorTriangles(mesh){
 const positions=mesh.geometry.attributes.position,index=mesh.geometry.index,p=new THREE.Vector3(),polygons=[];
 for(let i=0;i<(index?.count||positions.count);i+=3){const triangle=[];for(let n=0;n<3;n++){p.fromBufferAttribute(positions,index?index.getX(i+n):i+n).applyMatrix4(mesh.matrixWorld);triangle.push([p.x,p.z]);}if(polygonArea(triangle)>.00001)polygons.push(triangle);}
 return polygons;
}
/** Section the actual wall at plan height, retaining door openings below lintels. */
function section(mesh,height){
 const f=footprint(mesh);if(f.cutHeight===height)return f.cut;
 const positions=mesh.geometry.attributes.position,index=mesh.geometry.index,segments=[],a=new THREE.Vector3(),b=new THREE.Vector3(),c=new THREE.Vector3(),seen=new Set();
 const k=p=>p.map(v=>v.toFixed(4)).join(',');
 for(let i=0;i<(index?.count||positions.count);i+=3){
  a.fromBufferAttribute(positions,index?index.getX(i):i).applyMatrix4(mesh.matrixWorld);b.fromBufferAttribute(positions,index?index.getX(i+1):i+1).applyMatrix4(mesh.matrixWorld);c.fromBufferAttribute(positions,index?index.getX(i+2):i+2).applyMatrix4(mesh.matrixWorld);
  const hits=[];
  for(const [p,q]of [[a,b],[b,c],[c,a]]){if(Math.abs(p.y-height)<1e-6)hits.push([p.x,p.z]);if((p.y<height&&q.y>height)||(p.y>height&&q.y<height)){const t=(height-p.y)/(q.y-p.y);hits.push([p.x+t*(q.x-p.x),p.z+t*(q.z-p.z)]);}}
  const unique=[...new Map(hits.map(p=>[k(p),p])).values()];if(unique.length!==2)continue;
  const id=unique.map(k).sort().join('|');if(!seen.has(id)){seen.add(id);segments.push(unique);}
 }
 const byPoint=new Map();for(const segment of segments)for(const point of segment){const id=k(point);if(!byPoint.has(id))byPoint.set(id,[]);byPoint.get(id).push(segment);}
 const used=new Set(),polygons=[],lines=[];
 for(const initial of segments){if(used.has(initial))continue;const points=[initial[0],initial[1]];used.add(initial);let next=initial;
  while(next){const end=points.at(-1);if(k(end)===k(points[0]))break;next=(byPoint.get(k(end))||[]).find(item=>!used.has(item));if(next){used.add(next);points.push(k(next[0])===k(end)?next[1]:next[0]);}}
  if(points.length>3&&k(points[0])===k(points.at(-1)))polygons.push(points.slice(0,-1));else lines.push(points);
 }
 f.cutHeight=height;f.cut={polygons,lines};return f.cut;
}
function visible(mesh,root){for(let p=mesh;p;p=p.parent){if(!p.visible)return false;if(p===root)break;}return true;}
function furnitureOwner(mesh,root){let owner=mesh;for(let p=mesh;p&&p!==root;p=p.parent)if(p.userData.editable||p.userData.editableGroup)owner=p;return owner;}
export function pointInPlan(point,contours){let inside=false;for(const ring of contours)for(let i=0,j=ring.length-1;i<ring.length;j=i++){const a=ring[i],b=ring[j];if((a[1]>point[1])!==(b[1]>point[1])&&point[0]<(b[0]-a[0])*(point[1]-a[1])/(b[1]-a[1])+a[0])inside=!inside;}return inside;}
export function extractPlan(root){
 normalizeSceneSemantics(root);root.updateWorldMatrix(true,true);
 const meshes=[];root.traverse(mesh=>{if(mesh.isMesh&&mesh.geometry.attributes.position){const f=footprint(mesh);if(f?.points.length>=2)meshes.push({mesh,f,role:planRole(mesh)});}});
 let floorMeshes=meshes.filter(item=>item.role==='floor');
 if(!floorMeshes.length){const low=Math.min(...meshes.map(i=>i.f.minY));floorMeshes=meshes.filter(i=>i.f.minY<=low+.2&&i.f.maxY-i.f.minY<.2&&polygonArea(i.f.points)>.8);}
 const floors=floorMeshes.flatMap(i=>floorTriangles(i.mesh)),floorContours=unionFootprints(floors),floorY=floorMeshes.length?Math.max(...floorMeshes.map(i=>i.f.maxY)):0;
 const walls=[],wallLines=[],windows=[],groups=new Map(),rugs=[];
 for(const {mesh,f,role}of meshes){
  if(role==='wall'||role==='window'||role==='door'){
   if(f.minY>floorY+1.05||f.maxY<floorY+1.05)continue;const cut=section(mesh,floorY+1.05);
   if(role==='wall'){walls.push(...cut.polygons);wallLines.push(...cut.lines);}else windows.push(...cut.polygons,...cut.lines);continue;
  }
  if(role==='rug'){rugs.push(f.points);continue;}
  if(role!=='furniture'||!visible(mesh,root)||f.minY>floorY+1.15||polygonArea(f.points)<.012)continue;
  const owner=furnitureOwner(mesh,root);if(!groups.has(owner))groups.set(owner,[]);groups.get(owner).push(f.points);
 }
 const items=[...groups].map(([owner,parts])=>({name:owner.name,label:furnitureLabel(owner),contours:unionFootprints(parts,120)})).filter(i=>i.contours.length);
 const furniture=items.flatMap(i=>i.contours),all=floorContours.length?floorContours.flat():[...walls.flat(),...wallLines.flat(),...furniture.flat()];
 return {floors,floorContours,walls,wallLines,windows,items,furniture,rugs,bounds:planBounds(all),floorY};
}
