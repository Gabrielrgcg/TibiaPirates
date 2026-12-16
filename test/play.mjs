import {start} from '../start.mjs';
import {reviewBrowser} from '../mods/tibia-pirates/naval/scripts/review-browser.mjs';
import {mkdir,mkdtemp} from 'node:fs/promises';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
const output=resolve('build/browser');
await mkdir(output,{recursive:true});
const directory=await mkdtemp(resolve(output,'saves-'));
const {app,base}=await start({directory,port:0});
let browser;
try{
 browser=await reviewBrowser(output,{args:['--enable-unsafe-swiftshader','--disable-dev-shm-usage']});
 const {evaluate,send}=browser;
 await send('Network.enable');
 await send('Emulation.setDeviceMetricsOverride',{width:1366,height:768,deviceScaleFactor:1,mobile:false});
 const wait=async expression=>{
  for(let n=0;n<160;n++){
   if(await evaluate('Boolean('+expression+')'))return;
   await new Promise(r=>setTimeout(r,180));
  }
  throw Error('Timed out waiting for '+expression);
 };
 const click=async selector=>{
  const expr='document.querySelector('+JSON.stringify(selector)+')';
  await wait(expr+'?.checkVisibility()&&!'+expr+'.disabled');
  await evaluate(expr+'.click()');
 };
 const home=async()=>{
  await browser.navigate(base+'/');
  await wait('document.querySelectorAll(".card").length===4&&Array.from(document.images).every(i=>i.complete&&i.naturalWidth>0)');
  await evaluate('document.fonts.ready.then(()=>true)');
 };
 const painted=async selector=>wait('(()=>{const c=document.querySelector('+JSON.stringify(selector)+');if(!c||c.width<100)return false;const v=document.createElement("canvas");v.height=v.width=32;const ctx=v.getContext("2d");ctx.drawImage(c,0,0,32,32);return new Set(new Uint32Array(ctx.getImageData(0,0,32,32).data.buffer)).size>20})()');
 await home();await browser.screenshot('home');
 const modes=process.argv.slice(2);
 for(const mode of modes.length?modes:['training','deepwater','solo','world/']){
  console.log('Checking '+mode);
  await home();await click('a[href="/'+mode+'"]');
  if(mode==='training'){
   await click('[data-hero="adventurer"]');await click('[data-confirm-hero]');
   await wait('!document.querySelector(".voyage-loading")');await painted('.sw-ocean');
  }else if(mode==='deepwater'){
   await wait('document.body.dataset.ready');await click('[data-action="start"]');await wait('document.querySelector("[data-voyage-state]")?.textContent==="AT SEA"');
   await painted('.dw-sea');
  }else if(mode==='solo'){
   await click('#board');await click('[data-slot="1"]');await wait('document.querySelector(".cp-main-actions")');
   await evaluate('[...document.querySelectorAll(".cp-main-actions button")].find(b=>b.textContent.includes("Choose act")).click()');
   await click('[data-act="0"]');await click('[data-difficulty="story"]');await click('.atlas-launch');
   await wait('document.querySelector(".pirates-hud:not([hidden])")&&!document.querySelector(".arcade-chart")');await painted('.sw-ocean');
  }else if(mode==='world/'){
   await painted('#island');
   await click('#actions button');
   await wait('document.getElementById("notice").textContent.includes("heal you. Follow")');
   await click('#actions button:nth-child(2)');
   await wait('document.getElementById("notice").textContent.includes("restored your health")');
   const x=await evaluate('Number(document.querySelector("#island").dataset.x)');
   await send('Input.dispatchKeyEvent',{type:'keyDown',key:'d',code:'KeyD',windowsVirtualKeyCode:68});
   await wait('Number(document.querySelector("#island").dataset.x)>'+x+'+.25');
   await send('Input.dispatchKeyEvent',{type:'keyUp',key:'d',code:'KeyD',windowsVirtualKeyCode:68});
  }else if(mode==='versus'){
   await wait('document.querySelector("#duel button:not(:disabled)")');
   await evaluate(`(()=>{
    const frame=document.createElement("iframe");frame.src="/versus";frame.id="opponent";
    frame.style.cssText="position:fixed;right:0;top:0;width:50vw;height:100vh;z-index:1000";
    document.body.append(frame);
   })()`);
   const both='[document,document.querySelector("#opponent").contentDocument]';
   await wait(both+'.every(d=>d?.querySelector("#duel button:not(:disabled)"))');
   await evaluate(both+'.forEach(d=>d.querySelector("#duel button").click())');
   await wait(both+'.every(d=>d.querySelector("#duel button:not(:disabled)")?.textContent==="Accept duel")');
   await evaluate(both+'.forEach(d=>d.querySelector("#duel button").click())');
   await wait(both+'.every(d=>d.querySelector(".sw-ocean")&&!d.querySelector(".voyage-loading"))');
   await painted('.sw-ocean');
  }else throw Error('Unknown mode '+mode);
  await browser.screenshot(mode.replace('/',''));console.log('Played '+mode);
 }
 const failed=browser.events.filter(e=>e.method==='Network.responseReceived'&&e.params.response.status>=400).map(e=>[e.params.response.status,e.params.response.url]);
 assert.deepEqual(failed,[]);
 const errors=browser.events.filter(e=>e.method==='Runtime.exceptionThrown').map(e=>e.params.exceptionDetails.exception?.description);
 assert.deepEqual(errors,[]);
 console.log('Browser checks passed.');
}catch(error){
 if(browser){
  await browser.screenshot('failure').catch(()=>{});
  console.error(await browser.evaluate('document.body.innerText.slice(-1300)').catch(()=>null));
  console.error(browser.events.filter(e=>e.method==='Runtime.exceptionThrown'||e.method==='Network.responseReceived'&&e.params.response.status>=400).slice(-14).map(e=>e.params.exceptionDetails?.exception?.description??[e.params.response.status,e.params.response.url]));
 }
 throw error;
}finally{await browser?.close();await app.close();}
