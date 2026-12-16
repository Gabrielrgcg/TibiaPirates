import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE).href:'playwright');
const browser=await chromium.launch({headless:true,...(process.env.BROWSER_EXECUTABLE?{executablePath:process.env.BROWSER_EXECUTABLE}:{channel:process.env.BROWSER_CHANNEL??'chrome'})});
try{
  const page=await browser.newPage({viewport:{width:1500,height:1100}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto((process.env.FISHING_DEPTH_URL??'http://127.0.0.1:8807')+'/depth-review.html');
  const deadline=Date.now()+25000;let ready=false;while(Date.now()<deadline){ready=await page.evaluate(async()=>{const m=await import('/depth-review.mjs');return m.inspect().stats?.active===3;});if(ready)break;await page.waitForTimeout(80);}assert.ok(ready);
  const measurements=await page.evaluate(async()=>{const m=await import('/depth-review.mjs');return m.benchmarkDepth();});
  const passed=errors.length===0&&measurements.every(m=>m.incrementalP95<=2),report={passed,errors,measurements};
  const output=resolve(process.argv[2]??'build/kraken-rig/depth');await mkdir(output,{recursive:true});await writeFile(resolve(output,'benchmark.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report,null,2));assert.ok(passed,'incremental p95 over matched baseline must be <= 2 ms');
}finally{await browser.close();}
