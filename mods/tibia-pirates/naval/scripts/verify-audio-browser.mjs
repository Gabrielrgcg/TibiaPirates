import {CUES} from '../src/audio-catalog.mjs';
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createShipWarsServer} from '../server.mjs';
import {createPiratesDev} from '../../dev.mjs';
import {reviewBrowser} from './review-browser.mjs';
const folder=resolve(process.env.PIRATES_AUDIO_OUTPUT??'build/pirates-audio');await mkdir(folder,{recursive:true});
const report={checks:[],errors:[]};let browser,lab,dev;
try{
 browser=await reviewBrowser(folder);await browser.send('Network.enable');
 const wait=async expression=>{try{await browser.wait(()=>browser.evaluate(expression));}catch(error){throw Error(expression+'\n'+await browser.evaluate('document.body.innerText.slice(-2500)'),{cause:error});}};
 const click=async selector=>{await wait(`Boolean(document.querySelector(${JSON.stringify(selector)})?.getClientRects().length)`);const p=await browser.evaluate(`(()=>{const e=document.querySelector(${JSON.stringify(selector)});e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()`);await browser.send('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,...p});await browser.send('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,...p});};
 lab=createShipWarsServer({entryPage:'/web/audio.html',matchOptions:{bots:false}});const address=await lab.listen(0,'127.0.0.1');
 await browser.navigate(`http://127.0.0.1:${address.port}/`);await wait('!!window.audioLab');await click('#unlock');await wait('audioLab.engine.context?.state==="running"');
 await click('#play');await wait('audioLab.engine.stats().played>0||audioLab.engine.stats().failures>0');report.firstPlay=await browser.evaluate('({...audioLab.engine.stats(),settings:audioLab.engine.settings,bank:audioLab.engine.bank.size})');assert.equal(report.firstPlay.failures,0,JSON.stringify(report.firstPlay));await browser.screenshot('audio-workshop');
 await click('#settings');await wait('document.querySelector(".pirates-audio-settings").open');await browser.screenshot('audio-settings');
 await browser.evaluate(`(()=>{const e=document.querySelector('[name=volume]');e.value=.41;e.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('.pirates-audio-settings').close();})()`);
 assert.equal(await browser.evaluate('JSON.parse(localStorage.getItem("tw.sound")).volume'),.41);
 await browser.evaluate('audioLab.engine.configure({volume:.7})');
 report.offline=await browser.evaluate('audioLab.offlineReview()');
 assert.ok(report.offline.peak>0&&report.offline.peak<=.89101,JSON.stringify(report.offline));assert.ok(report.offline.right>report.offline.left,'source on right must have stronger right-channel energy');assert.equal(report.offline.accepted,24);assert.equal(report.offline.dropped,8);
 report.assets=await browser.evaluate(`(async()=>{const engine=audioLab.engine;const seen=new Set();for(const cue of engine.bank.values())for(const url of cue.urls){if(seen.has(url))continue;if(!await engine.buffer(url))throw Error(url);seen.add(url);}return {decoded:seen.size,...engine.stats()};})()`);
 assert.equal(report.assets.decoded,new Set(Object.values(CUES).flatMap(c=>Array.from({length:c.variants},(_,i)=>(c.asset??c.id)+'-'+i))).size);assert.equal(report.assets.failures,0);assert.ok(report.assets.decodedBytes<=32*1024*1024);
 report.lifecycle=await browser.evaluate('audioLab.lifecycleReview()');assert.deepEqual(report.lifecycle,{port:false,ocean:false,stalePort:false,wind:false,wake:true,sail:false,slowWash:{slow:true,fast:false},restingWash:{slow:false,fast:false},loadSaveQuiet:true,disconnected:false,remaining:0});
 report.menu=await browser.evaluate('audioLab.menuReview()');assert.deepEqual(report.menu.gameplay,[]);assert.deepEqual(report.menu.ordinaryDialog,[]);assert.deepEqual(report.menu.resumed,[]);assert.ok(report.menu.escapeMenu.includes('ui.hover')&&report.menu.escapeMenu.includes('ui.click'));
 report.bosses=await browser.evaluate('audioLab.bossMechanismReview()');assert.deepEqual(report.bosses,{legacyTrimSilent:true,moving:['rigging.trim','weapon.rotate'],stopped:true,leviathan:['leviathan.call','leviathan.pain','leviathan.death'],krakenCalls:['kraken.emerge'],remaining:0});
 report.checks.push('audition real gesture unlock and playback','settings persistence','all unique bank WAV browser decodes','offline right-channel HRTF direction','24 positional voice cap under 32-shot volley','offline output ceiling');
 console.log('Audio bank, HRTF direction, output ceiling and voice budget passed.');
 await browser.navigate('about:blank');await lab.close();lab=null;
 dev=await createPiratesDev({directory:resolve(folder,'guest-saves')});const local=await dev.listen(0),base=`http://127.0.0.1:${local.port}`;
 const sharedStats=()=>browser.evaluate('globalThis[Symbol.for("tibiacamp.audio.v1")]?.stats()');
 await browser.navigate(base+'/');await wait('!!document.querySelector(".pirates-screen")');await click('.pirates-screen button');
 await wait('!!document.querySelector(".pirates-audio-settings[open]")');await browser.screenshot('pirates-menu-settings');
 await browser.evaluate('document.querySelector(".pirates-audio-settings").close()');
 for(const mode of ['training','deepwater','solo']){
  console.log('Checking ordinary '+mode+' entry and audio.');
  await browser.navigate(base+'/'+mode);
  if(mode==='solo'){await wait('!!document.querySelector("#board")');await click('#board');}
  if(mode!=='solo'){await wait('!!document.querySelector("[data-hero=corsair]:not(:disabled)")');await click('[data-hero=corsair]');}
  if(mode==='solo'){
   await wait('document.querySelectorAll("[data-slot]").length===3');await click('[data-slot="1"]');
   await wait('!!document.querySelector(".cp-harbor")');
   // Menu navigation and voyage selection use the ordinary player controls, without simulation hooks.
   const destination=await browser.evaluate(`Array.from(document.querySelectorAll('button')).find(e=>/voyage|sail|sea chart/i.test(e.textContent))?.textContent`);
   if(destination)await browser.evaluate(`Array.from(document.querySelectorAll('button')).find(e=>/voyage|sail|sea chart/i.test(e.textContent))?.click()`);
  }else if(mode==='training'){
   await wait('!!document.querySelector(".sw-ocean")');await browser.send('Input.dispatchKeyEvent',{type:'keyDown',key:'d',code:'KeyD',windowsVirtualKeyCode:68});await new Promise(r=>setTimeout(r,500));await browser.send('Input.dispatchKeyEvent',{type:'keyUp',key:'d',code:'KeyD',windowsVirtualKeyCode:68});
   await wait(`Array.from(document.querySelectorAll('.pirates-menu button')).some(e=>e.textContent==='Sound settings')`);await click('.pirates-menu summary');await browser.evaluate(`Array.from(document.querySelectorAll('.pirates-menu button')).find(e=>e.textContent==='Sound settings').click()`);await wait('!!document.querySelector(".pirates-audio-settings[open]")');await browser.screenshot('naval-audio-settings');await browser.evaluate('document.querySelector(".pirates-audio-settings").close()');
  }else{await wait('document.querySelector("[data-voyage-state]")?.textContent==="AT SEA"');await wait(`Array.from(document.querySelectorAll('.pirates-menu button')).some(e=>e.textContent==='Sound settings')`);await click('.pirates-menu summary');await browser.evaluate(`Array.from(document.querySelectorAll('.pirates-menu button')).find(e=>e.textContent==='Sound settings').click()`);await wait('!!document.querySelector(".pirates-audio-settings[open]")');await browser.screenshot('fishing-audio-settings');await browser.evaluate('document.querySelector(".pirates-audio-settings").close()');}
  await browser.evaluate('globalThis[Symbol.for("tibiacamp.audio.v1")].unlock()');
  await wait('globalThis[Symbol.for("tibiacamp.audio.v1")].stats().played>1');
  await browser.screenshot(mode+'-audio');report[mode]=await sharedStats();assert.equal(report[mode].failures,0,mode+' assets');assert.ok(report[mode].voices<=32);
 }
 report.checks.push('ordinary Pirates menu and all three mode entry paths','naval movement','fishing departure','Arcade campaign creation','hosted gateway and standalone asset routes','settings in naval and fishing');
 await browser.navigate(base+'/');await wait('!!document.querySelector(".pirates-screen")');report.returnToMenu=await sharedStats();assert.equal(report.returnToMenu.voices,0);
 report.errors=browser.events.filter(e=>e.method==='Runtime.exceptionThrown').map(e=>e.params.exceptionDetails);assert.deepEqual(report.errors,[]);
 await writeFile(resolve(folder,'report.json'),JSON.stringify(report,null,2));console.log('Audio browser review passed: '+folder);
}catch(error){if(browser){await browser.screenshot('failure').catch(()=>{});report.errors=browser.events.filter(e=>e.method==='Runtime.exceptionThrown').map(e=>e.params.exceptionDetails);await writeFile(resolve(folder,'failure.json'),JSON.stringify({message:error.message,...report},null,2));}throw error;}
finally{await browser?.close();await lab?.close();await dev?.close();}
