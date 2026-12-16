import assert from 'node:assert/strict';
import { mkdir,writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createShipWarsServer } from '../server.mjs';
import { createFishingServer } from '../../fishing/server.mjs';
import { percentiles } from './performance-scenarios.mjs';

const {chromium}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE).href:'playwright');
const output=resolve(process.argv[2]??'build/test-results/camera-client');await mkdir(output,{recursive:true});
const browser=await chromium.launch({headless:true,...(process.env.BROWSER_EXECUTABLE?{executablePath:process.env.BROWSER_EXECUTABLE}:{})});
const results=[],errors=[],warmup=Number(process.env.CAMERA_WARMUP??60),samples=Number(process.env.CAMERA_SAMPLES??180);
try{
 for(const game of (process.env.CAMERA_GAMES??'ship-wars,fishing').split(',')){
  const fishing=game==='fishing',app=fishing?createFishingServer({development:true,experimentalCameras:true}):createShipWarsServer({oceanSandbox:true});
  const address=await app.listen(0,'127.0.0.1'),page=await browser.newPage({viewport:{width:861,height:892},deviceScaleFactor:Number(process.env.CAMERA_DPR??1)});
  page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  try{
   // Use the real UI and its scheduler, input, HUD, portraits and normal mixed-crew painter.
   await page.route('**/__client_bench',route=>route.fulfill({contentType:'text/html',body:'<style>html,body,#app{margin:0;width:100%;height:100%;overflow:hidden}</style><main id="app"></main>'}));
   await page.goto(`http://127.0.0.1:${address.port}/__client_bench`);
   await page.evaluate(fishing=>{window.boarding=(fishing?import('/modules/fishing/src/client.mjs').then(m=>m.mountFishing({element:document.querySelector('#app')})):import('/src/avatar-client.mjs').then(m=>m.mountShipWars({element:document.querySelector('#app')}))).then(g=>window.cameraClient=g);},fishing);
   await page.locator('.naval-heroes-entry [data-hero="corsair"]').click();
   await page.waitForFunction(()=>Boolean(window.cameraClient));
   for(const mode of ['p45','third']){
    await page.evaluate(mode=>window.cameraClient.renderer.setCameraMode(mode),mode);
    await page.waitForFunction(mode=>{const r=window.cameraClient.renderer;return r.cameraController.mode===mode&&!r.cameraController.transition;},mode);
    const report=await page.evaluate(({warmup,samples})=>new Promise((resolve,reject)=>{
     const r=window.cameraClient.renderer,original=r.frame,cpu=[],intervals=[];let calls=0,previous;
     const timeout=setTimeout(()=>{r.frame=original;reject(Error('Actual-client camera benchmark timed out'));},90000);
     r.frame=function(now,dt){
      original.call(this,now,dt);
      if(++calls>warmup){cpu.push(r.frameMs);if(previous!==undefined)intervals.push(now-previous);}
      previous=now;
      if(calls===warmup+samples){clearTimeout(timeout);r.frame=original;const gl=r.perspective?.renderer.getContext(),debug=gl?.getExtension('WEBGL_debug_renderer_info');resolve({cpu,intervals,stats:r.perspective?.stats(),work:r.renderStats?.(),failed:Boolean(r.cameraFailed),reason:r.failureReason,rasterSize:r.outfitPainter.raster.size,quality:r.presentation.value,graphics:debug?gl.getParameter(debug.UNMASKED_RENDERER_WEBGL):null});}
     };
    }),{warmup,samples});
    assert.equal(report.failed,false,report.reason);
    const {cpu,intervals,...detail}=report,result={game,mode,warmup,samples,frameCpuMs:percentiles(cpu),renderIntervalMs:percentiles(intervals),fps:1000*intervals.length/intervals.reduce((a,b)=>a+b,0),...detail};
    results.push(result);console.log(JSON.stringify(result));
    await page.screenshot({path:resolve(output,`${game}-${mode}.jpg`),type:'jpeg',quality:70});
   }
   await page.evaluate(()=>window.cameraClient.dispose());
  }finally{await page.close();await app.close();}
 }
 assert.deepEqual(errors,[]);
}finally{await writeFile(resolve(output,'results.json'),JSON.stringify({node:process.version,browser:browser.version(),viewport:{width:861,height:892},results,errors},null,2));await browser.close();}
