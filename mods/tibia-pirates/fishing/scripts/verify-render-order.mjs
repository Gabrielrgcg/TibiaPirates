import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createFishingServer} from '../server.mjs';
import {krakenReviewExpedition} from './preview-kraken-encounter.mjs';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE).href:'playwright');
const output=resolve(process.argv[2]??'build/kraken-rig/render-order');await mkdir(output,{recursive:true});
const app=createFishingServer({development:true,expeditionFactory:krakenReviewExpedition}),address=await app.listen(0),browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL??'chrome',headless:true});
try{
 const page=await browser.newPage({viewport:{width:1500,height:1000}}),errors=[],results=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
 await page.goto(`http://127.0.0.1:${address.port}/?encounter-review=1`);await page.getByRole('button',{name:'Ready to sail',exact:true}).click();await page.getByRole('button',{name:'Cast off →',exact:true}).click();
 await page.evaluate(async()=>{const prototype=(await import('/modules/fishing/src/renderer.mjs')).FishingRenderer.prototype,frame=prototype.frame;prototype.frame=function(...args){globalThis.__orderRenderer=this;return frame.apply(this,args);};});
 const world=[...app.rooms.values()][0].match;
 for(const degrees of [0,45,135,225,315]){
  await page.getByRole('button',{name:'Boat + player holds',exact:true}).click();world.ships[0].heading=degrees*Math.PI/180;world.stepEncounters(0);
  const deadline=Date.now()+10000;let ready=false;
  while(Date.now()<deadline){await page.waitForTimeout(100);ready=await page.evaluate(degrees=>{const r=globalThis.__orderRenderer;return r&&Math.abs(r.viewShips[0].heading-degrees*Math.PI/180)<.01&&r.viewArms.length===8&&r.waterBodies.stats().active===9;},degrees);if(ready)break;}
  assert.ok(ready,'pose ready '+degrees);await page.waitForTimeout(500);
  results.push(await page.evaluate(degrees=>{const r=globalThis.__orderRenderer;return {degrees,arms:r.viewArms.length,heldTips:r.viewArms.filter(a=>a.state==='holding').map(a=>({id:a.id,target:a.target.kind,screen:r.project(a.tip.x,a.tip.y,a.tip.z)})),memory:r.waterBodies.stats()};},degrees));
  await page.screenshot({path:resolve(output,`heading-${degrees}.png`)});
 }
 await page.evaluate(()=>{const r=globalThis.__orderRenderer;r.zoom=1;r.pan.x=3;});await page.waitForTimeout(700);await page.screenshot({path:resolve(output,'deck-closeup.png')});
 // Exercise the same order through the Canvas material fallback.
 await page.evaluate(()=>{const r=globalThis.__orderRenderer;r.waterBodies.gpu?.gl.getExtension('WEBGL_lose_context')?.loseContext();});await page.waitForTimeout(700);
 assert.equal(await page.evaluate(()=>globalThis.__orderRenderer.waterBodies.stats().gpu),false);await page.screenshot({path:resolve(output,'canvas-fallback.png')});
 assert.deepEqual(errors,[]);await writeFile(resolve(output,'results.json'),JSON.stringify({passed:true,errors,results},null,2)+'\n');console.log(JSON.stringify({passed:true,headings:results.map(r=>r.degrees),errors,output}));
}finally{await browser.close();await app.close();}
