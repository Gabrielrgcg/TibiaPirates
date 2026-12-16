import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createShipWarsServer} from '../server.mjs';

const reference=process.env.RENDER_REFERENCE_DIR;
assert.ok(reference,'RENDER_REFERENCE_DIR must identify the repository-shaped source snapshot to compare');
const output=resolve(process.argv[2]??'build/test-results/frame-geometry');await mkdir(output,{recursive:true});
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE).href:'playwright');
const app=createShipWarsServer(),address=await app.listen(0,'127.0.0.1');
let browser;
const errors=[],checks=[];
try{
 browser=await chromium.launch({headless:true,...(process.env.BROWSER_EXECUTABLE?{executablePath:process.env.BROWSER_EXECUTABLE}:{}),args:['--disk-cache-size=1048576','--disable-gpu-shader-disk-cache']});
 const page=await browser.newPage({viewport:{width:1360,height:480}});page.setDefaultTimeout(60000);
 page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
 await page.route('**/__reference/**',async route=>{
  const path=decodeURIComponent(new URL(route.request().url()).pathname.slice('/__reference/'.length));
  const root=resolve('mods/tibia-pirates/naval'),current=resolve(root,path);
  assert.ok(current.startsWith(root+sep));
  let body;try{body=await readFile(resolve(reference,'mods/tibia-pirates/naval',path));}catch(e){if(e.code!=='ENOENT')throw e;body=await readFile(current);}
  const contentType={'.mjs':'text/javascript','.js':'text/javascript','.json':'application/json','.png':'image/png'}[extname(path)]??'application/octet-stream';
  await route.fulfill({contentType,body});
 });
 await page.route('**/__geometry',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><style>body{margin:0;display:flex;background:#183241}canvas{width:680px;height:480px}</style><canvas id="before"></canvas><canvas id="after"></canvas>'}));
 await page.goto(`http://127.0.0.1:${address.port}/__geometry`);
 await page.evaluate(async()=>{
  window.geometryReview=[];
  for(const prefix of ['/__reference','']){
   const {ShipWarsRenderer,loadShipModels}=await import(prefix+'/src/renderer.mjs'),{createCaravelBlueprint,ShipWarsMatch}=await import(prefix+'/src/simulation.mjs');
   const {deckHeightIndex}=await import(prefix+'/src/deck-geometry.mjs'),{WaterSurface}=await import(prefix+'/src/water-surface.mjs');
   const {SEA_STATES,OCEAN_EFFECTS}=await import(prefix+'/src/ocean-effects.mjs');
   const canvas=document.querySelector(prefix?'#before':'#after'),ctx=canvas.getContext('2d');
   const water=new WaterSurface({useWorker:false});await water.ready;
   const renderer=new ShipWarsRenderer(canvas,await loadShipModels(new URL(prefix+'/assets/models.json',location.href)),{useWorker:false,outfitPainter:{draw(){}}});await renderer.water.ready;
   renderer.water.paint=ctx=>{ctx.fillStyle='#183241';ctx.fillRect(0,0,680,480);};
   const world=new ShipWarsMatch({bots:false}),actor=world.join('wall-pixels');
   geometryReview.push({ShipWarsRenderer,createCaravelBlueprint,deckHeightIndex,water,canvas,ctx,SEA_STATES,OCEAN_EFFECTS,renderer,world,actor});
  }
 });
 const cases=[];
 for(const dpr of [1,1.5])for(const heading of [0,.420001,1.57079632679,2.3,4.5])cases.push({kind:'deck',dpr,heading,hole:heading===2.3,scale:heading===4.5?.71:1,sink:.137});
 for(const dpr of [1,1.5])for(const heading of [0,.420001,1.57079632679,2.3,4.5])cases.push({kind:'walls',dpr,heading,damaged:heading===2.3});
 for(const dpr of [1,1.5])cases.push({kind:'equipment',dpr});
 for(const dpr of [1,1.5])for(const heading of [0,.420001,1.57079632679,2.3,4.5])cases.push({kind:'water-masks',dpr,heading,ungrouped:process.env.GEOMETRY_UNGROUPED==='1',fullMask:process.env.GEOMETRY_FULL_MASK==='1'});
 for(const dpr of [1,1.5])cases.push({kind:'water-masks',dpr,heading:.420001,disjointRun:true});
 for(const fallback of [false,true])for(const time of [3.999,4,7.999,8.001])cases.push({kind:'ocean',fallback,time,dpr:1,vortex:true});
 cases.push({kind:'ocean',time:12,dpr:1.5,vortex:false},{kind:'ocean',time:12.01,dpr:1.5,vortex:false,calm:true});
 for(const scenario of cases.filter(c=>!process.env.GEOMETRY_KINDS||process.env.GEOMETRY_KINDS.split(',').includes(c.kind))){
  if(scenario.kind==='equipment')await page.evaluate(async()=>{for(const r of geometryReview){
   if(!r.renderer.equipment)await r.renderer.loadEquipment();
   const equipment=r.renderer.equipment;
   for(const name of ['pirate-heavy-mortar','pirate-mortar-cannonball'])if(!equipment.assets.has(name))await equipment.prepare(name);
  }});
  const result=await page.evaluate(scenario=>{
   for(const r of geometryReview){
    const {canvas,ctx}=r;canvas.width=680*scenario.dpr;canvas.height=480*scenario.dpr;
    const calls={save:0,restore:0,clip:0},methods={};for(const name of Object.keys(calls)){methods[name]=ctx[name];ctx[name]=function(...args){calls[name]++;return methods[name].apply(this,args);};}
    ctx.setTransform(scenario.dpr,0,0,scenario.dpr,0,0);ctx.clearRect(0,0,680,480);
    const camera={x:367.13,y:253.27,zoom:.93,offsetY:-18};
    if(scenario.kind==='deck'){
     const ship={id:'test',x:367.27,y:253.19,heading:scenario.heading,visualScale:scenario.scale,visualSink:scenario.sink};
     if(scenario.hole)ship.deckHoles=[{x:0,y:0}];
     const parts=r.createCaravelBlueprint(ship),view={ctx,width:680,height:480,unit:26,camera,blueprints:new Map([['test',{parts,deckHeights:r.deckHeightIndex(parts)}]])};
     view.project=(...p)=>r.ShipWarsRenderer.prototype.project.apply(view,p);
     const depth=p=>{const c=Math.cos(ship.heading),s=Math.sin(ship.heading);return view.project(ship.x+p.x*c-p.y*s,ship.y+p.x*s+p.y*c).y;};
     const deck=parts.filter(p=>p.kind==='deck').sort((a,b)=>a.z-b.z||depth(a)-depth(b));
     for(const p of deck)r.ShipWarsRenderer.prototype.drawDeck.call(view,ship,p,1);
    }else if(scenario.kind==='walls'){
     const ship=r.world.ships[0];ship.heading=scenario.heading;ship.x+=.13;ship.y-=.17;
     const wall=ship.components.find(c=>c.model==='caravel-side');
     wall.destroyed=scenario.damaged;wall.hp=scenario.damaged?0:wall.maxHp;ship.damageRevision++;
     const state=r.world.snapshot();state.oceanEffects={waves:[],vortex:null};
     const renderer=r.renderer;renderer.presentation.pixelRatio=()=>scenario.dpr;renderer.resize();renderer.cameraReady=false;
     renderer.update(state,r.actor.id,1000);renderer.snapshots.sample=()=>({state,before:state,alpha:1});
     renderer.frame(1000,1/60);
    }else if(scenario.kind==='equipment'){
     ctx.fillStyle='#183241';ctx.fillRect(0,0,680,480);
     const equipment=r.renderer.equipment;equipment.images.clear();equipment.frameImages?.clear();
     const requests=[{name:'pirate-heavy-mortar',heading:.231,pitch:.1},{name:'pirate-heavy-mortar',heading:.232,pitch:.1},{name:'pirate-heavy-mortar',heading:1.27,pitch:.45},{name:'pirate-mortar-cannonball',heading:.72,pitch:0}];
     const read=equipment.renderer.readRenderTargetPixels.bind(equipment.renderer);r.equipmentReads=0;equipment.renderer.readRenderTargetPixels=(...args)=>{r.equipmentReads++;return read(...args);};
     try{equipment.prepareP45?.(requests);for(const [i,q]of requests.entries())equipment.draw(ctx,q.name,q.heading,q.pitch,120+i*145,360,.95);}finally{equipment.renderer.readRenderTargetPixels=read;}
    }else if(scenario.kind==='water-masks'){
     ctx.fillStyle='#183241';ctx.fillRect(0,0,680,480);
     const view=r.renderer;Object.assign(view,{ctx,width:680,height:480,unit:26,camera,waterMasksReady:false});
     view.seaLevelAt=p=>Math.sin(p.x*.2)*.13+Math.cos(p.y*.4)*.07;
     view.viewShips=r.world.ships.map((ship,i)=>({...ship,x:367+i*5,y:253+i*4,heading:scenario.heading+i*.2,heave:.137,deckHoles:[{x:0,y:0},{x:3,y:1}]}));
     if(scenario.fullMask&&view.prepareWaterMasks){view.prepareWaterMasks();const selection=view.waterMasks.selection.bind(view.waterMasks);view.waterMasks.selection=depth=>selection(depth,null);}
     const items=[];
     for(const [i,x,y,scale,age]of [[0,365,258,1,.3],[1,369,250,3,.05],[2,370,254,1,.8],[3,366,252,2,.4],[4,354,256,3,.6]]){
      const effect={id:i,seed:i+1,x,y,z:0,scale,age,life:1.6,direction:.7};items.push({depth:1,waterEffect:effect,draw:()=>view.drawSplash(effect)});
      if(i===2||i===4)items.push({depth:1,draw:()=>{ctx.fillStyle='rgba(255,90,40,.27)';ctx.fillRect(300+i*3,195,20,35);}});
     }
     if(scenario.disjointRun){
      items.length=0;
      // Choose identical placements with the current geometric probe even for older reference APIs.
      const probe=geometryReview.at(-1).renderer;
      Object.assign(probe,{width:680,height:480,unit:26,camera,viewShips:view.viewShips,seaLevelAt:view.seaLevelAt,waterMasksReady:false});
      for(let y=30;y<400&&items.length<4;y+=50)for(let x=30;x<650&&items.length<4;x+=50){
       const p=probe.unproject(x,y),effect={id:items.length,seed:items.length+1,...p,z:0,scale:.35,age:.3,life:1.6,direction:.7};
       const bounds=probe.prepareSplash(effect).bounds;
       if(probe.waterMaskFor(effect,bounds)||!probe.waterMaskFor(effect))continue;
       items.push({depth:1,waterEffect:effect,draw:()=>view.drawSplash(effect)});
      }
      if(items.length!==4)throw Error('Disjoint splash fixture did not find four visible water placements');
     }
     if(view.drawItems&&!scenario.ungrouped)view.drawItems(items);else for(const item of items)item.draw();
     // Repeated calls retain holes; changed water/heave/heading must refresh next frame.
     view.waterMasksReady=false;view.viewShips[0].heading+=.011;view.viewShips[0].deckHoles.push({x:-2,y:1});
     ctx.save();view.clipAboveWaterHulls();ctx.fillStyle='rgba(40,120,255,.2)';ctx.fillRect(0,0,680,480);ctx.restore();
    }else{
     if(scenario.fallback&&r.water.ocean?.accelerator)r.water.ocean.accelerator.program=null;
     const vortex=scenario.vortex?{...r.OCEAN_EFFECTS.vortex,x:367,y:253}:null;
     const effects={waves:scenario.calm?[]:r.SEA_STATES.storm.waves,vortex,weather:{darkness:.32,foam:2.4}};
     r.water.paint(ctx,{width:680,height:480,unit:26,camera,time:scenario.time,current:{x:.2,y:-.1},oceanEffects:effects});
    }
    r.compositionCalls=calls;for(const [name,method]of Object.entries(methods))ctx[name]=method;
   }
   const [a,b]=geometryReview.map(r=>r.ctx.getImageData(0,0,r.canvas.width,r.canvas.height).data);
   let changed=0,max=0,alphaMax=0,premultipliedMax=0,sum=0;
   for(let i=0;i<a.length;i+=4){let different=false;for(let k=0;k<4;k++){const d=Math.abs(a[i+k]-b[i+k]);max=Math.max(max,d);sum+=d;if(k===3)alphaMax=Math.max(alphaMax,d);else premultipliedMax=Math.max(premultipliedMax,Math.abs(a[i+k]*a[i+3]/255-b[i+k]*b[i+3]/255));different||=d!==0;}if(different)changed++;}
   const extra={};
   if(scenario.kind==='water-masks')extra.compositionCalls=geometryReview.map(r=>r.compositionCalls);
   if(scenario.kind==='equipment'){
    extra.readbacks=geometryReview.map(r=>r.equipmentReads);let alpha=0,rgb=0;
    extra.expectedReadbacks=geometryReview.map(r=>typeof r.renderer.equipment.prepareP45==='function'?1:3);
    const [before,after]=geometryReview.map(r=>[...r.renderer.equipment.images.values()].map(c=>c.getContext('2d').getImageData(0,0,128,128).data));
    for(let n=0;n<before.length;n++)for(let i=0;i<before[n].length;i++){const diff=Math.abs(before[n][i]-after[n][i]);if(i%4===3)alpha=Math.max(alpha,diff);else rgb=Math.max(rgb,diff);}
    extra.nativeTileAlphaDifference=alpha;extra.nativeTileRGBDifference=rgb;
   }
   if(scenario.kind==='walls'){
    let error=0;for(const x of [80,230,340,470,600])for(const y of [100,240,380]){const [p,q]=geometryReview.map(r=>r.renderer.aimAt(x,y));for(const key of ['x','y','z'])error=Math.max(error,Math.abs(p[key]-q[key]));}extra.aimCoordinateError=error;
   }
   return {changedPixels:changed,pixels:a.length/4,maxChannelDifference:max,maxAlphaDifference:alphaMax,maxPremultipliedDifference:premultipliedMax,meanChannelDifference:sum/a.length,...extra};
  },scenario);
  checks.push({scenario,...result});console.log(JSON.stringify(checks.at(-1)));
  await page.screenshot({path:resolve(output,`${checks.length}-${scenario.kind}.png`)});
 }
 await page.evaluate(()=>geometryReview.forEach(r=>{r.water.dispose();r.renderer.dispose();}));
 assert.deepEqual(errors,[]);
 assert.ok(checks.length>0,'the selected geometry kinds must run at least one comparison');
 assert.ok(checks.filter(c=>c.scenario.kind==='ocean').every(c=>c.changedPixels===0),'ocean pixels must remain byte-identical');
 assert.ok(checks.filter(c=>!['water-masks','equipment'].includes(c.scenario.kind)).every(c=>c.changedPixels===0),'deck, walls and ocean pixels must remain byte-identical');
 assert.ok(checks.filter(c=>c.scenario.kind==='water-masks').every(c=>c.maxAlphaDifference===0&&c.maxChannelDifference<=1&&c.changedPixels<=2),'water masks must retain coverage; at most two pixels may differ by one RGB level from local-clip GPU rounding');
 assert.ok(checks.filter(c=>c.scenario.kind==='equipment').every(c=>c.maxAlphaDifference===0&&c.maxChannelDifference<=1&&c.nativeTileAlphaDifference===0&&c.nativeTileRGBDifference<=1&&c.readbacks[0]===c.expectedReadbacks[0]&&c.readbacks[1]===1),'equipment must retain native coverage/color and each renderer must use its expected batched/direct readback count');
 assert.ok(checks.filter(c=>c.scenario.kind==='walls').every(c=>c.aimCoordinateError<1e-9),'prepared picking must retain reference world coordinates');
}finally{
 await writeFile(resolve(output,'report.json'),JSON.stringify({checks,errors},null,2));
 await browser?.close();await app.close();
}
