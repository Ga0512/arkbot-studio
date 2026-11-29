import {mountArkbotMascot} from './arkbot-mascot.js';
import {englishSystemText} from './english.mjs';
export function agentStageState(stage=''){
  const text=String(stage).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  return /blender|geometr|render|build|construct|applying|loading|editing|opening|preview|preserved objects|constru|aplicando|carregando|editando|abrindo|previa|objetos preservados/.test(text)?'building':'thinking';
}
export const agentStageLabel=stage=>englishSystemText(stage).replace(/^(?:GPT-6 Astra|Astra)(?=\s+(?:is\b|est[aá]))/,'ArkBot');
/** One owner for the two avatars and their outcome timer. Never drives job progress. */
export function createArkBotPresence({host,toggleHost,input,caption,mount=mountArkbotMascot,schedule=setTimeout,cancel=clearTimeout}){
  const labels={idle:'Your partner in creating spaces',looking:'Keeping an eye on your idea',typing:'Following along as you type',thinking:'Thinking about your request…',building:'Building with you…',success:'Ready. See the result.',error:'I need your attention'};
  let destroyed=false,outcomeTimer,other;
  const changed=state=>{cancel(outcomeTimer);if(caption)caption.textContent=labels[state]||labels.idle;other?.setState(state);};
  if(toggleHost)other=mount({host:toggleHost});
  const avatar=mount({host,input,onStateChange:changed});changed('idle');
  function state(value){if(destroyed)return;cancel(outcomeTimer);avatar.setState(value);other?.setState(value);if(caption)caption.textContent=labels[value]||labels.idle;if(value==='success')outcomeTimer=schedule(()=>{if(!destroyed&&avatar.state==='success')state('idle');},2400);}
  return {state,stage(text){state(agentStageState(text));},destroy(){if(destroyed)return;destroyed=true;cancel(outcomeTimer);avatar.destroy();other?.destroy();}};
}
