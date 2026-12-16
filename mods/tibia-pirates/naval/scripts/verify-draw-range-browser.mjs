import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createShipWarsServer} from '../server.mjs';
import {ShipWarsMatch} from '../src/simulation.mjs';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE).href:'playwright');
const output=resolve(process.argv[2]??'build/test-results/naval-range');await mkdir(output,{recursive:true});
const app=createShipWarsServer({matchFactory:()=>{
 const match=new ShipWarsMatch({bots:false,seed:42,duration:10000,oceanEffects:{waves:[],vortex:null}});
 Object.assign(match.ships[0],{x:350,y:200,heading:0});Object.assign(match.ships[1],{x:350,y:400,heading:0});
 match.map={...match.map,islands:[75,125,185,220].map((d,i)=>({id:'range-'+i,model:'rock-1',kind:'rock',x:365+i*4,y:200+d,z:0,heading:0,scale:3}))};
 for(const c of match.creatures)c.predator=false;return match;
}});
const browser=await chromium.launch({headless:true,...(process.env.BROWSER_EXECUTABLE?{executablePath:process.env.BROWSER_EXECUTABLE}:{})}),errors=[];
try{
 const address=await app.listen(0),page=await browser.newPage({viewport:{width:1100,height:800}});page.setDefaultTimeout(45000);
 page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
 await page.route('**/__range',route=>route.fulfill({contentType:'text/html',body:'<style>html,body,#game{margin:0;width:100%;height:100%;overflow:hidden}</style><main id="game"></main>'}));
 await page.goto(`http://127.0.0.1:${address.port}/__range`);
 await page.evaluate(()=>{window.boarding=import('/src/avatar-client.mjs').then(m=>m.mountShipWars({element:document.querySelector('#game')})).then(g=>window.rangeReview=g);});
 await page.locator('.naval-heroes-entry [data-hero="corsair"]').click();await page.waitForFunction(()=>Boolean(window.rangeReview));
 await page.evaluate(()=>window.rangeReview.renderer.canvas.focus());await page.keyboard.press('c');
 await page.waitForFunction(()=>window.rangeReview.renderer.cameraController.mode==='third'&&!window.rangeReview.renderer.cameraController.transition);
 await page.mouse.move(560,400);await page.mouse.down({button:'right'});await page.mouse.move(560,210,{steps:3});await page.mouse.up({button:'right'});
 await page.waitForTimeout(200);app.match.step=()=>{};
 const results=await page.evaluate(async()=>{
  const r=window.rangeReview.renderer,v=r.perspective,original=r.frame,frame={...v.frame},pose={...r.cameraPose};
  // Freeze one real third-person scene. Changing only the render mode budget recreates the old 250m reference.
  r.frame=()=>{};const results=[];
  try{
   for(const mode of ['p45','third']){
    const samples=[];
    for(let i=0;i<42;i++){
     await new Promise(requestAnimationFrame);const at=performance.now();v.render(frame,{...pose,mode,opacity:1});if(i>=12)samples.push(performance.now()-at);
    }
    samples.sort((a,b)=>a-b);const stats=v.stats(),enemy=frame.ships.find(s=>s.team!==frame.player.team);
    const farShipInstances=[...v.batches.values()].reduce((n,b)=>n+b.owners.filter(o=>o?.shipId===enemy.id).length,0);
    results.push({sampleCount:30,warmup:12,reference:mode==='p45'?'previous-250m':'third-150m',cpuP50:samples[15],cpuP99:samples[29],farShipInstances,...stats});
   }
  }finally{r.frame=original;}
  return results;
 });
 const [before,after]=results;
 assert.equal(before.far,250);assert.equal(after.far,150);
 assert.equal(before.waterTriangles,12800);assert.equal(after.waterTriangles,4608);
 assert.ok(before.farShipInstances>0);assert.equal(after.farShipInstances,0);
 assert.ok(after.submittedInstances<before.submittedInstances);assert.ok(after.triangles<before.triangles);assert.ok(after.instanceUploadBytes<before.instanceUploadBytes);
 await page.waitForTimeout(100);await page.screenshot({path:resolve(output,'third-150m.jpg'),type:'jpeg',quality:85});
 await page.keyboard.press('m');await page.waitForFunction(()=>window.rangeReview.renderer.overview);await page.keyboard.press('m');
 await page.waitForFunction(()=>window.rangeReview.renderer.cameraController.mode==='third'&&window.rangeReview.renderer.perspective.camera.far===150);
 await page.keyboard.press('c');await page.waitForFunction(()=>window.rangeReview.renderer.cameraController.mode==='p45'&&!window.rangeReview.renderer.cameraController.transition);
 const p45=await page.evaluate(()=>window.rangeReview.renderer.cameraController.mode);assert.equal(p45,'p45');
 await page.evaluate(()=>window.rangeReview.dispose());assert.deepEqual(errors,[]);
 await writeFile(resolve(output,'report.json'),JSON.stringify({measurement:'Frozen real-client renderer CPU; not UI FPS or a synchronized GPU comparison',results,chartReturn:true,p45,errors},null,2));console.log(JSON.stringify({results,errors,output}));
}finally{await browser.close();await app.close();}
