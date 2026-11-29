import assert from 'node:assert/strict';
import {createUsageLedger,estimatedStandardCost,normalizeUsage} from './benchmark-usage.mjs';
const usage=(input=1000,output=200)=>({inputTokens:input,cachedInputTokens:400,cacheWriteInputTokens:0,outputTokens:output,reasoningOutputTokens:100,totalTokens:input+output});
const message=(id,u)=>({method:'thread/tokenUsage/updated',params:{threadId:id,tokenUsage:{total:u,last:u}}});
const ledger=createUsageLedger();assert.equal(ledger.snapshot().totals,null);ledger.record('model',message('a',usage()));ledger.record('model',message('a',usage()));assert.equal(ledger.snapshot().totals.inputTokens,1000);
ledger.record('model',message('a',usage(2000,300)));ledger.record('review',message('b',usage()));assert.equal(ledger.snapshot().totals.inputTokens,3000);assert.equal(ledger.snapshot().totals.outputTokens,500);assert.equal(ledger.snapshot().roles.review.threads,1);
assert.ok(Math.abs(estimatedStandardCost(usage())-.0164)<1e-12);assert.equal(normalizeUsage({...usage(),cachedInputTokens:1001}),null);assert.equal(normalizeUsage({...usage(),reasoningOutputTokens:201}),null);
ledger.record('model',message('a',usage(1000,200)));assert.equal(ledger.snapshot().totals.inputTokens,3000);
console.log('PASS: cumulative token snapshots deduplicate, all model roles count, reasoning/cache are not double charged, absent usage is not zero.');
