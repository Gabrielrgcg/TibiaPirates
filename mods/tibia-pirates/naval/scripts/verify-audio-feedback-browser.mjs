import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {reviewBrowser} from './review-browser.mjs';
import {createShipWarsServer} from '../server.mjs';
import {CUES} from '../src/audio-catalog.mjs';
const folder=resolve('build/pirates-audio-feedback');await mkdir(folder,{recursive:true});
const app=createShipWarsServer({entryPage:'/web/audio.html',matchOptions:{bots:false}});let browser;
try{
 const address=await app.listen(0,'127.0.0.1');browser=await reviewBrowser(folder);await browser.navigate(`http://127.0.0.1:${address.port}/`);await browser.wait(()=>browser.evaluate('!!window.audioLab'));
 const point=await browser.evaluate("(()=>{const r=document.querySelector('#unlock').getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};})()");
 await browser.send('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,...point});await browser.send('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,...point});await browser.wait(()=>browser.evaluate('audioLab.engine.context?.state==="running"'));
 const lifecycle=await browser.evaluate('audioLab.lifecycleReview()');assert.deepEqual(lifecycle,{port:false,ocean:false,stalePort:false,wind:false,wake:true,sail:false,slowWash:{slow:true,fast:false},restingWash:{slow:false,fast:false},loadSaveQuiet:true,disconnected:false,remaining:0});
 const menu=await browser.evaluate('audioLab.menuReview()');for(const key of ['gameplay','ordinaryDialog','resumed'])assert.deepEqual(menu[key],[],key);assert.ok(menu.escapeMenu.includes('ui.hover'));assert.ok(menu.escapeMenu.includes('ui.click'));assert.equal(menu.fishingEscape,true);
 const footsteps=await browser.evaluate(`(async()=>{const results=[];for(const id of ['crew.step','crew.run'])for(const url of audioLab.engine.bank.get(id).urls){const buffer=await audioLab.engine.buffer(url);if(!buffer)throw Error(url);results.push({id,duration:buffer.duration,channels:buffer.numberOfChannels});}return results;})()`);
 assert.equal(footsteps.length,6);for(const step of footsteps){assert.equal(step.channels,1);assert.ok(Math.abs(step.duration-(step.id==='crew.run'?.256:.32))<.001);}
 const artillery=await browser.evaluate(`(async()=>{const results=[];for(const id of ['weapon.cannon','weapon.mortar']){const cue=audioLab.engine.bank.get(id);for(let take=0;take<cue.urls.length;take++){const buffer=await audioLab.engine.buffer(cue.urls[take]);if(!buffer)throw Error(cue.urls[take]);results.push({id,take,duration:buffer.duration,channels:buffer.numberOfChannels,recipe:cue.recipe});}}return results;})()`);
 assert.equal(artillery.length,6);for(const shot of artillery){assert.equal(shot.channels,1);assert.equal(shot.recipe,'recorded-artillery');if(shot.take===0)assert.ok(Math.abs(shot.duration-(shot.id==='weapon.cannon'?4.1666666667:2.205))<.001);}
 const pitch=await browser.evaluate(`(async()=>{const {playGameplaySound}=await import('/src/audio-gameplay.mjs'),engine=audioLab.engine,result={};try{for(const id of ['weapon.cannon','ui.click','ambient.wind']){const voice=await playGameplaySound(engine,id,{owner:'pitch-check',volume:0,position:{x:1,y:0,z:1},variant:0,random:()=>0});if(!voice)throw Error(id);result[id]=voice.source.playbackRate.value;}return result;}finally{engine.stopOwner('pitch-check');}})()`);
 assert.ok(Math.abs(pitch['weapon.cannon']-2**(-35/1200))<.000001);assert.equal(pitch['ui.click'],1);assert.equal(pitch['ambient.wind'],1);
 const bosses=await browser.evaluate('audioLab.bossMechanismReview()');assert.deepEqual(bosses,{legacyTrimSilent:true,moving:['rigging.trim','weapon.rotate'],stopped:true,leviathan:['leviathan.call','leviathan.pain','leviathan.death'],krakenCalls:['kraken.emerge'],remaining:0});
 const volley=await browser.evaluate('audioLab.offlineReview()');assert.ok(volley.peak>0&&volley.peak<=.89101);assert.equal(volley.accepted,24);assert.equal(volley.dropped,8);assert.ok(volley.right>volley.left);assert.ok(volley.decodedBytes<=32*1024*1024);
 const assets=await browser.evaluate(`(async()=>{const engine=audioLab.engine,seen=new Set();for(const cue of engine.bank.values())for(const url of cue.urls){if(seen.has(url))continue;if(!await engine.buffer(url))throw Error(url);seen.add(url);}return {decoded:seen.size,...engine.stats()};})()`);
 assert.equal(assets.decoded,new Set(Object.values(CUES).flatMap(c=>Array.from({length:c.variants},(_,i)=>(c.asset??c.id)+'-'+i))).size);assert.equal(assets.failures,0);assert.ok(assets.decodedBytes<=32*1024*1024);
 const errors=browser.events.filter(e=>e.method==='Runtime.exceptionThrown');assert.deepEqual(errors,[]);await writeFile(resolve(folder,'report.json'),JSON.stringify({lifecycle,menu,footsteps,artillery,pitch,bosses,volley,assets,errors},null,2));console.log('Audio feedback browser checks passed.');
}catch(error){await browser?.screenshot('failure').catch(()=>{});throw error;}
finally{await browser?.close();await app.close();}
