import {ASTRA_MODEL} from './pro-client.mjs';

const vec3=value=>Array.isArray(value)&&value.length===3&&value.every(Number.isFinite);
export function normalizeMcpNotes(value){
 const notes=[],labels={observed:'Observed',inferred:'Estimated',camera:'Camera',validation:'Verification'};
 const visit=(entry,label='',depth=0)=>{
  if(depth>4)return;
  if(typeof entry==='string'&&entry.trim())notes.push((label?label+': ':'')+entry.trim());
  else if(Array.isArray(entry))for(const item of entry)visit(item,label,depth+1);
  else if(entry&&typeof entry==='object')for(const [key,item]of Object.entries(entry))visit(item,labels[key]||key,depth+1);
 };
 visit(value);return [...new Set(notes)].slice(0,30).map(note=>note.slice(0,1000));
}
export function mcpDelivery({metadata,assessment,threadId,hasSynthetic=false}){
 if(!vec3(metadata?.bounds?.min)||!vec3(metadata?.bounds?.max)||metadata.bounds.min.some((n,i)=>n>=metadata.bounds.max[i])||!vec3(metadata?.camera?.position)||!vec3(metadata?.camera?.target))throw Error('MCP metadata is incomplete or invalid.');
 const notes=normalizeMcpNotes(metadata.notes);
 return {
  metadata:{...metadata,notes},
  usage:{provider:'codex-pro',model:ASTRA_MODEL,subscription:true,mode:'direct-blender-mcp',threadId,visualStatus:assessment.status},
  notes:[
   ...(assessment.status==='pass'?[]:['The visual comparison found differences that need review. This model does not establish verified dimensions or an exact photographic match.']),
   ...(hasSynthetic?['Four AI-generated views were used as supporting hypotheses. Uploaded images remain the primary evidence.']:[]),
   ...notes
  ]
 };
}
