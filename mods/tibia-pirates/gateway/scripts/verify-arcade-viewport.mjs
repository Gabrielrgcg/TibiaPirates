import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createPiratesDev} from '../../dev.mjs';

const {chromium}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE).href:'playwright');
const output=resolve(process.argv[2]??'build/test-results/arcade-viewport');await mkdir(output,{recursive:true});
const app=await createPiratesDev({directory:resolve(output,'guest-saves')}),address=await app.listen(0),errors=[],checks=[];
console.log('Isolated Pirates launcher ready');
let browser;
try{
 browser=await chromium.launch({headless:true,...(process.env.BROWSER_EXECUTABLE?{executablePath:process.env.BROWSER_EXECUTABLE}:{})});
 const page=await browser.newPage({viewport:{width:1920,height:960}});page.setDefaultTimeout(45000);
 page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
 await page.goto(`http://127.0.0.1:${address.port}/`);
 await page.getByRole('button',{name:'Open the sea chart',exact:true}).click();
 await page.locator('#board').click();await page.locator('[data-slot="1"]').click();
 await page.getByRole('button',{name:'Open the sea chart →',exact:true}).click();
 await page.locator('.atlas-launch').waitFor();await page.locator('[data-act="0"]').click();
 await page.locator('[data-difficulty="story"]').click();await page.locator('.atlas-launch').click();
 await page.waitForFunction(()=>Boolean(document.querySelector('.pirates-hud:not([hidden])'))&&!document.querySelector('.arcade-chart'));
 for(const [name,width,height] of [['desktop',1920,960],['portrait',390,844],['landscape',844,390]]){
  await page.setViewportSize({width,height});await page.waitForTimeout(400);
  const bounds=await page.evaluate(()=>{
   const rect=selector=>{const r=document.querySelector(selector).getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height,bottom:r.bottom};};
   const canvas=document.querySelector('.sw-ocean'),hud=document.querySelector('.pirates-hud'),hit=document.elementFromPoint(innerWidth/2,innerHeight/2);
   return {root:rect('.bounty-game'),game:rect('.shipwars'),ocean:rect('.sw-ocean'),pixels:{width:canvas.width,height:canvas.height},fixedHudDescendants:[...hud.querySelectorAll('*')].filter(el=>getComputedStyle(el).position==='fixed').map(el=>el.className),centerTag:hit.tagName,centerHud:Boolean(hit.closest('.pirates-hud'))};
  });
  await page.screenshot({path:resolve(output,name+'.jpg'),type:'jpeg',quality:80});
  console.log(JSON.stringify({name,bounds}));
  assert.deepEqual(bounds.fixedHudDescendants,[],`${name}: HUD must not inherit the lobby's full-screen overlay styles`);
  assert.equal(bounds.centerHud,false,`${name}: HUD must not cover the ocean`);assert.equal(bounds.centerTag,'CANVAS',`${name}: ocean receives center-screen input`);
  for(const key of ['root','game','ocean']){
   assert.equal(bounds[key].x,0,`${name} ${key} left`);assert.equal(bounds[key].y,0,`${name} ${key} top`);
   assert.equal(bounds[key].width,width,`${name} ${key} width`);assert.equal(bounds[key].height,height,`${name} ${key} height`);
  }
  assert.ok(bounds.pixels.width>0&&bounds.pixels.height>0);checks.push({name,width,height,bounds});
 }
 assert.deepEqual(errors,[]);await writeFile(resolve(output,'report.json'),JSON.stringify({checks,errors},null,2));console.log(JSON.stringify({checks,errors,output}));
}finally{await browser?.close();await app.close();}
