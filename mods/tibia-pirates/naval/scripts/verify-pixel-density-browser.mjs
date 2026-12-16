import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createShipWarsServer} from '../server.mjs';
import {commonSnapshot} from './mod-audit-fixtures.mjs';
import {terrainBody} from '../src/bounty-map.mjs';
import {icePlacement} from '../src/iceberg-models.mjs';

const output=resolve(process.argv[2]??'build/test-results/pixel-density');await mkdir(output,{recursive:true});
const reference=process.env.RENDER_REFERENCE_DIR&&resolve(process.env.RENDER_REFERENCE_DIR);
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE).href:'playwright');
const app=createShipWarsServer(),address=await app.listen(0,'127.0.0.1');
const browser=await chromium.launch({headless:true,...(process.env.BROWSER_EXECUTABLE?{executablePath:process.env.BROWSER_EXECUTABLE}:{}),args:['--disk-cache-size=1048576','--disable-gpu-shader-disk-cache']});
const state=commonSnapshot({moving:false}),ship=state.ships[0];state.time=120;state.crew.forEach(a=>{a.moving=false;a.stationId=null;});
state.map.islands=[terrainBody(icePlacement({id:'pixel-review-ice',model:'iceberg-1',sizeM:50,x:ship.x+5,y:ship.y+24,heading:.42}))];state.icebergs=[];
const checks=[],errors=[];
try{
 for(const variant of reference?['before','after']:['after']){
  const page=await browser.newPage({viewport:{width:1920,height:960},deviceScaleFactor:Number(process.env.PIXEL_DPR??1)});page.setDefaultTimeout(60000);page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  try{
   if(variant==='before')await page.route('**/*.mjs',async route=>{
    const path=new URL(route.request().url()).pathname;
    const entry=[['/src/','naval/src/'],['/fishing/','fishing/']].find(([prefix])=>path.startsWith(prefix));
    if(entry){try{return route.fulfill({contentType:'text/javascript',body:await readFile(resolve(reference,'mods/tibia-pirates',entry[1]+path.slice(entry[0].length)))});}catch(e){if(e.code!=='ENOENT')throw e;}}
    return route.continue();
   });
   await page.route('**/__pixels',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><style>html,body{margin:0;overflow:hidden}canvas{width:100vw;height:100vh}</style><canvas></canvas>'}));await page.goto(`http://127.0.0.1:${address.port}/__pixels`);
   await page.evaluate(async state=>{
    const {loadShipModels}=await import('/src/renderer.mjs'),{MythicMarineRenderer}=await import('/src/mythic-renderer.mjs'),{loadHeroAppearances}=await import('/src/hero-appearance.mjs');
    const outfits=await loadHeroAppearances({enemies:true});outfits.preview(document.createElement('canvas').getContext('2d'),{heroId:'corsair'},128,128);
    const models=await loadShipModels(),creatures=await fetch('/fishing/assets/creatures.json').then(r=>r.json());
    const r=window.pixelReview=new MythicMarineRenderer(document.querySelector('canvas'),models,creatures,{outfitPainter:outfits});await r.water.ready;await r.loadEquipment();r.walker.sample=()=>null;
    r.configurePresentation({quality:'high',adaptive:false});r.update(state,state.crew[0].id,10000);r.snapshots.sample=()=>({state,before:state,alpha:1});r.camera.zoom=r.zoom=1;
    window.pixelSettle=async()=>{for(let i=0;i<180;i++){await new Promise(requestAnimationFrame);r.frame(10000,1/60);if(i>15&&!r.painter.busy&&!r.painter.pending.size&&r.waterBodies.frames.size)return;}throw Error('Pixel surface worker did not settle');};
   },state);
   for(const pixels of variant==='before'?[1]:[1,2,4]){
    const data=await page.evaluate(async pixels=>{const r=pixelReview;r.configurePresentation({waterPixelSize:pixels});await pixelSettle();
     const body=r.waterInstances.get('island:pixel-review-ice'),frame=r.waterBodies.frames.get(r.waterBodies.latest.get(body.id)),density=frame.surface.rasterDensity??1;
     const actual=[...r.waterBodies.tiles.values()].filter(t=>t.body.id===body.id).map(t=>t.crop.width*t.body.scale/t.width);
     return {pixels,density,source:{width:frame.width,height:frame.height},nativePixelSize:body.scale/density,maximum:r.unit*r.camera.zoom*4.2/32,atlasPixelSizes:actual,waterSize:{width:r.water.ocean.accelerator.canvas.width,height:r.water.ocean.accelerator.canvas.height},water:r.waterBodies.stats()};
    },pixels);
    if(variant==='after'){assert.ok(data.nativePixelSize<=data.maximum+1e-6);assert.ok(data.atlasPixelSizes.every(s=>s<=data.maximum+1e-6));assert.equal(data.density,5);}
    await page.screenshot({path:resolve(output,`${variant}-water-${pixels}.png`)});checks.push({variant,...data});console.log(JSON.stringify(checks.at(-1)));
   }
   if(variant==='after'){
    const waterOnly=await page.evaluate(async()=>{
     const r=pixelReview,s=r.viewState,view={width:r.width,height:r.height,unit:r.unit,camera:r.camera,time:s.time,current:r.viewShips[0].current,oceanEffects:s.oceanEffects},runs=[];
     for(const pixels of [1,2,4,4,2,1]){
      const ms=[];for(let i=0;i<23;i++){await new Promise(requestAnimationFrame);const start=performance.now();r.water.paint(r.ctx,view,.5,pixels);r.water.ocean.accelerator.gl.finish();r.ctx.getImageData(0,0,1,1);if(i>=3)ms.push(performance.now()-start);}
      runs.push({pixels,ms});
     }return runs;
    });checks.push({waterOnly,method:'Water pass only; balanced order; includes diagnostic gl.finish and one-pixel Canvas readback, absent from production'});
    const isolated=await page.evaluate(async()=>{
     const r=pixelReview,paint=r.water.paint;r.water.paint=ctx=>{ctx.fillStyle='#183241';ctx.fillRect(0,0,r.width,r.height);};
     r.configurePresentation({waterPixelSize:1});await pixelSettle();const a=r.ctx.getImageData(0,0,r.canvas.width,r.canvas.height).data;
     r.configurePresentation({waterPixelSize:4});await pixelSettle();const b=r.ctx.getImageData(0,0,r.canvas.width,r.canvas.height).data;
     let changed=0;for(let i=0;i<a.length;i++)if(a[i]!==b[i])changed++;r.water.paint=paint;return {changedChannels:changed};
    });assert.equal(isolated.changedChannels,0,'water-only resolution cannot pixelate boat/crew/model rendering');checks.push({objectsIndependent:isolated});
    await page.evaluate(async()=>{const r=pixelReview,old=r.waterBodies,{WaterBodyRenderer}=await import('/src/water-body-renderer.mjs');old.dispose();r.waterBodies=new WaterBodyRenderer({useGPU:false});r.configurePresentation({waterPixelSize:2});await pixelSettle();});
    await page.screenshot({path:resolve(output,'after-cpu-water-bodies.png')});
    const fallback=await page.evaluate(()=>{const r=pixelReview,b=r.waterInstances.get('island:pixel-review-ice'),f=r.waterBodies.frames.get(r.waterBodies.latest.get(b.id));return {gpu:r.waterBodies.stats().gpu,density:f.surface.rasterDensity,pixelSize:b.scale/f.surface.rasterDensity,maximum:b.maxPixelSize,above:r.waterBodies.hasAbove(b)};});assert.equal(fallback.gpu,false);assert.equal(fallback.density,5);assert.ok(fallback.pixelSize<=fallback.maximum);assert.ok(fallback.above);checks.push({fallback});
   }
   await page.evaluate(()=>pixelReview.dispose());
  }finally{await page.close();}
 }
 assert.deepEqual(errors,[]);
}finally{await browser.close();await app.close();await writeFile(resolve(output,'report.json'),JSON.stringify({checks,errors},null,2));}
