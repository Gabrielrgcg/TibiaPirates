export const RASTER_BUDGET_MS=8,RASTER_BATCH_LIMIT=8;

/** Deliver completed pixels before another costly pose; callers coalesce deferred slots. */
export function rasterBatch(jobs,render,{now=()=>performance.now(),budget=RASTER_BUDGET_MS}={}){
 const start=now(),images=[];
 for(const job of jobs){if(images.length&&(images.length>=RASTER_BATCH_LIMIT||now()-start>=budget))break;images.push(render(job));}
 return {images,deferred:jobs.slice(images.length)};
}
