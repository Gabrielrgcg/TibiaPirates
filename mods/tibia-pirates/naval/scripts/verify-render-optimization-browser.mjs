import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createShipWarsServer} from '../server.mjs';
import {createFishingServer} from '../../fishing/server.mjs';
import {createPerformanceScenario,percentiles} from './performance-scenarios.mjs';
import {krakenReviewExpedition} from '../../fishing/scripts/preview-kraken-encounter.mjs';
import {waterSplash} from '../src/water-splash.mjs';

const {chromium}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE).href:'playwright');
const output=resolve(process.argv[2]??'build/test-results/render-optimization');await mkdir(output,{recursive:true});
const reference=process.env.RENDER_REFERENCE_DIR&&resolve(process.env.RENDER_REFERENCE_DIR),samples=Number(process.env.CAMERA_SAMPLES??60),warmup=Number(process.env.CAMERA_WARMUP??30);
const fixture=createPerformanceScenario('combat-3');fixture.prepare();
const base=fixture.world.snapshot(),selected=fixture.players[0].id,own=base.ships[0];
base.time=120;base.oceanEffects.vortex=null;
base.projectiles.forEach((s,i)=>{if(i<40)Object.assign(s,{x:own.x+(i%8-4)*2,y:own.y+Math.floor(i/8)*2,z:2,vx:4,vy:0,vz:0});});
base.crew.forEach(a=>{a.moving=true;});
base.effects=Array.from({length:24},(_,i)=>({...waterSplash({x:i<8?own.x+i-4:-10000,y:i<8?own.y+7:-10000,z:0},{vz:-8},i+1),id:'splash-'+i,age:.25}));
const sink=structuredClone(base);Object.assign(sink.ships[1],{phase:'sinking',sinking:2,loss:{impact:{x:3,y:1},velocity:{x:.1,y:.1},seabed:-8}});
const vortex=structuredClone(base);vortex.oceanEffects.vortex={x:own.x,y:own.y,radius:100,core:9,pull:4,swirl:6,depth:4};
const expedition=krakenReviewExpedition(),fisher=expedition.join('frozen-review',{heroId:'adventurer'});expedition.start();
const kraken=expedition.snapshot();kraken.time=120;kraken.oceanEffects={...base.oceanEffects,waves:[],vortex:null,weather:{darkness:0,foam:0}};
const cases=[{id:'combat',state:base,selected,sky:'day'},{id:'night-storm',state:base,selected,sky:'night'},{id:'sinking',state:sink,selected,sky:'day'},{id:'kraken',state:kraken,selected:fisher.id,sky:'day'},{id:'vortex',state:vortex,selected,sky:'day'}].filter(c=>!process.env.CAMERA_SCENES||process.env.CAMERA_SCENES.split(',').includes(c.id));
const browser=await chromium.launch({headless:true,...(process.env.BROWSER_EXECUTABLE?{executablePath:process.env.BROWSER_EXECUTABLE}:{}),args:['--disk-cache-size=1048576','--disable-gpu-shader-disk-cache']});
const results=[],errors=[];
try{
 for(const game of (process.env.CAMERA_GAMES??'ship-wars,fishing').split(',')){
  const fishing=game==='fishing',app=fishing?createFishingServer({development:true,experimentalCameras:true,dataPath:':memory:'}):createShipWarsServer();
  const address=await app.listen(0,'127.0.0.1');
  try{
   for(const dpr of (process.env.CAMERA_DPRS??'1,1.5').split(',').map(Number))for(const variant of reference?['before','after']:['after']){
    const page=await browser.newPage({viewport:{width:Number(process.env.CAMERA_WIDTH??1100),height:Number(process.env.CAMERA_HEIGHT??800)},deviceScaleFactor:dpr});page.setDefaultTimeout(90000);
    page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
    try{
     if(variant==='before')await page.route('**/*.mjs',async route=>{
      const path=new URL(route.request().url()).pathname;
      const roots=[['/modules/ship-wars/','naval/'],['/modules/naval/','naval/'],['/modules/fishing/','fishing/'],['/fishing/','fishing/'],['/src/','naval/src/']];
      const entry=roots.find(([prefix])=>path.startsWith(prefix));
      if(entry){try{const body=await readFile(resolve(reference,'mods/tibia-pirates',entry[1]+path.slice(entry[0].length)));return route.fulfill({contentType:'text/javascript',body});}catch(error){if(error.code!=='ENOENT')throw error;}}
      return route.continue();
     });
     await page.route('**/__render_optimization',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><style>html,body{margin:0;overflow:hidden}canvas{width:100vw;height:100vh}.dw-perspective{position:fixed;inset:0;pointer-events:none}</style><canvas></canvas>'}));
     await page.goto(`http://127.0.0.1:${address.port}/__render_optimization`);
     await page.evaluate(async fishing=>{
      const root=fishing?'/modules/naval':'';
      const {loadShipModels}=await import(root+'/src/renderer.mjs'),{loadHeroAppearances}=await import(root+'/src/hero-appearance.mjs');
      const Renderer=fishing?(await import('/modules/fishing/src/renderer.mjs')).FishingRenderer:(await import('/src/mythic-renderer.mjs')).MythicMarineRenderer;
      const models=await loadShipModels(new URL(root+'/assets/models.json',location.href)),creatures=await fetch(fishing?'/modules/fishing/assets/creatures.json':'/fishing/assets/creatures.json').then(r=>r.json());
      const outfits=await loadHeroAppearances({enemies:!fishing});
      // Match normal hero selection: a preview exists before the shader warmup, including in reference code.
      outfits.preview(document.createElement('canvas').getContext('2d'),{heroId:'adventurer'},128,128);
      const r=window.renderReview=new Renderer(document.querySelector('canvas'),models,creatures,{outfitPainter:outfits});
      await r.loadEquipment();await r.enableCameras(message=>{throw Error(message);});r.walker.sample=()=>null;
      r.reviewCounters={reads:0,bytes:0,splashes:0,shots:0};
      for(const renderer of [r.outfitPainter.renderer,r.perspective.renderer]){const read=renderer.readRenderTargetPixels;renderer.readRenderTargetPixels=function(target,x,y,w,h,...rest){r.reviewCounters.reads++;r.reviewCounters.bytes+=w*h*4;return read.call(this,target,x,y,w,h,...rest);};}
      for(const [method,key]of [['drawSplash','splashes'],['drawProjectile','shots']]){const draw=r[method];r[method]=function(...args){r.reviewCounters[key]++;return draw.apply(this,args);};}
     },fishing);
     for(const scenario of cases)for(const mode of (process.env.CAMERA_MODES??'p45,third').split(',')){
      const profiler=process.env.CAMERA_PROFILE?await page.context().newCDPSession(page):null;
      if(profiler){await profiler.send('Profiler.enable');await profiler.send('Profiler.start');}
      const report=await page.evaluate(async({scenario,mode,samples,warmup,turnRate})=>{
       const r=window.renderReview,state=structuredClone(scenario.state),baseTime=state.time;
       const headings=state.ships.map(s=>s.heading),rasterTimes=[],onRaster=r.painter.onRaster;
       r.painter.onRaster=(ms,job)=>{onRaster?.(ms,job);rasterTimes.push({kind:job.kind,ms});};
       r.update(state,scenario.selected,10000);r.snapshots.sample=()=>({state,before:state,alpha:1});r.skyMode=scenario.sky;
       r.cameraController.select(mode,0);r.cameraReady=false;
       const cpu=[],intervals=[],counters=[],rasterStart=r.painter.renders;let previous;
       for(let i=0;i<warmup+samples;i++){
        const real=await new Promise(requestAnimationFrame);state.time=baseTime+i/60;
        if(turnRate)state.ships.forEach((ship,n)=>{ship.heading=headings[n]+turnRate*i/60;});
        if(i===warmup)rasterTimes.length=0;
        for(const key of Object.keys(r.reviewCounters))r.reviewCounters[key]=0;
        r.frame(10000+i*1000/60,1/60);
        if(i>=warmup){cpu.push(r.frameMs);if(previous!==undefined)intervals.push(real-previous);counters.push({...r.reviewCounters});}previous=real;
       }
       const work=r.renderStats?.(),stats=r.perspective.stats();
       r.painter.onRaster=onRaster;
       const walls=new Set([...r.blueprints.values()].flatMap(a=>a.objects.filter(p=>p.structural).map(p=>p.kind)));
       if(r.cameraFailed)throw Error(r.failureReason??'graphics fallback');
       return {cpu,intervals,counters,work,stats,wallRasterMs:rasterTimes.filter(j=>walls.has(j.kind)).map(j=>j.ms),rasters:r.painter.renders-rasterStart,crew:state.crew.length,ships:state.ships.length,turnRate};
      },{scenario,mode,samples,warmup,turnRate:Number(process.env.CAMERA_SHIP_TURN_RATE??0)});
      if(profiler){const {profile}=await profiler.send('Profiler.stop');await writeFile(resolve(output,`${game}-${dpr}-${variant}-${scenario.id}-${mode}.cpuprofile`),JSON.stringify(profile));await profiler.detach();}
      assert.ok(report.cpu.length===samples);const {cpu,intervals,counters,wallRasterMs,...detail}=report;
      const average=key=>counters.reduce((sum,c)=>sum+c[key],0)/samples;
      const result={game,dpr,variant,scene:scenario.id,mode,frameCpuMs:percentiles(cpu),displayIntervalMs:percentiles(intervals),wallRasterJobs:wallRasterMs.length,wallRasterCpuMs:wallRasterMs.length?percentiles(wallRasterMs):null,average:{readbacks:average('reads'),readbackBytes:average('bytes'),splashDraws:average('splashes'),projectileDraws:average('shots')},...detail};
      results.push(result);console.log(JSON.stringify(result));
      await page.screenshot({path:resolve(output,`${game}-${dpr}-${variant}-${scenario.id}-${mode}.jpg`),type:'jpeg',quality:78});
     }
     await page.evaluate(()=>window.renderReview.dispose());
    }finally{await page.close();}
   }
  }finally{await app.close();}
 }
 assert.deepEqual(errors,[]);
}finally{await writeFile(resolve(output,'results.json'),JSON.stringify({node:process.version,browser:browser.version(),samples,warmup,results,errors},null,2));await browser.close();}
