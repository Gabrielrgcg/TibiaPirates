/** One hook-driven browser walkthrough. FISHING_DEVELOPMENT=1 is required on the target loopback service. */
import {createRequire} from 'node:module';import {mkdirSync,writeFileSync} from 'node:fs';import {resolve} from 'node:path';
// Playwright is optional: resolved from FISHING_PLAYWRIGHT_PACKAGE (any package.json whose node_modules has it), else the repo root.
const require=createRequire(process.env.FISHING_PLAYWRIGHT_PACKAGE??resolve(import.meta.dirname,'../../../../package.json'));
let chromium;try{({chromium}=require('playwright'));}catch{throw Error('Playwright is not installed: run `npm i --no-save playwright` in the repo, or set FISHING_PLAYWRIGHT_PACKAGE to a package.json next to a node_modules that has it.');}
const url=process.env.FISHING_URL??'http://127.0.0.1:8793',output=process.env.FISHING_SCREENSHOTS??resolve(import.meta.dirname,'../../../../build/fishing-review');mkdirSync(output,{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true});
try{
  const context=await browser.newContext({viewport:{width:1440,height:1000}}),page=await context.newPage(),errors=[];let token,initial;
  page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  page.on('response',async r=>{if(r.url()===url+'/api/session'&&r.ok()){initial=await r.json();token=initial.token;}});
  await page.goto(url);await page.getByRole('button',{name:'Ready to sail',exact:true}).waitFor();
  await page.screenshot({path:resolve(output,'pirates.png')});
  await page.getByRole('button',{name:'Field journal',exact:true}).click();await page.getByRole('heading',{name:'Twenty stories beneath the waves'}).waitFor();await page.screenshot({path:resolve(output,'journal.png')});
  await page.getByRole('button',{name:'Prepare crew',exact:true}).click();await page.getByRole('button',{name:'Ready to sail',exact:true}).click();await page.getByRole('button',{name:'Cast off →',exact:true}).click();
  const command=(action,body)=>page.evaluate(async({url,token,action,body})=>{const r=await fetch(url+'/api/'+action,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body)}),data=await r.json();if(!r.ok)throw Error(data.error);return data;},{url,token,action,body});
  const targets=initial.state.creatures.filter(c=>c.length<=5&&!c.attack).slice(0,6);let count=0;
  for(const c of targets){await command('development',{action:'hook',creatureId:c.id});await command('development',{action:'exhaust',creatureId:c.id});await page.locator('canvas').focus();await page.keyboard.down('f');await page.waitForFunction(expected=>document.querySelector('[data-catch]')?.textContent.startsWith(expected+' in hold'),++count,{timeout:7000});await page.keyboard.up('f');if(count===1)await page.screenshot({path:resolve(output,'fishing.png')});}
  const result=await command('development',{action:'finish'});if(result.state.result.value<400)throw Error('Expected enough catch value to exercise a real purchase.');
  await page.getByRole('heading',{name:'A tale worth bringing home.'}).waitFor();await page.screenshot({path:resolve(output,'results.png')});
  await page.getByRole('button',{name:'Return to harbor',exact:true}).click();await page.getByRole('button',{name:'Outfit boat',exact:true}).click();await page.locator('[data-buy="reinforced-rope"]').click();await page.locator('[data-buy="reinforced-rope"][disabled]').waitFor();await page.locator('[data-gear="port"]').selectOption('reinforced-rope');await page.getByRole('button',{name:'Save loadout',exact:true}).click();await page.reload();await page.getByRole('button',{name:'Ready to sail',exact:true}).waitFor();await page.getByRole('button',{name:'Outfit boat',exact:true}).click();await page.locator('[data-buy="reinforced-rope"][disabled]').waitFor();if(await page.locator('[data-gear="port"]').inputValue()!=='reinforced-rope')throw Error('Loadout did not persist.');
  await page.screenshot({path:resolve(output,'outfitter.png')});if(errors.length)throw Error(errors.join('\n'));writeFileSync(resolve(output,'browser-result.json'),JSON.stringify({passed:true,catches:count,payout:result.state.result.value,screenshots:['harbor','journal','fishing','results','outfitter'],browserErrors:errors},null,2));console.log(JSON.stringify({passed:true,catches:count,payout:result.state.result.value,output}));
}finally{await browser.close();}
