import {validateScene} from './scene-schema.mjs';

export function validCeilingHeight(value){return typeof value==='number'&&Number.isFinite(value)&&value>=1.8&&value<=8;}

/** Apply supplied measurements once, without inferring or reapplying plan scale. */
export function applySceneConstraints(scene,{approvedScene=null,reviewApproved=false,reconstructionMode='faithful',ceilingHeight}={}){
  const result=structuredClone(scene);
  const freezeLayout=Boolean(approvedScene)&&(reviewApproved||reconstructionMode==='faithful');
  if(freezeLayout){
    const approved=validateScene(approvedScene);
    result.rooms=structuredClone(approved.rooms);
    result.walls=structuredClone(approved.walls);
    if(reviewApproved){
      const candidates=new Map((result.objects||[]).map(object=>[object.id,object]));
      result.objects=approved.objects.map(object=>{
        const next=structuredClone(candidates.get(object.id)||object);
        for(const key of ['id','type','variant','style','position','size','rotation','seats','parts']){if(object[key]===undefined)delete next[key];else next[key]=structuredClone(object[key]);}
        return next;
      });
    }
    // The appearance pass may omit a material still used by approved geometry.
    const materials=new Map((result.materials||[]).map(material=>[material.id,material]));
    const required=new Set([...approved.rooms.flatMap(room=>[room.floorMaterial,room.wallMaterial]),...approved.walls.map(wall=>wall.material),...(result.objects||[]).flatMap(object=>[object.material,object.secondaryMaterial,...(object.parts||[]).map(part=>part.material)])]);
    for(const material of approved.materials)if(required.has(material.id)&&!materials.has(material.id))materials.set(material.id,structuredClone(material));
    result.materials=[...materials.values()];
  }
  if(!freezeLayout&&ceilingHeight!==undefined&&ceilingHeight!==null){
    if(!validCeilingHeight(ceilingHeight))throw Error('Ceiling height must be between 1.8 and 8 meters.');
    for(const room of result.rooms||[])room.height=ceilingHeight;
    for(const wall of result.walls||[]){
      wall.height=ceilingHeight;
      for(const opening of wall.openings||[]){opening.bottom=Math.min(opening.bottom,ceilingHeight-.1);opening.height=Math.min(opening.height,ceilingHeight-opening.bottom);}
    }
  }
  return validateScene(result);
}
