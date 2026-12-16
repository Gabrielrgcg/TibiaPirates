import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createShipWarsServer} from '../server.mjs';
import {ShipWarsMatch,localToWorld} from '../src/simulation.mjs';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE).href:'playwright');
const output=resolve(process.argv[2]??'build/test-results/naval-outline/third-person');await mkdir(output,{recursive:true});
const app=createShipWarsServer({matchFactory:()=>{const match=new ShipWarsMatch({bots:false,seed:42,duration:10000,oceanEffects:{waves:[],vortex:null}});for(const c of match.creatures)c.predator=false;return match;}});
const browser=await chromium.launch({headless:true,...(process.env.BROWSER_EXECUTABLE?{executablePath:process.env.BROWSER_EXECUTABLE}:{})}),errors=[];
try{
 const address=await app.listen(0),page=await browser.newPage({viewport:{width:1100,height:800}});page.setDefaultTimeout(45000);
 page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
 await page.route('**/__third_outline',route=>route.fulfill({contentType:'text/html',body:'<style>html,body,#game{margin:0;width:100%;height:100%;overflow:hidden}</style><main id="game"></main>'}));
 await page.goto(`http://127.0.0.1:${address.port}/__third_outline`);
 await page.evaluate(()=>{window.boarding=import('/src/avatar-client.mjs').then(m=>m.mountShipWars({element:document.querySelector('#game')})).then(g=>window.outlineReview=g);});
 await page.locator('.naval-heroes-entry [data-hero="corsair"]').click();await page.waitForFunction(()=>Boolean(window.outlineReview));
 await page.waitForFunction(()=>window.outlineReview.renderer.painter.latest.size>=12);
 const native=await page.evaluate(()=>{const p=window.outlineReview.renderer.painter;return {renders:p.renders,pending:p.pending.size,worker:Boolean(p.worker),kinds:[...new Set([...p.latest.values()].map(v=>v.kind))]};});
 await page.screenshot({path:resolve(output,'p45-warmed.jpg'),type:'jpeg',quality:85});
 const actor=app.match.crew.find(a=>!a.bot),ship=app.match.ships.find(s=>s.team===actor.team);Object.assign(actor.local,{x:4,y:0});actor.stationId=null;
 const anchor=localToWorld(ship,actor.local);
 app.match.map={...app.match.map,islands:[
  {id:'near',model:'rock-1',x:anchor.x-4,y:anchor.y+7,z:0,heading:0,scale:2},
  {id:'middle',model:'rock-1',x:anchor.x+8,y:anchor.y+43,z:0,heading:0,scale:3},
  {id:'far',model:'rock-1',x:anchor.x-16,y:anchor.y+80,z:0,heading:0,scale:5},
 ]};
 await page.evaluate(()=>window.outlineReview.renderer.canvas.focus());await page.keyboard.press('c');
 await page.waitForFunction(()=>window.outlineReview.renderer.cameraController.mode==='third'&&!window.outlineReview.renderer.cameraController.transition);
 await page.mouse.move(560,400);await page.mouse.down({button:'right'});await page.mouse.move(560,325,{steps:3});await page.mouse.up({button:'right'});await page.mouse.wheel(0,2000);
 await page.waitForFunction(()=>window.outlineReview.state.map.islands?.length===3);
 await page.waitForTimeout(350);
 const evidence=await page.evaluate(()=>{
  const r=window.outlineReview.renderer,view=r.perspective,outline=view.outline,renderer=view.renderer;
  const evidence=[];
  for(const id of ['near','middle','far']){
   const batches=new Map([...view.batches].map(([kind,b])=>[kind,{...b,owners:b.owners.map(o=>o?.islandId===id?o:{type:'creature'})}]));
   outline.render(view.scene,view.camera,batches);
   const pixels=new Uint8Array(outline.mask.width*outline.mask.height*4);renderer.readRenderTargetPixels(outline.mask,0,0,outline.mask.width,outline.mask.height,pixels);
   let occupied=0,hidden=0,visible=0,max=0;
   for(let i=0;i<pixels.length;i+=4)if(pixels[i]){occupied++;max=Math.max(max,pixels[i+1]);if(pixels[i+1])visible++;else hidden++;}
   evidence.push({id,occupied,hidden,visible,max});
  }
  outline.render(view.scene,view.camera,view.batches,view.rigidObjects);
  return {evidence,camera:r.cameraController.mode,pitch:r.cameraController.pitches.third};
 });
 assert.equal(evidence.camera,'third');assert.ok(evidence.evidence.every(e=>e.occupied>0),'all three rocks are in the real third-person frustum');
 const [near,middle,far]=evidence.evidence;assert.equal(near.max,255);assert.ok(near.hidden>0&&near.visible>0,'the near rock has submerged and exposed surfaces');
 assert.ok(middle.max>0&&middle.max<near.max);assert.equal(far.max,0);
 await page.screenshot({path:resolve(output,'third-person-distance-water.jpg'),type:'jpeg',quality:90});assert.deepEqual(errors,[]);
 await page.evaluate(()=>window.outlineReview.dispose());
 await writeFile(resolve(output,'report.json'),JSON.stringify({native,...evidence,errors},null,2));console.log(JSON.stringify({native,...evidence,errors,output}));
}finally{await browser.close();await app.close();}
