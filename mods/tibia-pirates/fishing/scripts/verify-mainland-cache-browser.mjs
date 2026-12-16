import assert from 'node:assert/strict';import {mkdir,writeFile} from 'node:fs/promises';import {resolve} from 'node:path';
import {createMainlandPreview} from './preview-mainland.mjs';import {reviewBrowser} from '../../naval/scripts/review-browser.mjs';import {watchReviewBudget} from './review-disk-budget.mjs';
const output=resolve('build/mainland-review');await mkdir(output,{recursive:true});const app=createMainlandPreview(),report={};let browser,monitor;
try{
 const address=await app.listen(0,'127.0.0.1');browser=await reviewBrowser(output,{profileDirectory:resolve(output,'browser'),args:['--disable-component-update','--disable-features=OptimizationHints,OptimizationGuideModelDownloading,msEdgeEntityExtraction','--disk-cache-size=1048576','--media-cache-size=1','--disable-gpu-shader-disk-cache']});monitor=watchReviewBudget(output,browser,report);
 await browser.navigate(`http://127.0.0.1:${address.port}/coastal-native/mainland/manifest.json`);await browser.wait(()=>browser.evaluate('location.pathname.endsWith("manifest.json")'));
 report.result=await browser.evaluate(`(async()=>{
  const {StreamedCoastView}=await import('/modules/fishing/src/streamed-coast-view.mjs'),canvas=document.createElement('canvas');canvas.width=640;canvas.height=480;document.body.replaceChildren(canvas);
  const view=new StreamedCoastView({byteBudget:65536}),state={map:{coast:{raster:{url:'/coastal-native/mainland/manifest.json'}}}},host={ctx:canvas.getContext('2d'),width:640,height:480,unit:32,camera:{zoom:.5},project:(x,y)=>({x:320+(x-547.5)*16,y:240-(y-571.5)*16})};
  try{view.source(state.map.coast.raster.url);await view.loading;if(view.error)throw Error(view.error);view.water=view.overview=null;
   for(let i=0;i<80;i++){view.draw(host,state);if(view.stats.drawn===view.plan.visible.length&&!view.sectorPending.size)break;await new Promise(r=>setTimeout(r,25));}
   const result={stats:view.stats,visible:view.plan.visible.length};view.dispose();result.released=view.stats;return result;
  }finally{view.dispose();}
 })()`);
 const {stats,visible,released}=report.result;assert.equal(stats.error,null);assert.ok(visible>10);assert.equal(stats.drawn,visible);assert.ok(stats.bytes<=65536);assert.ok(stats.commandBytes<=4*1048576);assert.ok(stats.streamed>0);assert.equal(released.totalImageBytes,0);assert.equal(released.commandBytes,0);await browser.screenshot('cache-pressure');report.errors=browser.events.filter(e=>e.method==='Runtime.exceptionThrown');assert.deepEqual(report.errors,[]);assert.equal(report.budgetExceeded,undefined);report.passed=true;console.log(JSON.stringify(report.result));
}finally{monitor?.();await browser?.close();await app.close();await writeFile(resolve(output,'cache-report.json'),JSON.stringify(report,null,2));}
