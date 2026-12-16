import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createShipWarsServer} from '../server.mjs';
import {breachAuditSnapshot} from './breach-audit-fixture.mjs';

const output=resolve(process.argv[2]??'build/test-results/deck-leak');await mkdir(output,{recursive:true});
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE).href:'playwright');
const app=createShipWarsServer(),address=await app.listen(0,'127.0.0.1');let browser;const checks=[],errors=[];
try{
 browser=await chromium.launch({headless:true,...(process.env.BROWSER_EXECUTABLE?{executablePath:process.env.BROWSER_EXECUTABLE}:{}),args:['--disk-cache-size=1048576','--disable-gpu-shader-disk-cache','--autoplay-policy=no-user-gesture-required']});
 for(const game of ['naval','fishing']){
  const page=await browser.newPage({viewport:{width:1100,height:800}});page.setDefaultTimeout(60000);page.on('pageerror',e=>errors.push({game,error:e.message}));
  try{
   await page.route('**/__leak',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><style>body{margin:0}canvas{width:100vw;height:100vh}.dw-perspective{position:fixed;inset:0;pointer-events:none}button{position:fixed;top:0;left:0;z-index:9}</style><div id="game"><canvas></canvas><button id="unlock">Enable test audio</button></div>'}));await page.goto(`http://127.0.0.1:${address.port}/__leak`);
   await page.evaluate(async({game,state})=>{
    const {loadShipModels}=await import('/src/renderer.mjs'),{loadHeroAppearances}=await import('/src/hero-appearance.mjs');
    const Type=game==='fishing'?(await import('/fishing/src/renderer.mjs')).FishingRenderer:(await import('/src/mythic-renderer.mjs')).MythicMarineRenderer;
    const outfits=await loadHeroAppearances({enemies:true}),models=await loadShipModels(),creatures=await fetch('/fishing/assets/creatures.json').then(r=>r.json());
    outfits.preview(document.createElement('canvas').getContext('2d'),{heroId:'corsair'},128,128);
    const r=window.leakRenderer=new Type(document.querySelector('canvas'),models,creatures,{outfitPainter:outfits});await r.water.ready;await r.loadEquipment();await r.enableCameras(message=>{throw Error(message);});r.walker.sample=()=>null;r.configurePresentation({quality:'high',adaptive:false});r.update(state,state.auditSelected,performance.now());r.snapshots.sample=()=>({state,before:state,alpha:1});window.leakState=state;
    let splashCalls=0;const draw=r.drawSplash;r.drawSplash=function(...args){splashCalls++;return draw.apply(this,args);};window.leakSplashCalls=()=>splashCalls;
    window.leakFrames=async(count=30)=>{for(let i=0;i<count;i++){await new Promise(requestAnimationFrame);r.frame(performance.now(),1/60);}};await leakFrames();
    const {mountGameAudio}=await import('/src/audio-session.mjs');window.leakAudio=mountGameAudio({root:document.querySelector('#game'),base:new URL('/assets/audio/',location.href),actorId:()=>r.selected,renderer:()=>r});
    leakAudio.engine.configure({volume:0});document.querySelector('#unlock').onclick=()=>leakAudio.engine.unlock();leakAudio.receive(state);
   },{game,state:breachAuditSnapshot()});
   await page.click('#unlock');await page.waitForFunction(()=>leakAudio.engine.context?.state==='running');
   const native=await page.evaluate(()=>({groups:leakRenderer.deckLeakFrames.length,cells:leakRenderer.deckLeakFrames.reduce((n,f)=>n+f.cells,0),legacySplashCalls:leakSplashCalls(),builds:leakRenderer.deckLeaks.builds}));
   assert.equal(native.groups,1);assert.equal(native.cells,5);assert.equal(native.legacySplashCalls,0);await page.screenshot({path:resolve(output,game+'-p45.png')});
   if(game==='naval'){
    const audio=await page.evaluate(async()=>{
     const engine=leakAudio.engine,play=engine.play.bind(engine),started=[];engine.play=async(id,options)=>{const voice=await play(id,options);if(voice)started.push({id,sourceId:voice.sourceId,loop:voice.loop});return voice;};
     for(let i=0;i<60;i++){leakRenderer.frame(performance.now(),.1);leakAudio.frame(performance.now());await new Promise(r=>setTimeout(r,100));}
     const floods=started.filter(v=>v.id==='hull.flood'),voice=[...engine.voices].find(v=>v.id==='hull.flood');
     const buffer=voice?.source.buffer,data=buffer?.getChannelData(0),seam=data?Math.abs(data[0]-data[data.length-1]):null;let differences=0;
     if(data)for(let i=1;i<data.length;i++)differences+=(data[i]-data[i-1])**2;
     const result={started:floods.length,loop:floods[0]?.loop,recipe:engine.bank.get('hull.flood').recording,seam,stepRms:data?Math.sqrt(differences/(data.length-1)):null,failures:engine.stats().failures};
     leakState.ships[0].deckHoles=[];leakState.ships[0].deckRevision++;leakAudio.receive(leakState);await leakFrames(2);await new Promise(r=>setTimeout(r,120));leakAudio.frame(performance.now());result.remaining=[...engine.voices].filter(v=>v.id==='hull.flood').length;return result;
    });checks.push({game,audio});assert.equal(audio.started,1);assert.equal(audio.loop,true);assert.equal(audio.recipe,'slow-wake');assert.equal(audio.remaining,0);assert.equal(audio.failures,0);assert.ok(audio.seam<=audio.stepRms*4,JSON.stringify(audio));
    await page.evaluate(state=>{leakState.ships[0].deckHoles=state.ships[0].deckHoles;leakState.ships[0].deckRevision++;},breachAuditSnapshot());
   }
   const perspective=await page.evaluate(async()=>{leakRenderer.setCameraMode('third');await leakFrames(75);return {active:leakRenderer.perspectiveActive,groups:leakRenderer.deckLeakFrames.length,vertices:leakRenderer.perspective.splashMeshGeometry.drawRange.count};});
   assert.ok(perspective.active);assert.equal(perspective.groups,1);assert.ok(perspective.vertices>=6);await page.screenshot({path:resolve(output,game+'-third.png')});checks.push({game,native,perspective});
   const repaired=await page.evaluate(async()=>{leakState.ships[0].deckHoles=[];leakState.ships[0].deckRevision++;await leakFrames(2);return {groups:leakRenderer.deckLeakFrames.length,entries:leakRenderer.deckLeaks.entries.size};});assert.deepEqual(repaired,{groups:0,entries:0});
   await page.evaluate(()=>{leakAudio.dispose();leakRenderer.dispose();});
  }finally{await page.close();}
 }
 assert.deepEqual(errors,[]);console.log(JSON.stringify({checks,errors}));
}finally{await browser?.close();await app.close();await writeFile(resolve(output,'report.json'),JSON.stringify({checks,errors},null,2));}
