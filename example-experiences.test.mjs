import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {exampleExperiences,filterExperiences,experienceFromUrl,experienceUrl,applyExampleExperience,demoViewFromUrl} from './public/example-experiences.mjs';
import {mountExperienceGallery,experienceGalleryMarkup,distinctSpaces,spacePreviewUrl} from './public/experience-gallery.js';
import {palettes,applyPalette} from './public/palettes.mjs';

assert.equal(exampleExperiences.length,12);assert.equal(new Set(exampleExperiences.map(x=>x.id)).size,12);
for(const room of ['living','bedroom','kitchen'])assert.equal(filterExperiences({room}).length,4);
assert.equal(filterExperiences({room:'bedroom',goal:'color'}).length,2);
assert.deepEqual(filterExperiences({savedOnly:true,saved:['living-plan','missing']}).map(x=>x.id),['living-plan']);
for(const x of exampleExperiences){
 assert.ok(palettes[x.palette]);assert.ok(['walk','top','orbit'].includes(x.mode));
 assert.equal(experienceFromUrl('https://arkbot.example'+experienceUrl(x),x.demo),x);
 assert.equal(experienceFromUrl('https://arkbot.example'+experienceUrl(x),'another-room'),null);
 assert.match(experienceUrl(x,{embed:true}),/^\/embed\/demo\//);
 const calls=[];applyExampleExperience({setPalette:p=>calls.push(['palette',p]),setMode:m=>calls.push(['mode',m])},x);
 assert.deepEqual(calls.at(-1),['mode',x.mode]);
 if(x.palette!=='original'){
  let color;applyPalette({traverse:callback=>callback({isMesh:true,material:{name:'test',userData:{surfaceRole:'fabric'},color:{set:value=>color=value}}})},x.palette);
  assert.equal(color,palettes[x.palette].colors.fabric);
 }
}
assert.equal(experienceFromUrl('https://arkbot.example/demo/living?experience=https://evil.example','contemporary-living'),null);
applyExampleExperience({setPalette(){throw Error('Unexpected preset');},setMode(){throw Error('Unexpected preset');}},null);
const app=await fs.readFile('public/app.js','utf8');assert.match(app,/experience=demo\?experienceFromUrl\(location.href,demoId\):null/);assert.ok(app.includes("'@explore:'+experience.id"),'example drafts use their own browser edit namespace');
assert.match(app,/references:demoHasPhoto\(demo\)\?\[\{url:demo.reference\}\]:\[\]/,'curated and private study previews are not presented as original photographs');assert.ok(app.includes("textContent='Model source'"));
assert.ok(!experienceGalleryMarkup().includes('<iframe'),'all twelve models are not loaded eagerly');

const elements=new Map();
const element=id=>{if(!elements.has(id))elements.set(id,{innerHTML:'',setAttribute(name,value){this[name]=value;},focus(){this.focused=true;},replaceChildren(){this.innerHTML='';},showModal(){this.open=true;},close(){this.open=false;this.onclose?.();}});return elements.get(id);};
const root={getElementById:element,querySelector:()=>null};let stored;
const storage={getItem:()=>JSON.stringify(['living-plan','not-an-example']),setItem:(_,value)=>{stored=JSON.parse(value);}};
const demos=[['contemporary-living','Living','living'],['warm-bedroom','Bedroom','bedroom'],['white-island-kitchen','Kitchen','kitchen']].map(([id,title,roomType])=>({id,title,roomType,model:'/model/'+id+'.glb',thumbnail:'/preview/'+id+'.png'}));
demos.push({id:'garden-home',title:'Garden house',roomType:'home',model:'/model/house.glb',thumbnail:'/preview/house.png',sourceKind:'library',author:'Test source',sourceURL:'https://example.org/model',licenseURL:'https://creativecommons.org/publicdomain/zero/1.0/',initialView:'orbit',geometrySha256:'unique-house-geometry'});
assert.equal(distinctSpaces([...demos,{...demos[0],id:'same-model-again',model:demos[0].model+'?v=another'},{...demos[3],id:'same-geometry-different-url',model:'/other.glb'}]).length,4,'a model or geometry cannot become a second card');
assert.equal(demoViewFromUrl('https://arkbot.example/demo/house?view=top',demos[3]),'top');assert.equal(demoViewFromUrl('https://arkbot.example/demo/house?view=javascript:bad',demos[3]),'orbit');
assert.equal(spacePreviewUrl('garden-home',{embed:true,view:'top'}),'/embed/demo/garden-home?view=top');
mountExperienceGallery({root,storage,demos,escape:s=>String(s).replaceAll('<','&lt;').replaceAll('>','&gt;')});
assert.equal(element('experience-results').textContent,'4 spaces');assert.equal(element('experience-saved-count').textContent,1);
element('experience-room-bedroom').onclick();assert.equal(element('experience-results').textContent,'1 space');
element('experience-goal').onchange({target:{value:'top'}});assert.equal(element('experience-results').textContent,'1 space','view changes never duplicate cards');
element('experience-saved').onclick();assert.equal(element('experience-results').textContent,'0 spaces in your collection');
const click=attributes=>element('gallery-examples').onclick({target:{closest:selector=>selector==='[data-preview]'&&attributes.preview?{dataset:{preview:attributes.preview}}:selector==='[data-save]'&&attributes.save?{dataset:{save:attributes.save}}:selector==='[data-reset]'&&attributes.reset?{}:null}});
click({reset:true});assert.equal(element('experience-results').textContent,'4 spaces');
click({save:'warm-bedroom'});assert.deepEqual(stored,['contemporary-living','warm-bedroom']);
assert.equal(element('experience-player').innerHTML,'');click({preview:'garden-home'});
assert.equal(element('experience-dialog').open,true);assert.match(element('experience-player').innerHTML,/\/embed\/demo\/garden-home\?view=top/);
assert.equal(element('experience-editor').href,'/demo/garden-home?view=top');assert.match(element('experience-source').innerHTML,/Not an ArkBot AI reconstruction/);
element('experience-close').onclick();assert.equal(element('experience-player').innerHTML,'','closing removes the WebGL iframe');
mountExperienceGallery({root,storage:{getItem(){throw Error('Storage blocked');}},demos:demos.slice(0,1),escape:String});
assert.equal(element('experience-results').textContent,'1 space','only available models can be opened');
console.log('PASS: one card per geometry/model, distinct space categories, legacy bookmark migration, safe view selection, library provenance, saved spaces, blocked storage and opt-in view-only preview cleanup. Legacy preset URLs remain compatible. No model or Blender calls.');
