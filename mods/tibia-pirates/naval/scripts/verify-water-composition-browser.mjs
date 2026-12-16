import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve,sep,extname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createShipWarsServer} from '../server.mjs';

const reference=process.env.RENDER_REFERENCE_DIR;assert.ok(reference,'RENDER_REFERENCE_DIR must preserve the pre-change runtime');
const output=resolve(process.argv[2]??'build/test-results/water-composition');await mkdir(output,{recursive:true});
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE).href:'playwright');
const app=createShipWarsServer(),address=await app.listen(0,'127.0.0.1');let browser;const errors=[],checks=[];
try{
 browser=await chromium.launch({headless:true,...(process.env.BROWSER_EXECUTABLE?{executablePath:process.env.BROWSER_EXECUTABLE}:{}),args:['--disk-cache-size=1048576','--disable-gpu-shader-disk-cache']});
 const page=await browser.newPage({viewport:{width:1024,height:480}});page.setDefaultTimeout(60000);page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/__reference/**',async route=>{
  const path=decodeURIComponent(new URL(route.request().url()).pathname.slice('/__reference/'.length)),root=resolve('mods/tibia-pirates/naval');assert.ok(resolve(root,path).startsWith(root+sep));
  let body;try{body=await readFile(resolve(reference,'mods/tibia-pirates/naval',path));}catch(e){if(e.code!=='ENOENT')throw e;body=await readFile(resolve(root,path));}
  await route.fulfill({contentType:{'.json':'application/json','.png':'image/png'}[extname(path)]??'text/javascript',body});
 });
 await page.route('**/__composition',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><style>body{margin:0;background:#183241;display:flex}canvas{width:512px;height:480px}</style><canvas></canvas><canvas></canvas>'}));
 await page.goto(`http://127.0.0.1:${address.port}/__composition`);
 const result=await page.evaluate(async()=>{
  const {WaterBodyRenderer:Before}=await import('/__reference/src/water-body-renderer.mjs'),{WaterBodyRenderer:After}=await import('/src/water-body-renderer.mjs');
  const {compileSurfaceModel,renderSurfaceModel}=await import('/src/surface-compat.mjs'),{sampledSurface}=await import('/src/surface-sampling.mjs'),{floatingIceModels}=await import('/src/iceberg-models.mjs'),{navalOutlineRaster}=await import('/src/naval-outline.mjs');
  const compiled=sampledSurface(compileSurfaceModel(floatingIceModels['iceberg-1']),{density:5,left:350,top:400,width:760,height:620}),raster=renderSurfaceModel(compiled,37.13),outlined=navalOutlineRaster(raster,compiled);
  const frame={key:'fixture',width:raster.width,height:raster.height,pixels:outlined.pixels,surface:{...outlined.surface,rasterDensity:5},slots:['ice']};
  window.waterCompositionFrame=frame;
  const canvases=[...document.querySelectorAll('canvas')],cases=[],seed=document.createElement('canvas');seed.width=seed.height=1;
  const seedGL=seed.getContext('webgl');seedGL.clearColor(.1,.2,.3,1);seedGL.clear(seedGL.COLOR_BUFFER_BIT);
  const glints=document.createElement('canvas');glints.width=glints.height=64;const g=glints.getContext('2d'),gradient=g.createLinearGradient(0,0,64,64);gradient.addColorStop(0,'rgba(30,110,190,.3)');gradient.addColorStop(1,'rgba(230,250,210,.7)');g.fillStyle=gradient;g.fillRect(0,0,64,64);
  const reflection={key:'reflection',canvas:glints,x:-500,y:-500,width:2000,height:2000};
  function diff(a,b){let changed=0,max=0;for(let i=0;i<a.length;i+=4){let d=false;for(let c=0;c<4;c++){const n=Math.abs(a[i+c]-b[i+c]);max=Math.max(max,n);d||=n!==0;}changed+=d;}return {changed,max};}
  for(const dpr of [1,1.5])for(const gpu of [true,false]){
   const renderers=[new Before({useGPU:gpu}),new After({useGPU:gpu})];for(const r of renderers)r.capture(frame.key,frame);
   try{
    for(const [x,y]of [[256,260],[-500,260],[900,260],[256,-500],[256,900],[-600,-400]])for(const scale of [3.7,14.77]){
     const body={id:'ice',x,y,z:.12,scale,worldScale:.8,opacity:.83,plane:{height:.04,dx:.003,dy:-.001},maxPixelSize:3.4125};
     const pixels=[];
     for(const [i,r]of renderers.entries()){
      const canvas=canvases[i];canvas.width=512*dpr;canvas.height=480*dpr;const ctx=canvas.getContext('2d');ctx.setTransform(dpr,0,0,dpr,0,0);ctx.drawImage(seed,0,0,512,480);ctx.fillStyle='#183241';ctx.fillRect(0,0,512,480);
      r.viewport={width:512,height:480};r.prepare([body],reflection,120);r.draw(ctx,body,'under');ctx.fillStyle='rgba(251,53,74,.37)';ctx.fillRect(220,180,100,130);r.draw(ctx,body,'above');pixels.push(ctx.getImageData(0,0,canvas.width,canvas.height).data);
     }
     const difference=diff(...pixels);cases.push({dpr,gpu,x,y,scale,...difference,water:renderers[1].stats()});
    }
    if(gpu){
     for(const r of renderers)r.gpu.gl.getExtension('WEBGL_lose_context').loseContext();await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame);
     const pixels=[],body={id:'ice',x:256,y:260,z:.12,scale:14.77,worldScale:.8,opacity:.83,plane:{height:.04,dx:.003,dy:-.001},maxPixelSize:3.4125};
     for(const [i,r]of renderers.entries()){
      if(r.gpu)throw Error('Water graphics-loss fallback did not activate');const canvas=canvases[i],ctx=canvas.getContext('2d');ctx.fillStyle='#183241';ctx.fillRect(0,0,512,480);r.prepare([body],reflection,121);r.draw(ctx,body,'under');r.draw(ctx,body,'above');pixels.push(ctx.getImageData(0,0,canvas.width,canvas.height).data);
     }cases.push({dpr,graphicsLoss:true,...diff(...pixels),water:renderers[1].stats()});
    }
   }finally{for(const r of renderers)r.dispose();}
  }
  return cases;
 });checks.push(...result);await page.screenshot({path:resolve(output,'atlas.png')});
 const maskPrototype=await page.evaluate(async()=>{
  const {ShipWarsRenderer}=await import('/src/renderer.mjs'),{WaterHullMasks}=await import('/src/water-hull-masks.mjs');
  const canvases=[...document.querySelectorAll('canvas')],cases=[];
  for(const dpr of [1,1.5])for(const revision of [0,1]){
   const pixels=[],counts=[];
   for(const [index,canvas]of canvases.entries()){
    canvas.width=512*dpr;canvas.height=480*dpr;const ctx=canvas.getContext('2d');ctx.setTransform(dpr,0,0,dpr,0,0);ctx.fillStyle='#183241';ctx.fillRect(0,0,512,480);
    const masks=new WaterHullMasks(),dx=revision*13.17,polygon=(x,y,w,h)=>[{x:x+dx,y},{x:x+w+dx,y:y+.21},{x:x+w+dx,y:y+h},{x:x+dx,y:y+h+.17}];
    masks.begin([{depth:300,hull:polygon(190.13,170.27,110,110),holes:[polygon(220.4,210.3,22,19)]},{depth:430,hull:polygon(340.7,310.2,80,90),holes:revision?[]:[polygon(365,330,12,12)]}],512,480);
    const view=Object.assign(Object.create(ShipWarsRenderer.prototype),{ctx,width:512,height:480,unit:26,camera:{x:367,y:253,zoom:1,offsetY:0},waterMasks:masks,waterMasksReady:true,viewShips:[],worldOverlays:[],splashFrames:new Map()});
    const items=[];
    for(let i=0;i<12;i++){
     const effect={id:i,seed:i+1,x:365+(i%4)*1.3,y:250+(i%3)*1.1,z:0,scale:1.3,age:.15+(i%4)*.17,life:1.6,direction:.7};
     items.push({depth:1,waterEffect:effect,draw:()=>view.drawSplash(effect)});
     if(i%3===2)items.push({depth:1,draw:()=>{ctx.fillStyle='rgba(251,53,74,.37)';ctx.fillRect(220+i*2,180,50,70);}});
    }
    let built=0,runs=0;
    if(!index)view.drawItems(items);
    else{
     const cache=new Map(),layer=document.createElement('canvas');layer.width=canvas.width;layer.height=canvas.height;const target=layer.getContext('2d');
     for(let i=0;i<items.length;i++){
      const effect=items[i].waterEffect,mask=effect&&view.waterMaskFor(effect,view.prepareSplash(effect).bounds);if(!mask){items[i].draw();continue;}
      let end=i;while(items[end+1]?.waterEffect&&view.waterMaskFor(items[end+1].waterEffect,view.prepareSplash(items[end+1].waterEffect).bounds)===mask)end++;
      let image=cache.get(mask);if(!image){image=document.createElement('canvas');image.width=canvas.width;image.height=canvas.height;const m=image.getContext('2d');m.setTransform(dpr,0,0,dpr,0,0);masks.clip(m,mask);m.fillStyle='#fff';m.fillRect(0,0,512,480);cache.set(mask,image);built++;}
      target.resetTransform();target.clearRect(0,0,layer.width,layer.height);target.setTransform(dpr,0,0,dpr,0,0);view.ctx=target;view.activeWaterMask=mask;
      try{for(;i<=end;i++)items[i].draw();i--;}finally{view.ctx=ctx;view.activeWaterMask=null;}
      target.save();target.resetTransform();target.globalAlpha=1;target.globalCompositeOperation='destination-in';target.drawImage(image,0,0);target.restore();ctx.drawImage(layer,0,0,512,480);runs++;
     }
    }
    pixels.push(ctx.getImageData(0,0,canvas.width,canvas.height).data);counts.push({applications:masks.applications,built,runs});
   }
   let changed=0,max=0;for(let i=0;i<pixels[0].length;i+=4){let different=false;for(let c=0;c<4;c++){const d=Math.abs(pixels[0][i+c]-pixels[1][i+c]);max=Math.max(max,d);different||=d!==0;}changed+=different;}
   cases.push({dpr,revision,changed,max,counts});
  }
  return {accepted:cases.every(c=>c.changed===0),cases};
 });await page.screenshot({path:resolve(output,'mask-prototype.png')});
 const completionControl=await page.evaluate(async()=>{
  const {SurfacePainter:Before}=await import('/__reference/src/renderer.mjs'),{SurfacePainter:After}=await import('/src/renderer.mjs');
  const frames=[{width:256,height:256},{width:715,height:600}].map(size=>({...size,pixels:new Uint8ClampedArray(size.width*size.height*4).fill(180),pose:{kind:'chain'},surface:{}})),runs=[];
  for(const variant of ['before','after','after','before']){
   const painter=new (variant==='before'?Before:After)({},false),ms=[];let copies=0,bytes=0;
   try{for(let i=0;i<56;i++){
    const frame=frames[i%2],key='completion-'+i,start=performance.now(),image=painter.store(key,frame);painter.remember('arm:'+i%8,key,'arm-frame','arm-family',image);const elapsed=performance.now()-start;
    if(i>=8){ms.push(elapsed);if(image instanceof HTMLCanvasElement){copies++;bytes+=frame.width*frame.height*4;}}
   }runs.push({variant,ms,copies,bytes,cacheBytes:painter.cacheBytes,fallbacks:painter.fallbacks.size});}finally{painter.dispose();}
  }return runs;
 });
 const atlasTiming=await page.evaluate(async()=>{
  const {WaterBodyRenderer:Before}=await import('/__reference/src/water-body-renderer.mjs'),{WaterBodyRenderer:After}=await import('/src/water-body-renderer.mjs');
  const frame=waterCompositionFrame,renderers=[new Before(),new After()],canvases=[...document.querySelectorAll('canvas')],runs=[];
  const body={id:'ice',x:1056,y:650,z:.12,scale:14.77,worldScale:.8,opacity:.83,plane:{height:.04,dx:.003,dy:-.001},maxPixelSize:3.4125};
  for(const [i,r]of renderers.entries()){r.capture(frame.key,frame);r.viewport={width:1920,height:960};canvases[i].width=1920;canvases[i].height=960;}
  try{for(const index of [0,1,1,0]){
   const r=renderers[index],ctx=canvases[index].getContext('2d'),ms=[];
   for(let i=0;i<23;i++){await new Promise(requestAnimationFrame);const start=performance.now();r.prepare([body],null,120);r.draw(ctx,body,'under');r.draw(ctx,body,'above');r.gpu.gl.finish();ctx.getImageData(0,0,1,1);if(i>=3)ms.push(performance.now()-start);}
   const tiles=[...r.tiles.values()],full=tiles.reduce((n,t)=>n+t.width*t.height,0);runs.push({variant:index?'after':'before',ms,shadedPixels:r.stats().shadedPixels??full,uncroppedPixels:full});
  }}finally{for(const r of renderers)r.dispose();delete window.waterCompositionFrame;}
  return {method:'Water bodies only; before/after/after/before, 40 measured samples per variant; diagnostic gl.finish and one-pixel Canvas readback, absent from production',runs};
 });
 await writeFile(resolve(output,'report.json'),JSON.stringify({checks,maskPrototype,completionControl,atlasTiming,errors},null,2));
 console.log('Raster-mask prototype '+(maskPrototype.accepted?'pixel-identical':'rejected: coverage/compositing differs')+' '+JSON.stringify(maskPrototype.cases));
 assert.deepEqual(errors,[]);assert.ok(checks.every(c=>c.changed===0),'atlas/CPU composition must match the independent reference exactly');console.log('PASS '+checks.length+' atlas/CPU pixel controls');
}finally{await browser?.close();await app.close();}
