import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {reviewBrowser} from '../../naval/scripts/review-browser.mjs';
const output=resolve(process.env.PIRATES_UI_OUTPUT??'build/pirates-ui');await mkdir(output,{recursive:true});
const browser=await reviewBrowser(output),base=process.env.PIRATES_PREVIEW_URL??'http://127.0.0.1:8876';
const errors=[];try{
  await browser.navigate(base);await browser.wait(()=>browser.evaluate('document.querySelector("h1")?.textContent==="Tibia Pirates"'));
  assert.deepEqual(await browser.evaluate('[...document.querySelectorAll(".pirates-mode h2")].map(e=>e.textContent)'),['Solo Arcade','Naval PvP','Deepwater Fishing']);
  assert.equal(await browser.evaluate('document.body.textContent.includes("Enter Guild Wars")'),false);
  for(const [width,height]of [[1920,1080],[1366,768],[390,844]]){await browser.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<500});await browser.screenshot('pirates-hub-'+width);}await browser.send('Emulation.setDeviceMetricsOverride',{width:1440,height:1100,deviceScaleFactor:1,mobile:false});
  await browser.navigate(base+'/?draft');await browser.wait(()=>browser.evaluate('document.querySelectorAll(".pirates-draft-card").length===10'));
  await browser.wait(()=>browser.evaluate('[...document.querySelectorAll("canvas[data-hero]")].every(c=>{const p=c.getContext("2d").getImageData(0,0,c.width,c.height).data;return p.some((v,i)=>i%4===3&&v>0);})'));
  assert.equal(await browser.evaluate('document.querySelectorAll(".pirates-draft-card[disabled]").length'),1,'crewmate pick unavailable');
  await browser.evaluate('document.querySelector("canvas[data-hero=brakka]").closest("button").click()');
  await browser.wait(()=>browser.evaluate('document.querySelector("canvas[data-hero=brakka]").closest("button").getAttribute("aria-pressed")==="true"'));
  await browser.screenshot('pirates-draft-selected');await browser.evaluate('[...document.querySelectorAll("button")].find(b=>b.textContent==="Lock loadout").click()');
  await browser.wait(()=>browser.evaluate('document.querySelector(".pirates-draft footer").textContent.includes("Hero and build ready")'));
  await browser.send('Emulation.setDeviceMetricsOverride',{width:1440,height:1550,deviceScaleFactor:1,mobile:false});await browser.screenshot('pirates-draft-desktop');
  await browser.send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});await browser.screenshot('pirates-draft-mobile');
  assert.equal(await browser.evaluate('document.querySelector(".pirates-draft").scrollWidth<=document.querySelector(".pirates-draft").clientWidth+1'),true,'draft fits narrow screen');
  await browser.navigate(base+'/?draft&locked');await browser.wait(()=>browser.evaluate('document.querySelectorAll(".pirates-draft-card").length===10'));assert.equal(await browser.evaluate('document.querySelectorAll(".pirates-draft-card[disabled]").length'),5,'all unearned ghosts remain locked');await browser.screenshot('pirates-draft-locked-heroes');await browser.navigate(base+'/?ready&size=5');await browser.wait(()=>browser.evaluate('Boolean(document.querySelector("[data-action=ready-yes]"))'));await browser.screenshot('pirates-acceptance-mobile');await browser.evaluate('document.querySelector("[data-action=ready-yes]").click()');await browser.wait(()=>browser.evaluate('document.querySelector("[data-action=ready-yes]").disabled'));await browser.navigate(base+'/?ready');await browser.wait(()=>browser.evaluate('Boolean(document.querySelector("[data-action=ready-no]"))'));await browser.evaluate('document.querySelector("[data-action=ready-no]").click()');await browser.wait(()=>browser.evaluate('!document.querySelector("[data-action=ready-no]")'));
  for(const event of browser.events)if(event.method==='Runtime.exceptionThrown')errors.push(event.params.exceptionDetails);
  assert.deepEqual(errors,[]);
  await writeFile(resolve(output,'report.json'),JSON.stringify({checks:['three game entries','ten rendered previews','unavailable crew pick','ghost selection','lock','desktop and mobile layout','locked ghost entitlements','accept and decline'],errors},null,2));
  console.log('Pirates UI passed; screenshots: '+output);
}finally{await browser.close();}
