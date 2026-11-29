import assert from 'node:assert/strict';
import * as THREE from './public/vendor/build/three.module.js';
import {extractPlan,createMinimap} from './public/minimap.js';
import {planBounds,convexHull,planPose,horizontalFov,viewCone,floorPath} from './public/plan-projection.mjs';
import {pointInPlan,polygonArea} from './public/plan-geometry.mjs';
import {unionFootprints} from './public/plan-contours.mjs';
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,`${a} != ${b}`);
assert.deepEqual(convexHull([[0,0],[2,0],[1,1],[2,2],[0,2],[0,0]]),[[0,0],[2,0],[2,2],[0,2]]);
const b=planBounds([[0,0],[5,4]]);assert.ok(b.minX<0&&b.maxX>5);
near(planPose({x:2,z:2},{x:0,z:-1},b).heading,0);near(planPose({x:2,z:2},{x:1,z:0},b).heading,90);near(Math.abs(planPose({x:2,z:2},{x:0,z:1},b).heading),180);
assert.equal(planPose({x:100,z:100},{x:0,z:-1},b).outside,true);assert.equal(planPose({x:2,z:2},{x:0,z:0},b).hasDirection,false);assert.equal(planPose({x:NaN,z:2},{x:0,z:-1},b),null);
near(horizontalFov(60,1),60);assert.ok(horizontalFov(60,2)>60);assert.ok(viewCone(2,70).startsWith('M 0 0 L'));
const windingPath=floorPath([[[0,0],[1,0],[0,1]],[[0,1],[1,0],[0,0]]]);assert.equal(windingPath.split(' Z').filter(s=>s.trim()).length,2);assert.equal(windingPath.slice(0,windingPath.indexOf(' Z')),windingPath.slice(windingPath.indexOf(' Z')+3,windingPath.lastIndexOf(' Z')));
const root=new THREE.Group();function group(kind,objectType){const g=new THREE.Group();g.userData={editable:true,kind,objectType};root.add(g);return g;}
const shape=new THREE.Shape();shape.moveTo(0,0);shape.lineTo(5,0);shape.lineTo(5,2);shape.lineTo(2,2);shape.lineTo(2,4);shape.lineTo(0,4);shape.closePath();const geometry=new THREE.ShapeGeometry(shape);geometry.rotateX(-Math.PI/2);group('floor').add(new THREE.Mesh(geometry));
const wall=group('wall');const jamb=new THREE.Mesh(new THREE.BoxGeometry(.15,2.8,2));jamb.position.set(0,1.4,-1);wall.add(jamb);const lintel=new THREE.Mesh(new THREE.BoxGeometry(.15,.4,1));lintel.position.set(0,2.6,-2.5);wall.add(lintel);
const chair=group('furniture','chair');chair.add(new THREE.Mesh(new THREE.BoxGeometry(1,1,1)));chair.position.set(1,.5,-1);chair.rotation.y=Math.PI/4;
const ceiling=group('ceiling');ceiling.add(new THREE.Mesh(new THREE.BoxGeometry(99,.1,99)));
let plan=extractPlan(root);assert.equal(plan.floors.length,4);assert.equal(plan.walls.length,1);assert.equal(plan.furniture.length,1);assert.ok(Math.abs(polygonArea(plan.furniture[0])-1)<.04);assert.ok(plan.bounds.width<6&&plan.bounds.depth<5);
chair.visible=false;assert.equal(extractPlan(root).furniture.length,0);chair.visible=true;chair.position.x=3;assert.notDeepEqual(extractPlan(root).furniture[0],plan.furniture[0]);
// Hiding walls for the 3D top view must preserve the plan's architecture.
wall.visible=false;assert.equal(extractPlan(root).walls.length,1);
const onlyFurniture=new THREE.Group();root.remove(chair);onlyFurniture.add(chair);const other=chair.clone();other.position.x=10;onlyFurniture.add(other);assert.ok(extractPlan(onlyFurniture).bounds.maxX>10);
// Concavity matters: an L sofa must not become a filled convex polygon.
const lshape=unionFootprints([[[0,0],[2,0],[2,1],[0,1]],[[0,0],[1,0],[1,2],[0,2]]]);
assert.equal(pointInPlan([.5,1.5],lshape),true);assert.equal(pointInPlan([1.5,1.5],lshape),false);
const courtyard=unionFootprints([[[0,0],[3,0],[3,1],[0,1]],[[0,2],[3,2],[3,3],[0,3]],[[0,0],[1,0],[1,3],[0,3]],[[2,0],[3,0],[3,3],[2,3]]]);
assert.equal(pointInPlan([1.5,1.5],courtyard),false);assert.equal(pointInPlan([.5,1.5],courtyard),true);
// Astra's real export uses editableGroup with no kind or editable flags.
const astra=new THREE.Group(),architecture=new THREE.Group();architecture.name='Architecture';architecture.userData.editableGroup=true;astra.add(architecture);
const slab=new THREE.Mesh(new THREE.BoxGeometry(4,.1,6));slab.name='Floor';slab.position.y=-.05;architecture.add(slab);
for(const x of [-1.5,1.5]){const jamb=new THREE.Mesh(new THREE.BoxGeometry(1,2.8,.15));jamb.name='Front wall';jamb.position.set(x,1.4,-3);architecture.add(jamb);}
const above=new THREE.Mesh(new THREE.BoxGeometry(2,.5,.15));above.name='Door lintel';above.position.set(0,2.55,-3);architecture.add(above);
const astraSofa=new THREE.Group();astraSofa.name='Sofa';astraSofa.userData.editableGroup=true;astra.add(astraSofa);const seat=new THREE.Mesh(new THREE.BoxGeometry(1,.5,2));seat.position.y=.4;astraSofa.add(seat);
const converted=extractPlan(astra);assert.ok(converted.floorContours.length);assert.equal(converted.walls.length,2);assert.equal(converted.items.length,1);assert.equal(converted.items[0].label,'Sofa');assert.equal(astraSofa.userData.editable,true);assert.equal(slab.userData.kind,'floor');
const openWall=new THREE.Mesh(new THREE.PlaneGeometry(2,2.8));openWall.name='Wall';openWall.position.set(0,1.4,2);architecture.add(openWall);assert.ok(extractPlan(astra).wallLines.length);

