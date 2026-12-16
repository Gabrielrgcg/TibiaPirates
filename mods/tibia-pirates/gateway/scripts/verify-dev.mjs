import assert from 'node:assert/strict';
import {mkdir,mkdtemp,writeFile} from 'node:fs/promises';import {resolve} from 'node:path';
import {createPiratesDev} from '../../dev.mjs';
import {reviewBrowser} from '../../naval/scripts/review-browser.mjs';
const output=resolve(process.env.PIRATES_DEV_OUTPUT??'build/pirates-playable');await mkdir(output,{recursive:true});
const app=await createPiratesDev({directory:await mkdtemp(resolve(output,'guest-saves-'))}),address=await app.listen(0);
let browser;try{
  browser=await reviewBrowser(output);const base=`http://127.0.0.1:${address.port}`;
  const wait=async expression=>{
    try{await browser.wait(()=>browser.evaluate(expression));}
    catch(error){throw Error(`UI check failed: ${expression}\n${await browser.evaluate('document.body.textContent.slice(-1800)')}`,{cause:error});}
  };
  const click=async selector=>{await wait(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});return e&&!e.disabled&&!e.closest('[hidden]')&&(!e.closest('[inert]')||!!e.closest('dialog[open]'))&&e.checkVisibility();})()`);await browser.evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);};
  const painted=selector=>wait(`(()=>{const c=document.querySelector(${JSON.stringify(selector)});if(!c||c.width<100)return false;const copy=document.createElement('canvas');copy.width=copy.height=32;const ctx=copy.getContext('2d');ctx.drawImage(c,0,0,32,32);const p=ctx.getImageData(0,0,32,32).data;let colored=0;for(let n=0;n<p.length;n+=4)if(p[n]+p[n+1]+p[n+2]>60&&p[n+3]>0)colored++;return colored>200;})()`);
  await browser.navigate(base+'/solo');await wait('Boolean(document.querySelector("#board"))');await click('#board');
  await wait("Boolean(document.querySelector('[data-slot=\"1\"]'))");await click('[data-slot="1"]');await wait('Boolean(document.querySelector(".cp-main-actions"))');await browser.evaluate("[...document.querySelectorAll('.cp-main-actions button')].find(b=>b.textContent.includes('Choose act')).click()");
  await wait('document.querySelectorAll(".atlas-node").length===6');
  await wait('[...document.querySelectorAll(".arcade-chart img")].every(i=>i.complete&&i.naturalWidth>0)');
  await browser.screenshot('arcade-chart');await click('[data-act="5"]');assert.equal(await browser.evaluate('document.querySelector(".atlas-launch").disabled'),true);
  await click('[data-act="0"]');await click('[data-difficulty="story"]');await click('.atlas-launch');
  await wait('Boolean(document.querySelector(".pirates-hud:not([hidden])"))&&!document.querySelector(".arcade-chart")');await browser.screenshot('arcade-voyage');
  await click('.pirates-menu summary');await browser.evaluate("[...document.querySelectorAll('.pirates-voyage-menu button')].find(b=>b.textContent==='Pause voyage').click()");await wait('Boolean(document.querySelector(".arcade-pause [data-resume]"))');
  await browser.navigate(base+'/training');await wait('Boolean(document.querySelector("[data-hero=cutthroat]:not(:disabled)"))');await click('[data-hero=cutthroat]');await click('[data-confirm-hero]');
  await wait('Boolean(document.querySelector(".sw-ocean"))');await painted('.sw-ocean');await browser.screenshot('naval-training');
  await browser.navigate(base+'/deepwater');await wait('Boolean(document.querySelector(".dw-harbor:not([hidden])"))');await click('[data-harbor-content] [data-action=hero]');await click('[data-hero=quartermaster]');await click('[data-confirm-hero]');await click('[data-action=start]');
  await wait('document.querySelector("[data-voyage-state]")?.textContent==="AT SEA"');await painted('.dw-sea');await browser.screenshot('deepwater-voyage');
  const errors=browser.events.filter(e=>e.method==='Runtime.exceptionThrown').map(e=>e.params.exceptionDetails);assert.deepEqual(errors,[]);
  await writeFile(resolve(output,'report.json'),JSON.stringify({checks:['ordinary UI entry for all three modes','six-act chart images','locked final act','Story voyage start','pause','naval controls mounted','fishing departure'],errors},null,2));console.log('Playable mod browser checks passed: '+output);
}catch(error){
  if(browser){await browser.screenshot('failure').catch(()=>{});console.error(JSON.stringify(browser.events.filter(e=>e.method==='Runtime.exceptionThrown')));}
  throw error;
}finally{await browser?.close();await app.close();}
