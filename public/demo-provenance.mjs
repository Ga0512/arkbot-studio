export function demoHasPhoto(demo){return demo?.sourceKind!=='library'&&Boolean(demo?.reference)&&(demo?.sourceKind!=='study'||demo.localOnly===true||demo.publishable===true&&demo.showcaseApproved===true);}
export function demoSourceMarkup(demo,escape){
 const safe=url=>typeof url==='string'&&(url.startsWith('https://')||url.startsWith('/')&&!url.startsWith('//'));
 const source=safe(demo.sourceURL)?`<a href="${escape(demo.sourceURL)}" target="_blank" rel="noopener">${escape(demo.author||'Source')}</a>`:escape(demo.author||'Source');
 if(demo.sourceKind==='study')return `Owner-reviewed Blender study by ${source}. ${demo.publishable===true&&demo.showcaseApproved===true&&!demo.localOnly?'Owner-approved showcase':'Private local evaluation'}; not a fresh automatic-generation benchmark.`;
 const license=demo.license||'See source license',label=safe(demo.licenseURL)?`<a href="${escape(demo.licenseURL)}" target="_blank" rel="noopener">${escape(license)}</a>`:escape(license);
 return `Curated model by ${source} · ${label}. Demonstrates the editor; not an ArkBot AI reconstruction.`;
}
