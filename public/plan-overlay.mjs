import * as THREE from './vendor/build/three.module.js';
import {planBounds,planPose,horizontalFov,viewCone} from './plan-projection.mjs';
import {contourPath} from './plan-contours.mjs';
import {extractPlan,pointInPlan} from './plan-geometry.mjs';
const NS='http://www.w3.org/2000/svg',storageKey='roomstage-minimap-visible-v2';
function svg(tag,attributes={}){const el=document.createElementNS(NS,tag);for(const [key,value]of Object.entries(attributes))el.setAttribute(key,String(value));return el;}
export function createMinimap({host,camera,button}){
 const panel=document.createElement('section');panel.className='minimap';panel.id='tour-minimap';panel.setAttribute('aria-label','Floor plan of the space');
 const head=document.createElement('div');head.className='minimap-heading';const title=document.createElement('strong');title.textContent='Floor plan';
 const actions=document.createElement('div');actions.className='minimap-actions';const expand=document.createElement('button');expand.type='button';expand.className='minimap-expand';expand.textContent='Expand';expand.setAttribute('aria-label','Expand floor plan');expand.setAttribute('aria-pressed','false');
 const close=document.createElement('button');close.type='button';close.className='minimap-close';close.setAttribute('aria-label','Hide floor plan');close.textContent='×';actions.append(expand,close);head.append(title,actions);
 const drawing=svg('svg',{'aria-label':'Estimated floor plan with walls, furniture and camera position',role:'img',preserveAspectRatio:'xMidYMid meet'});
 const floorLayer=svg('g',{class:'minimap-floor'}),furnitureLayer=svg('g',{class:'minimap-furniture'}),wallLayer=svg('g',{class:'minimap-walls'}),windowLayer=svg('g',{class:'minimap-windows'}),labels=svg('g',{class:'minimap-labels'}),marker=svg('g',{class:'minimap-marker'}),cone=svg('path',{class:'minimap-cone'}),dot=svg('circle',{class:'minimap-dot'}),arrow=svg('path',{class:'minimap-arrow'});
 marker.append(cone,dot,arrow);drawing.append(floorLayer,furnitureLayer,wallLayer,windowLayer,labels,marker);
 const footer=document.createElement('div');footer.className='minimap-footer';const scale=document.createElement('span');scale.className='minimap-scale';const scaleLine=document.createElement('i'),scaleLabel=document.createElement('span');scale.append(scaleLine,scaleLabel);
 const caption=document.createElement('div');caption.className='minimap-caption';caption.textContent='Estimated floor plan';footer.append(scale,caption);panel.append(head,drawing,footer);host.append(panel);
 let visible=true,root=null,dirty=true,bounds,plan,expanded=false,lastTick=-Infinity,lastRebuild=-Infinity;try{visible=localStorage.getItem(storageKey)!=='false';}catch{}
 function setVisible(value){visible=value;panel.hidden=!visible;host.classList.toggle('minimap-open',visible);button?.setAttribute('aria-pressed',String(visible));button?.setAttribute('aria-expanded',String(visible));button?.classList.toggle('active',visible);try{localStorage.setItem(storageKey,String(visible));}catch{}if(visible)dirty=true;}
 button?.setAttribute('aria-controls',panel.id);if(button)button.onclick=()=>setVisible(!visible);close.onclick=()=>{setVisible(false);button?.focus();};
 expand.onclick=()=>{expanded=!expanded;panel.classList.toggle('minimap-expanded',expanded);host.classList.toggle('minimap-expanded',expanded);expand.textContent=expanded?'Collapse':'Expand';expand.setAttribute('aria-label',expanded?'Collapse floor plan':'Expand floor plan');expand.setAttribute('aria-pressed',String(expanded));dirty=true;};setVisible(visible);
 const observer=typeof ResizeObserver==='function'?new ResizeObserver(()=>{dirty=true;}):null;observer?.observe(drawing);
 function rebuild(){
  if(!root)return;plan=extractPlan(root);bounds=plan.bounds;drawing.setAttribute('viewBox',`${bounds.minX} ${bounds.minZ} ${bounds.width} ${bounds.depth}`);
  floorLayer.replaceChildren(svg('path',{d:contourPath(plan.floorContours),'fill-rule':'evenodd'}));
  furnitureLayer.replaceChildren(...plan.items.map(item=>{const path=svg('path',{d:contourPath(item.contours),'fill-rule':'evenodd'}),title=svg('title');title.textContent=item.label||item.name;path.append(title);return path;}));
  wallLayer.replaceChildren(...plan.walls.map(p=>svg('path',{d:contourPath([p])})),...plan.wallLines.map(p=>svg('path',{d:'M '+p.map(v=>v.join(' ')).join(' L '),class:'minimap-wall-line'})));
  windowLayer.replaceChildren(...plan.windows.map(p=>svg('path',{d:'M '+p.map(v=>v.join(' ')).join(' L ')})));
  const units=Math.max(bounds.width/(drawing.clientWidth||260),bounds.depth/(drawing.clientHeight||200));
  labels.replaceChildren(...plan.items.filter(i=>i.label).flatMap(item=>{const points=item.contours.flat(),b=planBounds(points),width=Math.max(...points.map(p=>p[0]))-Math.min(...points.map(p=>p[0]));if(width/units<item.label.length*6+6)return [];const text=svg('text',{x:(b.minX+b.maxX)/2,y:(b.minZ+b.maxZ)/2,'font-size':units*12});text.textContent=item.label;return [text];}));
  const length=[.1,.2,.5,1,2,5,10,20,50].filter(n=>n<=units*75).at(-1)||.1;scaleLine.style.width=Math.round(length/units)+'px';scaleLabel.textContent=length.toLocaleString('en-US')+' m*';dirty=false;
 }
 const direction=new THREE.Vector3();
 return {setScene(scene){root=scene;bounds=null;dirty=true;},invalidate(){dirty=true;},setVisible,tick(time,mode){
  if(!visible||!root||time-lastTick<60)return;lastTick=time;if(dirty&&(!bounds||time-lastRebuild>=350)){rebuild();lastRebuild=time;}
  camera.getWorldDirection(direction);const pose=planPose(camera.position,direction,bounds);if(!pose)return;
  const units=Math.max(bounds.width/(drawing.clientWidth||260),bounds.depth/(drawing.clientHeight||200)),outside=pose.outside||(plan.floorContours.length&&!pointInPlan([camera.position.x,camera.position.z],plan.floorContours));
  marker.setAttribute('transform',`translate(${pose.x} ${pose.z}) rotate(${pose.heading})`);marker.setAttribute('data-outside',String(Boolean(outside)));
  cone.setAttribute('d',viewCone(units*40,horizontalFov(camera.fov,camera.aspect)));cone.style.display=pose.hasDirection?'':'none';dot.setAttribute('r',units*5);
  arrow.setAttribute('d',`M ${-units*3} ${units*2} L 0 ${-units*4} L ${units*3} ${units*2}`);arrow.style.display=pose.hasDirection?'':'none';
  caption.textContent=outside?'Camera outside the floor plan':mode==='top'?'Top view · estimated dimensions':mode==='orbit'?'Free view · estimated dimensions':'You are here · estimated dimensions';
 },destroy(){observer?.disconnect();host.classList.toggle('minimap-open',false);host.classList.toggle('minimap-expanded',false);panel.remove();if(button)button.onclick=null;}};
}
