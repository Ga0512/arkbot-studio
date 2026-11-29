import fs from 'node:fs/promises';
import path from 'node:path';

export function describeReference(reference,index){
 const generated=reference.origin==='generated';
 return `Image ${index+1}: ${generated?'AI-GENERATED VIEW, SUPPORTING HYPOTHESIS; not a real observation':reference.kind==='floorplan'?'UPLOADED FLOOR PLAN, original reference':'UPLOADED PHOTO, primary original reference'}${reference.room?' · '+reference.room:''}`;
}
export const referencePriority='Uploaded photos and floor plans are the primary evidence. AI-generated views are supporting hypotheses for shapes and materials: they do not establish dimensions, hidden areas, positions or new openings. If they conflict, preserve the original reference. Never present synthetic views of one photo as independent real observations.';
export async function mcpImageInputs({jobDir,referencePath,auxiliaryReferences=[]}){
 const dir=await fs.realpath(jobDir),primary=await fs.realpath(referencePath);
 const local=target=>{const relative=path.relative(dir,target);return relative&&!relative.startsWith('..'+path.sep)&&relative!=='..'&&!path.isAbsolute(relative)&&/\.(jpg|jpeg|png|webp)$/i.test(target);};
 if(!local(primary))throw Error('Reference photo must be inside the current job.');
 const paths=[primary];
 for(const reference of auxiliaryReferences){const target=await fs.realpath(reference.path);if(!local(target))throw Error('Auxiliary reference must be inside the current job.');if(!['uploaded','generated'].includes(reference.origin))throw Error('Reference origin is required.');paths.push(target);}
 if(paths.length>10)throw Error('Use up to six real references and four synthetic views.');
 return paths.map(file=>({type:'localImage',path:file}));
}
