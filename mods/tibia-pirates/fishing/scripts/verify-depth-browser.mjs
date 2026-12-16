import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE).href:'playwright');
const base=process.env.FISHING_DEPTH_URL??'http://127.0.0.1:8807',output=resolve(process.argv[2]??'build/kraken-rig/depth');await mkdir(output,{recursive:true});
const browser=await chromium.launch({headless:true,...(process.env.BROWSER_EXECUTABLE?{executablePath:process.env.BROWSER_EXECUTABLE}:{channel:process.env.BROWSER_CHANNEL??'chrome'})});
try{
  const page=await browser.newPage({viewport:{width:1500,height:1100}}),errors=[],results={};
  page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  await page.goto(base+'/depth-review.html');
  const inspect=()=>page.evaluate(async()=>{const m=await import('/depth-review.mjs');return m.inspect();});
  const until=async predicate=>{const end=Date.now()+25000;while(Date.now()<end){const value=await inspect();if(predicate(value))return value;await page.waitForTimeout(60);}throw Error('Depth scene not ready: '+JSON.stringify(await inspect())+' errors '+errors.join('; '));};
  await until(s=>s.ready&&s.stats.gpu&&s.stats.active===3&&s.rasters>20);await page.locator('#automatic').uncheck();
  assert.equal(await page.locator('#species option').count(),20);
  for(const [id,name] of [['sea-great-white-shark','shark'],['sea-blue-whale','whale'],['sea-kraken','kraken'],['sea-leviathan','leviathan']]){
    await page.locator('#species').selectOption(id);await page.locator('#surface').click();await until(s=>s.selected===id&&s.above&&s.under);
    await page.waitForTimeout(150);await page.screenshot({path:resolve(output,name+'.png'),fullPage:true});if(name==='shark')await page.locator('#stage').screenshot({path:resolve(output,'preview.png')});results[name]=await inspect();
  }
  await page.locator('#species').selectOption('sea-great-white-shark');await page.locator('#surface').click();await until(s=>s.above&&s.under);
  await page.waitForTimeout(400);const before=await inspect();
  for(const z of [-2,-3,-4,-.8]){await page.locator('#depth').evaluate((e,z)=>{e.value=z;e.dispatchEvent(new Event('input',{bubbles:true}));},z);await page.waitForTimeout(100);}
  results.zOnly=await inspect();assert.equal(results.zOnly.rasters,before.rasters,'changing only Z must reuse existing rasters');
  await page.locator('#dive').click();await until(s=>!s.above&&!s.under);await page.screenshot({path:resolve(output,'deep-fade.png'),fullPage:true});
  await page.locator('#surface').click();await until(s=>s.above&&s.under);await page.locator('#waves').check();await page.waitForTimeout(350);await page.screenshot({path:resolve(output,'waves.png'),fullPage:true});
  await page.locator('#crowd').check();await page.locator('#arms').check();await page.locator('#sinking').check();
  await until(s=>s.stats.active>=15);await page.waitForTimeout(700);results.crowded=await inspect();assert.ok(results.crowded.stats.textureBytes<=32*2**20);assert.ok(results.crowded.stats.atlasBytes<=16*2**20);
  await page.screenshot({path:resolve(output,'crowded-sinking.png'),fullPage:true});
  for(const id of ['crowd','arms','sinking','waves'])await page.locator('#'+id).uncheck();
  await page.locator('#fallback').check();await until(s=>!s.stats.gpu&&s.stats.active===3);await page.waitForTimeout(300);results.fallback=await inspect();
  await page.screenshot({path:resolve(output,'canvas-fallback.png'),fullPage:true});await page.locator('#fallback').uncheck();await until(s=>s.stats.gpu);
  await page.setViewportSize({width:390,height:844});await page.screenshot({path:resolve(output,'mobile.png'),fullPage:true});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await page.setViewportSize({width:1500,height:1100});
  const passed=errors.length===0;
  await writeFile(resolve(output,'browser-results.json'),JSON.stringify({passed,errors,results},null,2)+'\n');console.log(JSON.stringify({passed,output,results},null,2));
  assert.deepEqual(errors,[]);
}finally{await browser.close();}
