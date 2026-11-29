// Reservation limits, not fixed per-photo prices. Final debit uses provider
// token usage. Reference-count surcharges deliberately reserve extra headroom.
export const QUALITY_LEVELS=Object.freeze({
 low:Object.freeze({key:'low',label:'Low refinement',reasoningEffort:'low',baseBudgetUsd:8}),
 medium:Object.freeze({key:'medium',label:'Balanced refinement',reasoningEffort:'medium',baseBudgetUsd:12}),
 high:Object.freeze({key:'high',label:'High refinement',reasoningEffort:'high',baseBudgetUsd:18})
});
export function estimateGenerationBudget({quality='high',photoCount=1,floorPlanCount=0,roomCount=1}={}){
 const profile=QUALITY_LEVELS[quality];if(!profile)throw Error('Choose low, medium or high refinement.');
 for(const count of [photoCount,floorPlanCount,roomCount])if(!Number.isInteger(count)||count<0||count>20)throw Error('Reference or room count is outside the supported range.');
 const imageReserveUsd=Math.max(0,photoCount-1)*.25,planReserveUsd=floorPlanCount*.5,roomReserveUsd=Math.max(0,roomCount-1)*2,budgetUsd=Math.min(25,profile.baseBudgetUsd+imageReserveUsd+planReserveUsd+roomReserveUsd);
 const reservationUsd=Math.min(30,budgetUsd*1.2);
 return{quality,reasoningEffort:profile.reasoningEffort,photoCount,floorPlanCount,roomCount,imageReserveUsd,planReserveUsd,roomReserveUsd,budgetUsd,reservationUsd,credits:Math.ceil(reservationUsd*25-1e-9)};
}
