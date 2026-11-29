/** Display aliases for system-authored legacy text. Stored IDs and user content stay intact. */
const exact={
 'Aguardando imagens':'Waiting for images','Na fila de reconstrução':'Queued for reconstruction','Ambiente pronto':'Space ready',
 'Confira e aprove a planta':'Review and approve the floor plan','Construindo a planta aprovada':'Building the approved floor plan',
 'Analisando suas imagens':'Analyzing your images','Planta aprovada; aguardando construção':'Floor plan approved; awaiting build',
 'Preparando a visita editável e a comparação com as fotos':'Preparing the editable tour and photo comparison',
 'Preparando sua visita e os arquivos editáveis':'Preparing your tour and editable files',
 'Sofá':'Sofa','Sofá de linho':'Linen sofa','Sofá modular':'Modular sofa','Almofadas':'Pillows','Almofada':'Pillow',
 'Mesa':'Table','Mesa de centro':'Coffee table','Mesa lateral':'Side table','Cadeira':'Chair','Cama':'Bed','Escada':'Stairs',
 'Armário':'Cabinet','Rack':'Media console','Painel de TV':'TV panel','Tapete':'Rug','Cortina':'Curtain','Cortinas':'Curtains',
 'Piso':'Floor','Parede':'Wall','Paredes':'Walls','Teto':'Ceiling','Porta':'Door','Janela':'Window','Luminária':'Lamp',
 'Madeira':'Wood','Tecido':'Fabric','Linho':'Linen','Pedra':'Stone','Vidro':'Glass','Metal':'Metal','Superfície':'Surface',
 'Piso de carvalho claro':'Light oak floor','Paredes de marfim':'Ivory walls','Forro com abertura da escada':'Ceiling with stair opening',
 'Janela ampla para jardim':'Large garden window','Vegetação vista pela janela':'Vegetation outside the window','Sofá de linho com chaise':'Linen chaise sofa',
 'Mesa de jantar em carvalho':'Oak dining table','Cadeira estofada de jantar':'Upholstered dining chair','Pendente de latão com globos opalinos':'Brass pendant with opal globes',
 'Armários e bancada da cozinha':'Kitchen cabinets and countertop','Península de carvalho':'Oak peninsula','Coifa cilíndrica de aço':'Cylindrical steel range hood',
 'Relógio de parede dourado':'Gold wall clock','Escada de carvalho e vidro':'Oak and glass staircase','Aparador baixo junto à parede':'Low wall-side console',
 'Tapete de discos trançados':'Woven disc rug','Mesa de centro espelhada bronze':'Bronze mirrored coffee table','Vaso decorativo da mesa de jantar':'Decorative dining-table vase','Iluminação embutida':'Recessed lighting',
 'Correção focada: proporções, espessura, inclinação e formas das almofadas e capa do sofá; término do ripado revisto.':'Focused repair: pillow and sofa-cover proportions, thickness, tilt and shapes; wood-slat termination revised.',
 'Guia MoGe carregada e consultada em seis pontos observados; escala e regiões ocultas continuam estimadas.':'The MoGe guide was loaded and sampled at six observed points; scale and hidden areas remain estimated.',
 'Aparência geral ainda exige refinamento, sobretudo cortina, tapete e pequenos objetos. Esta correção não representa aprovação fotográfica do ambiente completo.':'The overall appearance still needs refinement, especially the curtain, rug and small objects. This repair does not establish photographic fidelity for the whole room.'
};
const prefixes=[
 ['Conferindo a operação ','Reviewing operation '],['Aplicando a operação ','Applying operation '],
 ['Astra está conferindo o resultado da operação ','ArkBot is checking the result of operation '],
 ['Astra está comparando a prévia da cena','ArkBot is comparing the scene preview'],
 ['Astra está corrigindo uma operação do Blender','ArkBot is correcting a Blender operation'],
 ['GPT-6 Astra está analisando sua cena','ArkBot is analyzing your scene'],
 ['MoGe-2 na nuvem: foto ','Cloud MoGe-2: photo ']
];
export function englishSystemText(value){const text=String(value??'');if(exact[text])return exact[text];for(const[from,to]of prefixes)if(text.startsWith(from))return (to+text.slice(from.length)).replace(' no Blender',' in Blender').replace(/ de (\d+)/g,' of $1');return text;}
export function englishObjectLabel(value){const text=String(value??'');if(exact[text])return exact[text];if(text.includes(' / ')&&/\b(?:Piso|Paredes|Teto|Painel|Cama|Travesseiro|Almofada|Manta|Mesa|Arandela|Quadro|Porta|Armários|Frontão|Fogão|Micro-ondas|Geladeira|Bancada|Cuba|Janelas|Ilha|Banqueta|Pendente|Vaso)\b/.test(text))return text.split(' / ').at(-1);return text.replace(/Sofá|Almofadas?|Armário|Cadeira|Luminária|Cortinas?|Tapete|Tecido|Madeira|Paredes|Parede|Piso|Teto|Vidro|Mesa de centro|Mesa lateral|Escada/g,word=>exact[word]||word);}
export const demoTitles={
 'contemporary-living':'Contemporary open-plan living room',
 'warm-bedroom':'Bedroom with linen and burgundy wood',
 'white-island-kitchen':'White kitchen with an island'
};
export function englishSavedError(value,code){
 const text=String(value||'');if(!text||!/[ãáàâéêíóôõúç]|\b(?:não|Nao|conector|geração|falhou)\b/i.test(text))return text;
 const messages={PRO_OFFLINE:'The ChatGPT Pro connector is offline. Start the local connector and refresh the connection.',BLENDER_FAILED:'Blender did not complete building or rendering. Check the 3D processor connection.',MOGE_UNAVAILABLE:'Cloud MoGe-2 could not complete depth estimation. Your references have been preserved.',MOGE_GUIDE_REQUIRED:'The MoGe depth guide could not be verified. Files have been preserved for review.',VISUAL_REVISION_REQUIRED:'The visual review found major differences. Files have been preserved; this space needs correction.'};
 return messages[code]||'Generation needs another attempt. Your references have been preserved.';
}
