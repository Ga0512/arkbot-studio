import {buildProMcpJob,reviewMcpCode} from './mcp-job.mjs';
import {runAstraMcp} from './astra-mcp.mjs';
import {runApiJson,openAstraApiSession} from './openai-client.mjs';
import {reviewAstraArtifacts} from './visual-quality.mjs';
import {initializeMogeGuide} from './moge-mcp.mjs';
import {createApiUsageMeter,apiBudget} from './api-usage.mjs';
import {QUALITY_LEVELS} from '../public/generation-pricing.mjs';
export async function buildApiMcpJob({key,fundingMode='byok',onUsageSnapshot,tokenBudgetUsd=apiBudget(),qualityTier='high',...args},deps={}){
 if(!QUALITY_LEVELS[qualityTier])throw Error('Choose low, medium or high refinement.');
 const meter=createApiUsageMeter({jobDir:args.jobDir,budgetUsd:tokenBudgetUsd,onSnapshot:onUsageSnapshot});
 const profile=QUALITY_LEVELS[qualityTier],apiOptions={key,fetchImpl:deps.fetchImpl,beforeRequest:meter.beforeRequest,onUsage:meter.onUsage,onRequestError:meter.onRequestError,reasoningEffort:profile.reasoningEffort,maxOutputTokens:profile.maxOutputTokens||18000};
 const runJson=options=>runApiJson(options,apiOptions);
 const codeReview=options=>reviewMcpCode({...options,runJson});
 try{const result=await(deps.build||buildProMcpJob)({...args,
  runMcp:options=>(deps.runMcp||runAstraMcp)({...options,reviewCode:options.reviewCode,openSession:handler=>openAstraApiSession(handler,apiOptions)}),
  runJson,
  codeReview,
  review:options=>reviewAstraArtifacts({...options,runJson}),
  initializeDepth:options=>initializeMogeGuide({...options,reviewCode:codeReview}),
 });
 return {...result,usage:{...result.usage,...meter.snapshot(),fundingMode,qualityTier,mode:'direct-blender-mcp'}};
 }catch(error){error.apiUsage=meter.snapshot();throw error;}
}
