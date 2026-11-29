import assert from 'node:assert/strict';
import {mountArkbotMascot} from './public/arkbot-mascot.js';
import {createArkBotPresence,agentStageState,agentStageLabel} from './public/arkbot-presence.mjs';

class Target extends EventTarget{
 listeners=new Map();
 addEventListener(name,fn,options){super.addEventListener(name,fn,options);if(!this.listeners.has(name))this.listeners.set(name,new Set());this.listeners.get(name).add(fn);}
 removeEventListener(name,fn,options){super.removeEventListener(name,fn,options);this.listeners.get(name)?.delete(fn);}
 count(){return [...this.listeners.values()].reduce((n,set)=>n+set.size,0);}
 emit(name,values={}){const event=new Event(name);Object.assign(event,values);this.dispatchEvent(event);}
}
class Element extends Target{
 constructor(doc){super();this.ownerDocument=doc;this.children=[];this.dataset={};this.attributes={};this.properties=new Map();this.style={setProperty:(k,v)=>this.properties.set(k,v)};const classes=new Set();this.classList={toggle:(v,on)=>on?classes.add(v):classes.delete(v),contains:v=>classes.has(v)};}
 append(child){this.children.push(child);child.parentElement=this;}
 contains(child){return this===child||this.children.some(c=>c.contains(child));}
 remove(){this.parentElement.children=this.parentElement.children.filter(c=>c!==this);this.parentElement=null;}
 setAttribute(k,v){this.attributes[k]=v;}
 getBoundingClientRect(){return {left:0,top:0,width:100,height:100};}
}
let next=0,time=0;const timers=new Map(),motion=new Target();motion.matches=false;
const clock={setTimeout:(fn,delay)=>{const id=++next;timers.set(id,{fn,at:time+delay});return id;},clearTimeout:id=>timers.delete(id)};
function advance(ms){const end=time+ms;while(true){const due=[...timers].filter(([,t])=>t.at<=end).sort((a,b)=>a[1].at-b[1].at)[0];if(!due)break;time=due[1].at;timers.delete(due[0]);due[1].fn();}time=end;}
const doc=new Target();doc.hidden=false;doc.activeElement=null;doc.defaultView={...clock,matchMedia:()=>motion,getComputedStyle:()=>({fontSize:'16px',paddingLeft:'8px',paddingRight:'8px'})};doc.createElement=()=>new Element(doc);doc.body=new Element(doc);doc.documentElement=new Element(doc);
const frame=new Element(doc),host=new Element(doc),input=new Element(doc);doc.body.append(frame);frame.append(host);frame.append(input);input.value='Um ambiente mais claro';input.selectionEnd=input.value.length;input.clientWidth=240;
const changes=[],bot=mountArkbotMascot({host,input,onStateChange:state=>changes.push(state)}),root=host.children[0];
assert.equal(root.attributes['aria-hidden'],'true');assert.equal(bot.state,'idle');
input.emit('input');assert.equal(bot.state,'typing');assert.equal(timers.size,1);assert.equal(root.properties.get('--arkbot-eye-y'),'5.50px');assert.equal(root.dataset.gaze,'caret');
bot.setState('thinking');assert.equal(timers.size,0);advance(3000);assert.equal(bot.state,'thinking','an old typing timer cannot reset thinking');
bot.setState('building');input.emit('input');advance(3000);assert.equal(bot.state,'building','typing cannot interrupt a pending build');assert.equal(timers.size,0);
assert.equal(bot.setState('working'),true);assert.equal(bot.state,'building');assert.equal(bot.setState('invalid'),false);assert.equal(bot.state,'building');
bot.setState('idle');input.emit('input');doc.hidden=true;doc.emit('visibilitychange');assert.equal(bot.state,'idle');assert.equal(timers.size,0);assert.equal(root.classList.contains('is-paused'),true);input.emit('input');assert.equal(bot.state,'idle');
doc.hidden=false;bot.setState('idle');assert.equal(root.classList.contains('is-paused'),false,'Back navigation can resume even before a visibility event');doc.emit('visibilitychange');frame.emit('pointermove',{pointerType:'mouse',clientX:99999,clientY:99999});assert.equal(root.properties.get('--arkbot-eye-x'),'9.00px');assert.equal(root.dataset.gaze,'pointer');assert.equal(root.properties.get('--arkbot-head-tilt'),'6.00deg');frame.emit('pointerleave');assert.equal(root.dataset.gaze,'auto');
frame.emit('pointermove',{pointerType:'mouse',clientX:NaN,clientY:NaN});assert.equal(root.properties.get('--arkbot-eye-x'),'0.00px');
doc.emit('pointermove',{pointerType:'mouse',clientX:-999,clientY:0});assert.equal(root.properties.get('--arkbot-eye-x'),'-9.00px','cursor outside the conversation card is still noticed');
doc.activeElement=input;input.emit('focus');const caretX=root.properties.get('--arkbot-eye-x');doc.emit('pointermove',{pointerType:'mouse',clientX:99999,clientY:99999});assert.equal(root.properties.get('--arkbot-eye-x'),caretX,'focused input keeps the companion watching the caret');doc.activeElement=null;input.emit('blur');
bot.setState('thinking');doc.emit('pointermove',{pointerType:'mouse',clientX:-999,clientY:0});doc.emit('pointerleave');assert.equal(root.properties.get('--arkbot-eye-x'),'6.00px','pointer tracking cannot interrupt work expressions');bot.setState('idle');
motion.matches=true;motion.emit('change');doc.emit('pointermove',{pointerType:'mouse',clientX:99999,clientY:99999});assert.equal(root.properties.get('--arkbot-eye-x'),'0.00px');motion.matches=false;motion.emit('change');assert.equal(root.dataset.gaze,'auto','turning reduced motion off restores the idle expression');doc.hidden=true;doc.emit('visibilitychange');doc.emit('pointermove',{pointerType:'mouse',clientX:99999,clientY:99999});assert.equal(root.properties.get('--arkbot-eye-x'),'0.00px');doc.hidden=false;doc.emit('visibilitychange');motion.matches=true;motion.emit('change');
const replacement=mountArkbotMascot({host,input});assert.equal(host.children.length,1);assert.equal(bot.setState('success'),false);assert.equal(doc.count(),3);assert.equal(motion.count(),1);
input.emit('input');assert.equal(timers.size,1);replacement.destroy();replacement.destroy();assert.equal(host.children.length,0);assert.equal(timers.size,0);assert.equal(doc.count(),0);assert.equal(input.count(),0);assert.equal(frame.count(),0);assert.equal(motion.count(),0);advance(3000);
assert.throws(()=>mountArkbotMascot({}),TypeError);assert.throws(()=>mountArkbotMascot({host,input:{ownerDocument:{}}}),TypeError);
console.log('PASS: ArkBot typing/build transitions, stale timer prevention, gaze bounds, reduced motion, hidden-tab pause, remount cleanup and idempotent destroy.');
assert.equal(agentStageState('GPT-6 Astra está analisando sua cena'),'thinking');assert.equal(agentStageState('Conferindo a operação 009 no Blender'),'building');assert.equal(agentStageState('Carregando a edição'),'building');assert.equal(agentStageLabel('GPT-6 Astra está analisando sua cena'),'ArkBot is analyzing your scene');assert.equal(agentStageLabel('Modelo: GPT-6 Astra'),'Modelo: GPT-6 Astra');
const avatars=[],caption={textContent:''};let disposed=0;
const presence=createArkBotPresence({host:{},toggleHost:{},input:{},caption,schedule:clock.setTimeout,cancel:clock.clearTimeout,mount:({onStateChange})=>{const avatar={state:'idle',setState(state){if(this.state!==state){this.state=state;onStateChange?.(state);}},destroy(){disposed++;}};avatars.push(avatar);return avatar;}});
presence.stage('Editando a geometria no Blender');assert.ok(avatars.every(a=>a.state==='building'));assert.equal(caption.textContent,'Building with you…');presence.state('success');assert.equal(timers.size,1);avatars[1].setState('typing');assert.equal(timers.size,0);advance(3000);assert.equal(avatars[1].state,'typing');assert.equal(avatars[0].state,'typing');
presence.state('success');presence.stage('Analisando seu pedido');advance(3000);assert.ok(avatars.every(a=>a.state==='thinking'));presence.state('success');advance(2500);assert.ok(avatars.every(a=>a.state==='idle'));presence.state('error');assert.equal(caption.textContent,'I need your attention');presence.destroy();presence.destroy();presence.state('success');assert.equal(disposed,2);assert.equal(timers.size,0);
console.log('PASS: real progress-to-animation mapping, paired avatars, result timer cancellation, typing during a new conversation and presence cleanup.');
