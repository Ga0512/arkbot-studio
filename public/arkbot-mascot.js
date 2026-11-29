/** Minimal decorative ArkBot: event-driven gaze, CSS animation, no network or render loop. */
const mounted = new WeakMap();
const states = new Set(['idle','looking','typing','thinking','building','success','error']);
const busy = new Set(['thinking','building']);
export function mountArkbotMascot({host,input,onStateChange=()=>{}}={}) {
  if(!host?.ownerDocument)throw new TypeError('ArkBot needs a host element.');
  const doc=host.ownerDocument,win=doc.defaultView;
  if(input&&input.ownerDocument!==doc)throw new TypeError('ArkBot and its input must share a document.');
  if(typeof onStateChange!=='function')throw new TypeError('ArkBot state listener must be a function.');
  mounted.get(host)?.destroy();
  const root=doc.createElement('span');root.className='arkbot-mascot';root.dataset.state='idle';root.dataset.gaze='auto';root.setAttribute('aria-hidden','true');
  root.innerHTML='<svg class="arkbot-mascot__svg" viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg" focusable="false" aria-hidden="true">'+
    '<ellipse class="arkbot-mascot__shadow" cx="50" cy="88" rx="28" ry="3" fill="#243e38" opacity=".10"/>'+
    '<g class="arkbot-mascot__body"><g class="arkbot-mascot__head"><path class="arkbot-mascot__shell" d="M50 14C28 14 15 29 15 52V66C15 80 27 86 50 86C73 86 85 80 85 66V52C85 29 72 14 50 14Z" fill="#99cfbe"/>'+
    '<g class="arkbot-mascot__gaze"><g class="arkbot-mascot__blink"><g class="arkbot-mascot__eyes"><rect x="34.5" y="44" width="7" height="15" rx="3.5" fill="#203d35"/><rect x="58.5" y="44" width="7" height="15" rx="3.5" fill="#203d35"/></g>'+
    '<path class="arkbot-mascot__happy" d="M33 53Q38 44 43 53M57 53Q62 44 67 53" stroke="#203d35" stroke-width="4" stroke-linecap="round"/></g></g></g></g>'+
    '<g class="arkbot-mascot__blocks" fill="#507f70"><rect x="75" y="82" width="7" height="5" rx="1"/><rect x="83" y="82" width="7" height="5" rx="1"/><rect x="79" y="76" width="7" height="5" rx="1"/></g></svg>';
  host.append(root);
  let state='idle',destroyed=false,typingTimer;
  const removers=[],motion=win?.matchMedia?.('(prefers-reduced-motion: reduce)');
  const schedule=win?.setTimeout?.bind(win)||setTimeout,cancel=win?.clearTimeout?.bind(win)||clearTimeout;
  const listen=(element,event,handler,options)=>{if(!element?.addEventListener)return;element.addEventListener(event,handler,options);removers.push(()=>element.removeEventListener(event,handler,options));};
  const gaze=(x=0,y=0,source='state')=>{
    if(destroyed)return;
    x=Number.isFinite(x)?Math.max(-9,Math.min(9,x)):0;y=Number.isFinite(y)?Math.max(-6,Math.min(6,y)):0;
    root.dataset.gaze=source;
    root.style.setProperty('--arkbot-eye-x',x.toFixed(2)+'px');root.style.setProperty('--arkbot-eye-y',y.toFixed(2)+'px');
    root.style.setProperty('--arkbot-head-tilt',(x/9*6).toFixed(2)+'deg');
    root.style.setProperty('--arkbot-head-lean',(x/9*2.2).toFixed(2)+'px');
  };
  const setState=next=>{
    if(next==='working')next='building';
    if(destroyed||!states.has(next))return false;
    cancel(typingTimer);const changed=state!==next;state=next;root.dataset.state=next;root.classList.toggle('is-paused',doc.hidden);
    if(next==='thinking')gaze(6,-4.5);else if(next==='building')gaze(0,4);else if(next==='typing'||next==='idle'&&input&&doc.activeElement===input&&!doc.hidden)watchCaret();else gaze(0,0,['idle','looking'].includes(next)?'auto':'state');
    if(changed)onStateChange(next);return true;
  };
  const watchCaret=()=>{
    if(!input||destroyed||motion?.matches||busy.has(state)||doc.hidden)return;
    const value=String(input.value??''),caret=Math.max(0,Math.min(value.length,input.selectionEnd??value.length));
    const before=value.slice(0,caret),line=before.slice(before.lastIndexOf('\n')+1),style=win?.getComputedStyle?.(input),font=Number.parseFloat(style?.fontSize)||16;
    const width=(input.clientWidth||240)-(Number.parseFloat(style?.paddingLeft)||0)-(Number.parseFloat(style?.paddingRight)||0),columns=Math.max(8,Math.floor(width/(font*.55)));
    gaze(((line.length%columns)/columns-.5)*18,5.5,'caret');
  };
  const onInput=()=>{
    if(destroyed||doc.hidden||busy.has(state))return;
    setState('typing');watchCaret();
    typingTimer=schedule(()=>{if(!destroyed&&state==='typing')setState('idle');},1400);
  };
  let scope=host;
  for(let parent=host.parentElement;input&&parent&&parent!==doc.body&&parent!==doc.documentElement;parent=parent.parentElement){if(parent.contains(input)){scope=parent;break;}}
  let lastPointerEvent;
  const followPointer=event=>{
    // The local scope supports embedded hosts; document tracking lets the landing
    // companion notice movement outside its small conversation card as well.
    if(event===lastPointerEvent)return;lastPointerEvent=event;
    if(destroyed||event.pointerType==='touch'||motion?.matches||doc.hidden||busy.has(state)||(input&&doc.activeElement===input))return;
    const box=root.getBoundingClientRect();gaze((event.clientX-box.left-box.width/2)/Math.max(80,box.width)*12,(event.clientY-box.top-box.height/2)/Math.max(100,box.height*1.2)*8,'pointer');
  };
  const releasePointer=()=>{if(busy.has(state))return;if(input&&doc.activeElement===input)watchCaret();else gaze(0,0,['idle','looking'].includes(state)?'auto':'state');};
  listen(scope,'pointermove',followPointer,{passive:true});listen(doc,'pointermove',followPointer,{passive:true});
  listen(scope,'pointerleave',releasePointer);listen(doc,'pointerleave',releasePointer);
  listen(input,'input',onInput);for(const event of ['focus','click','keyup','select'])listen(input,event,watchCaret);
  listen(input,'blur',()=>{if(!busy.has(state))gaze(0,0,['idle','looking'].includes(state)?'auto':'state');});
  const visibility=()=>{root.classList.toggle('is-paused',doc.hidden);if(doc.hidden){cancel(typingTimer);if(state==='typing')setState('idle');}else if(['idle','looking'].includes(state)){if(input&&doc.activeElement===input)watchCaret();else gaze(0,0,'auto');}};
  listen(doc,'visibilitychange',visibility);listen(motion,'change',()=>{if(motion.matches)gaze();else if(state==='thinking')gaze(6,-4.5);else if(state==='building')gaze(0,4);else if(state==='typing'||input&&doc.activeElement===input)watchCaret();else gaze(0,0,['idle','looking'].includes(state)?'auto':'state');});visibility();
  const instance={
    get state(){return state;},setState,
    destroy(){if(destroyed)return;destroyed=true;lastPointerEvent=null;cancel(typingTimer);removers.forEach(remove=>remove());root.remove();if(mounted.get(host)===instance)mounted.delete(host);}
  };
  mounted.set(host,instance);return instance;
}
