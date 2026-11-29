/** Release the pinned Spark 0.1.10 renderer, which predates renderer.dispose(). */
export function disposeSparkRenderer(spark){
 if(!spark)return;
 if(typeof spark.dispose==='function'){spark.dispose();return;}
 spark.autoUpdate=false;
 if(spark.pendingUpdate){clearTimeout(spark.pendingUpdate.timeoutId);spark.pendingUpdate.scene=null;}
 const views=new Set([...(spark.autoViewpoints||[]),spark.defaultView,spark.envViewpoint].filter(Boolean));
 for(const view of views)view.dispose?.();
 const accumulators=new Set([spark.active,...(spark.freeAccumulators||[])].filter(Boolean));
 for(const accumulator of accumulators)accumulator.splats?.dispose?.();
 spark.material?.dispose();
 spark.removeFromParent?.();
}
