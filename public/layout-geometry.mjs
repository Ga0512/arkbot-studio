export const cloneScene=scene=>JSON.parse(JSON.stringify(scene));
export const wallLength=wall=>Math.hypot(wall.end[0]-wall.start[0],wall.end[1]-wall.start[1]);
export function roomArea(room){return Math.abs(room.polygon.reduce((sum,p,i)=>{const q=room.polygon[(i+1)%room.polygon.length];return sum+p[0]*q[1]-q[0]*p[1];},0))/2;}
export function layoutBounds(scene){const points=scene.rooms.flatMap(r=>r.polygon).concat(scene.walls.flatMap(w=>[w.start,w.end]));if(!points.length)return {x:-1,z:-1,width:2,depth:2};const xs=points.map(p=>p[0]),zs=points.map(p=>p[1]);let x=Math.min(...xs),z=Math.min(...zs),width=Math.max(...xs)-x,depth=Math.max(...zs)-z;const pad=Math.max(.4,Math.max(width,depth)*.08);return {x:x-pad,z:z-pad,width:Math.max(1,width+pad*2),depth:Math.max(1,depth+pad*2)};}
export function resizeWall(scene,id,length){
  if(!Number.isFinite(length)||length<.1||length>50)throw Error('Use a length between 0.1 and 50 m.');
  const wall=scene.walls.find(w=>w.id===id);if(!wall)throw Error('Wall not found.');const old=[...wall.end],before=wallLength(wall);if(before<.05)throw Error('Wall too short.');
  const next=[wall.start[0]+(old[0]-wall.start[0])*length/before,wall.start[1]+(old[1]-wall.start[1])*length/before];
  for(const other of scene.walls)for(const key of ['start','end'])if(Math.hypot(other[key][0]-old[0],other[key][1]-old[1])<.03)other[key]=[...next];
  for(const room of scene.rooms)room.polygon=room.polygon.map(p=>Math.hypot(p[0]-old[0],p[1]-old[1])<.08?[...next]:p);
  wall.end=next;for(const op of wall.openings){op.width=Math.min(op.width,Math.max(.1,length-.02));op.offset=Math.min(op.offset,Math.max(0,length-op.width));}
  return scene;
}
export function calibrateScene(scene,id,knownLength){
  const wall=scene.walls.find(w=>w.id===id);if(!wall)throw Error('Choose the wall you measured.');
  if(!Number.isFinite(knownLength)||knownLength<.1||knownLength>50)throw Error('Enter a measurement between 0.1 and 50 m.');
  const ratio=knownLength/wallLength(wall);if(!Number.isFinite(ratio)||ratio<.1||ratio>10)throw Error('The scale change is too large. Check the wall and measurement.');
  const check=(n,min,max)=>Number.isFinite(n)&&n>=min&&n<=max;
  const scaled=cloneScene(scene);for(const room of scaled.rooms)room.polygon=room.polygon.map(p=>p.map(v=>v*ratio));
  for(const w of scaled.walls){w.start=w.start.map(v=>v*ratio);w.end=w.end.map(v=>v*ratio);w.thickness=Math.max(.02,Math.min(1,w.thickness*ratio));for(const o of w.openings){o.offset*=ratio;o.width*=ratio;}}
  for(const o of scaled.objects){o.position[0]*=ratio;o.position[2]*=ratio;o.size[0]*=ratio;o.size[2]*=ratio;if(!o.size.every(v=>check(v,.002,30)))throw Error('This scale puts furniture outside the allowed bounds. Check the measurement.');}
  for(const key of ['position','target']){scaled.camera[key][0]*=ratio;scaled.camera[key][2]*=ratio;}
  if(scaled.rooms.some(r=>r.polygon.some(p=>p.some(v=>Math.abs(v)>100))))throw Error('Floor plan exceeds the 100 m limit.');
  scaled.notes=[...(scaled.notes||[]).filter(n=>!n.startsWith('Horizontal scale adjusted')),`Horizontal scale adjusted to the supplied measurement of ${knownLength.toFixed(2)} m. Heights still need verification.`].slice(-20);
  return scaled;
}
export function setCeilingHeight(scene,height){if(!Number.isFinite(height)||height<1.8||height>8)throw Error('Use a height between 1.8 and 8 m.');for(const r of scene.rooms)r.height=height;for(const w of scene.walls){w.height=height;for(const o of w.openings){o.bottom=Math.min(o.bottom,height-.1);o.height=Math.min(o.height,height-o.bottom);}}scene.camera.position[1]=Math.min(scene.camera.position[1],height-.15);scene.camera.target[1]=Math.min(scene.camera.target[1],height-.15);return scene;}
