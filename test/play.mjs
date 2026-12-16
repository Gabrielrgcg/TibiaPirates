import {start} from '../start.mjs';
import {configuredRoot} from '../scripts/setup.mjs';
import {reviewBrowser} from '../mods/tibia-pirates/naval/scripts/review-browser.mjs';
import {mkdir,mkdtemp} from 'node:fs/promises';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
import {randomBytes} from 'node:crypto';
import {PNG} from 'pngjs';
const campRoot=await configuredRoot();
const output=resolve(campRoot?'build/private-browser':'build/browser');
await mkdir(output,{recursive:true});
const directory=await mkdtemp(resolve(output,'saves-'));
const {app,base}=await start({directory,port:0,campRoot});
let browser;
try{
 browser=await reviewBrowser(output,{args:['--enable-unsafe-swiftshader','--disable-dev-shm-usage']});
 const {evaluate,send}=browser;
 await send('Network.enable');
 await send('Emulation.setDeviceMetricsOverride',{width:1366,height:768,deviceScaleFactor:1,mobile:false});
 const wait=async expression=>{
  for(let n=0;n<(campRoot?480:160);n++){
   if(await evaluate('Boolean('+expression+')'))return;
   const failure=await evaluate('document.querySelector(\'[role=alert]\')?.textContent');
   if(failure)throw Error(failure);
   const refused=browser.events.find(e=>e.method==='Network.responseReceived'&&e.params.response.status>=400);
   if(refused)throw Error('HTTP '+refused.params.response.status+' on '+new URL(refused.params.response.url).pathname);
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
 const password=randomBytes(18).toString('hex');
 async function login(create=false){
  await wait('document.querySelector("#login")');
  if(create){
   await evaluate('document.fonts.ready.then(()=>true)');
   await browser.screenshot('login');await click('#signup');
  }
  await evaluate('(()=>{const f=document.getElementById("login").elements; f.account.value="testcaptain";f.password.value=f.confirmation.value='+JSON.stringify(password)+';})()');
  await click('#login [type=submit]');
  await wait('document.querySelector("#captain")?.textContent==="testcaptain"');
 }
 if(campRoot){await browser.navigate(base+'/');await login(true);}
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
  }else if(mode==='world/'&&campRoot){
    await wait('document.querySelector("#create:not([hidden]) select[name=outfit]")?.options.length>1');
    await evaluate('document.querySelector("#create input").value="Avelyn"');
    await click('#create button');await click('[data-enter]');
   await wait('document.querySelector(".world-ocean")&&!document.querySelector(".world-loading")');
   const clip=await evaluate('(()=>{const {x,y,width,height}=document.querySelector(".dw-perspective").getBoundingClientRect();return {x,y,width,height,scale:1}})()');
   assert.ok(clip.width>300&&clip.height>200);
   const scene=await send('Page.captureScreenshot',{format:'png',clip});
   const {data}=PNG.sync.read(Buffer.from(scene.data,'base64'));
   assert.ok(new Set(new Uint32Array(data.buffer,data.byteOffset,data.byteLength/4)).size>400,'The visible 3D scene has rendered');
   const position='document.querySelector("[data-position]").textContent';
   const before=await evaluate(position);
   await send('Input.dispatchKeyEvent',{type:'keyDown',key:'d',code:'KeyD',windowsVirtualKeyCode:68});
   await wait(position+'!=='+JSON.stringify(before));
   await send('Input.dispatchKeyEvent',{type:'keyUp',key:'d',code:'KeyD',windowsVirtualKeyCode:68});
   console.log('World movement confirmed',before,await evaluate(position));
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
  if(campRoot&&mode==='world/'){await click('[data-games]');await wait('document.querySelector("#captain")?.textContent==="testcaptain"');}
 }
 if(campRoot){
  await home();await click('#logout');await login();
  if(!modes.length||modes.includes('world/')){
   await click('a[href="/world/"]');
   await wait('document.querySelector("[data-enter] b")?.textContent==="Avelyn"');
   console.log('Character persisted after signing out and back in.');
  }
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