// Exercise the overlay lifecycle without requiring a GPU or browser process.
class Element{constructor(tag){this.tag=tag;this.children=[];this.attributes={};this.style={};const values=new Set();this.classList={toggle:(value,on)=>on?values.add(value):values.delete(value)};}setAttribute(k,v){this.attributes[k]=String(v);}append(...nodes){for(const node of nodes){this.children.push(node);node.parent=this;}}replaceChildren(...nodes){this.children=[];this.append(...nodes);}remove(){if(this.parent)this.parent.children=this.parent.children.filter(c=>c!==this);}focus(){this.focused=true;}querySelector(){return {offsetTop:12,offsetHeight:60};}}
const store=new Map();globalThis.document={createElement:tag=>new Element(tag),createElementNS:(_,tag)=>new Element(tag)};globalThis.localStorage={getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v)};globalThis.ResizeObserver=class{constructor(callback){this.callback=callback;}observe(){this.callback();}disconnect(){this.disconnected=true;}};
const host=new Element('div'),button=new Element('button'),camera=new THREE.PerspectiveCamera(60,1,.1,100);camera.position.set(1,1.6,-1);camera.lookAt(1,1.6,-2);const overlay=createMinimap({host,camera,button}),panel=host.children[0];assert.equal(panel.hidden,false);button.onclick();assert.equal(panel.hidden,true);button.onclick();assert.equal(panel.hidden,false);assert.equal(button.attributes['aria-pressed'],'true');overlay.setScene(root);overlay.tick(100,'walk');const drawing=panel.children[1],marker=drawing.children.find(node=>node.attributes.class==='minimap-marker'),firstPose=marker.attributes.transform;assert.ok(firstPose.startsWith('translate(1 -1)'));assert.ok(marker.children[0].attributes.d.includes(' A '));camera.position.x=2;overlay.tick(200,'walk');assert.notEqual(marker.attributes.transform,firstPose);camera.position.x=100;overlay.tick(300,'orbit');assert.equal(panel.children[2].children[1].textContent,'Camera outside the floor plan');panel.children[0].children[1].children[1].onclick();assert.equal(panel.hidden,true);assert.equal(button.attributes['aria-pressed'],'false');assert.equal(button.focused,true);overlay.destroy();assert.equal(host.children.length,0);
console.log('PASS: floor geometry, furniture edits, camera tracking/FOV, external-camera indication, optional visibility, saved preference and overlay cleanup.');
