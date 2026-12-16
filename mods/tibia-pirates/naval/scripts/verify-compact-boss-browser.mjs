import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createShipWarsServer} from '../server.mjs';
import {BountyCampaign} from '../src/bounty-campaign.mjs';
import {BountyStore} from '../src/bounty-store.mjs';
const output=resolve(process.argv[2]??'build/test-results/compact-boss');await mkdir(output,{recursive:true});
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE).href:'playwright');
const app=createShipWarsServer(),address=await app.listen(0,'127.0.0.1'),store=new BountyStore(),checks=[],errors=[];let browser;
try{
 browser=await chromium.launch({headless:true,...(process.env.BROWSER_EXECUTABLE?{executablePath:process.env.BROWSER_EXECUTABLE}:{}),args:['--disk-cache-size=1048576','--disable-gpu-shader-disk-cache','--disable-component-update']});
 for(let index=0;index<6;index++){
  const w=new BountyCampaign({store,index}),boss=w.ships[1];w.ships=[boss];w.crew=w.crew.filter(a=>a.team===boss.team);w.creatures=[];w.time=60;w.campaignPhase='combat';boss.heading=.2;
  const state=w.snapshot(),selected=w.crew[0].id,page=await browser.newPage({viewport:{width:1100,height:800}});page.setDefaultTimeout(60000);page.on('pageerror',e=>errors.push({index,error:e.message}));
  try{
   await page.route('**/__compact',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><style>body{margin:0;overflow:hidden}canvas{width:100vw;height:100vh}.dw-perspective{position:fixed;inset:0;pointer-events:none}</style><canvas></canvas>'}));await page.goto(`http://127.0.0.1:${address.port}/__compact`);
   await page.evaluate(async({state,selected})=>{
    const {loadShipModels}=await import('/src/renderer.mjs'),{loadHeroAppearances}=await import('/src/hero-appearance.mjs'),{MythicMarineRenderer}=await import('/src/mythic-renderer.mjs');
    const outfits=await loadHeroAppearances({enemies:true}),models=await loadShipModels(),creatures=await fetch('/fishing/assets/creatures.json').then(r=>r.json());outfits.preview(document.createElement('canvas').getContext('2d'),state.crew.find(a=>a.id===selected),128,128);
    const r=window.compactRenderer=new MythicMarineRenderer(document.querySelector('canvas'),models,creatures,{outfitPainter:outfits});await r.water.ready;await r.loadEquipment();await r.enableCameras(message=>{throw Error(message);});r.walker.sample=()=>null;r.configurePresentation({adaptive:false,quality:'balanced'});r.update(state,selected,performance.now());r.snapshots.sample=()=>({state,before:state,alpha:1});r.zoom=.8;
    window.compactFrames=async(n=45)=>{for(let i=0;i<n;i++){await new Promise(requestAnimationFrame);r.frame(performance.now(),1/60);}};await compactFrames();
   },{state,selected});
   await page.screenshot({path:resolve(output,`boss-${index+1}-p45.jpg`),type:'jpeg',quality:85});
   const result=await page.evaluate(async()=>{const r=compactRenderer;r.setCameraMode('third');await compactFrames(75);return {active:r.perspectiveActive,templates:r.perspective.templates.size,crews:r.perspective.crews.size};});assert.ok(result.active);
   await page.screenshot({path:resolve(output,`boss-${index+1}-third.jpg`),type:'jpeg',quality:85});checks.push({index,...result});console.log(JSON.stringify(checks.at(-1)));await page.evaluate(()=>compactRenderer.dispose());
  }finally{await page.close();}
 }
 assert.deepEqual(errors,[]);
}finally{await browser?.close();await app.close();store.close();await writeFile(resolve(output,'report.json'),JSON.stringify({checks,errors},null,2));}
