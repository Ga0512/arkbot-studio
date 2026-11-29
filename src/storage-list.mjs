// R2 cursors are opaque. Never infer an offset or stop after the first page.
export async function* storagePages(bucket,{prefix='',limit=1000}={}){
 let cursor;const seen=new Set();
 for(let page=0;page<10000;page++){
  const result=await bucket.list({prefix,limit,...(cursor?{cursor}:{})});
  yield result.objects||[];
  if(!result.truncated)return;
  if(typeof result.cursor!=='string'||!result.cursor||seen.has(result.cursor))throw Error('Storage pagination did not advance.');
  cursor=result.cursor;seen.add(cursor);
 }
 throw Error('Storage listing exceeded its safety limit.');
}
export async function listObjects(bucket,options){const objects=[];for await(const page of storagePages(bucket,options))objects.push(...page);return {objects,truncated:false};}
