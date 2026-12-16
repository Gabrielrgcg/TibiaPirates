import assert from 'node:assert/strict';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {resolve,sep,extname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createShipWarsServer} from '../server.mjs';
const output=resolve(process.argv[2]??'build/test-results/wave-lighting');await mkdir(output,{recursive:true});
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE).href:'playwright');
const app=createShipWarsServer(),address=await app.listen(0,'127.0.0.1');let browser;const errors=[];
try{
 browser=await chromium.launch({headless:true,...(process.env.BROWSER_EXECUTABLE?{executablePath:process.env.BROWSER_EXECUTABLE}:{}),args:['--disk-cache-size=1048576','--disable-gpu-shader-disk-cache']});
 const page=await browser.newPage({viewport:{width:1100,height:800}});page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/__reference/**',async route=>{
  const path=decodeURIComponent(new URL(route.request().url()).pathname.slice('/__reference/'.length)),root=resolve('mods/tibia-pirates/naval');assert.ok(resolve(root,path).startsWith(root+sep));
  let body;try{body=await readFile(resolve(process.env.RENDER_REFERENCE_DIR??'build/pirates-water-gpu/reference','mods/tibia-pirates/naval',path));}catch(e){if(e.code!=='ENOENT')throw e;body=await readFile(resolve(root,path));}
  await route.fulfill({contentType:{'.json':'application/json','.png':'image/png','.jpg':'image/jpeg'}[extname(path)]??'text/javascript',body});
 });
 await page.route('**/__waves',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><canvas width="1100" height="800"></canvas>'}));await page.goto(`http://127.0.0.1:${address.port}/__waves`);
 const result=await page.evaluate(async()=>{
  const {OceanMesh}=await import('/src/ocean-mesh.mjs'),{renderWaveLighting,waveLightingFrame}=await import('/src/wave-lighting.mjs'),{SEA_STATES}=await import('/src/ocean-effects.mjs');
  const ocean=new OceanMesh(),cases=[];if(!ocean.ready)throw Error('Real WebGL is required');
  const noise={width:16,height:16,values:Float32Array.from({length:256},(_,i)=>(i*37%101)/100)};
  try{
   for(const state of ['calm','rippled','wavy','storm','big-waves'])for(const zoom of [.35,1,2.5])for(const time of [0,37.123])for(const position of [[-123.417,976.371],[0,0],[12000,-9000]]){
    const view={width:1100,height:800,unit:26,time,camera:{x:position[0],y:position[1],zoom,offsetY:21.7},oceanEffects:{waves:SEA_STATES[state].waves,weather:{foam:SEA_STATES[state].foam}}},frame=waveLightingFrame(view);
    if(!ocean.prepareWaveLighting(frame,noise))throw Error('GPU wave preparation unavailable');
    const gpu=ocean.waveLighting,gl=ocean.gl,raw=new Uint8Array(gpu.width*gpu.height*4),cpu=renderWaveLighting(frame.view,null,noise);
    gl.bindFramebuffer(gl.FRAMEBUFFER,gpu.framebuffer);gl.readPixels(0,0,gpu.width,gpu.height,gl.RGBA,gl.UNSIGNED_BYTE,raw);gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    let alphaMax=0,colourMax=0,changed=0;
    for(let i=0;i<raw.length;i+=4){const a=Math.abs(raw[i+3]-cpu[i+3]);alphaMax=Math.max(alphaMax,a);changed+=a!==0;for(let c=0;c<3;c++)colourMax=Math.max(colourMax,Math.abs(raw[i+c]*raw[i+3]-cpu[i+c]*cpu[i+3])/255);}
    cases.push({state,zoom,time,position,alphaMax,colourMax,changed,pixels:raw.length/4});
    if(alphaMax>1||colourMax>1)throw Error('Wave calculation differs: '+JSON.stringify(cases.at(-1)));
    const updates=gpu.updates;ocean.prepareWaveLighting(frame,noise);if(gpu.updates!==updates)throw Error('Paused mask rebuilt');if(gl.getError()!==gl.NO_ERROR)throw Error('WebGL error');
   }
   const oversized={width:640,height:480,unit:26,time:1,camera:{x:1,y:1,zoom:1,offsetY:0},oceanEffects:{waves:Array.from({length:9},()=>SEA_STATES.storm.waves[0])}};
   if(ocean.prepareWaveLighting(waveLightingFrame(oversized),noise)!==false)throw Error('Oversized wave lists must fall back');
   const gl=ocean.gl,extension=gl.getExtension('WEBGL_lose_context');extension.loseContext();await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame);if(ocean.ready)throw Error('Lost ocean still ready');
   return {cases,graphicsLoss:true};
  }finally{ocean.dispose();}
 });
 const materials=await page.evaluate(async()=>{
  const {WaterSurface:Before}=await import('/__reference/src/water-surface.mjs'),{WaterSurface:After}=await import('/src/water-surface.mjs'),{SEA_STATES}=await import('/src/ocean-effects.mjs');
  const waters=[new Before({useWorker:false}),new After({useWorker:false})];await Promise.all(waters.map(w=>w.ready));const cases=[];
  try{
   for(const dpr of [1,1.5])for(const state of ['calm','rippled','storm'])for(const time of [30,30.1]){
    const view={width:640,height:480,unit:26,time,camera:{x:-123.417,y:976.371,zoom:1,offsetY:21.7},current:{x:.2,y:-.1},oceanEffects:{waves:SEA_STATES[state].waves,vortex:null,seaState:state,weather:{foam:SEA_STATES[state].foam,darkness:SEA_STATES[state].darkness,next:state,blend:0}}},pixels=[];
    for(const water of waters){const canvas=document.createElement('canvas');canvas.width=view.width*dpr;canvas.height=view.height*dpr;const ctx=canvas.getContext('2d');ctx.setTransform(dpr,0,0,dpr,0,0);water.paint(ctx,view,1);pixels.push(ctx.getImageData(0,0,canvas.width,canvas.height).data);canvas.remove();}
    let max=0,total=0;for(let i=0;i<pixels[0].length;i++){const n=Math.abs(pixels[0][i]-pixels[1][i]);max=Math.max(max,n);total+=n;}
    const record={dpr,state,time,max,mean:total/pixels[0].length};cases.push(record);if(max>3||record.mean>.25)throw Error('Material comparison failed: '+JSON.stringify(record));
   }
   if(!waters[1].ocean.accelerator.waveLighting?.updates)throw Error('GPU lighting did not run');
   return cases;
  }finally{waters.forEach(w=>w.dispose());}
 });
 const coverage=await page.evaluate(async()=>{
  const {WaterHullMasks:Before}=await import('/__reference/src/water-hull-masks.mjs'),{WaterHullMasks:After}=await import('/src/water-hull-masks.mjs'),cases=[];
  for(const dpr of [1,1.5])for(const shift of [0,13.17]){
   const polygon=(x,y,w,h)=>[{x:x+shift,y},{x:x+w+shift,y:y+.21},{x:x+w+shift,y:y+h},{x:x+shift,y:y+h+.17}],shapes=[{depth:300,hull:polygon(190.13,170.27,110,110),holes:[polygon(220.4,210.3,22,19)]},{depth:430,hull:polygon(340.7,310.2,80,90),holes:[polygon(365,330,12,12)]}],pixels=[];
   for(const Type of [Before,After]){
    const canvas=document.createElement('canvas');canvas.width=512*dpr;canvas.height=480*dpr;const ctx=canvas.getContext('2d');ctx.setTransform(dpr,0,0,dpr,0,0);ctx.fillStyle='#183241';ctx.fillRect(0,0,512,480);const masks=new Type();masks.begin(shapes,512,480);
    for(let n=0;n<30;n++){const x=120+n*8.37,y=150+n*5.13,bounds={minX:x-17,minY:y-12,maxX:x+17,maxY:y+12};ctx.save();const mask=masks.selection(n%3?200:350,bounds);if(mask)masks.clip(ctx,mask);else masks.clipBounds(ctx,bounds);ctx.fillStyle='rgba(190,235,248,.37)';ctx.beginPath();ctx.ellipse(x,y,16,11,.2,0,Math.PI*2);ctx.fill();ctx.restore();}
    pixels.push(ctx.getImageData(0,0,canvas.width,canvas.height).data);
   }
   let changed=0;for(let i=0;i<pixels[0].length;i++)changed+=pixels[0][i]!==pixels[1][i];if(changed)throw Error('Native hull coverage changed '+changed+' channels');cases.push({dpr,shift,changed});
  }return cases;
 });
 await writeFile(resolve(output,'hull-pixels.json'),JSON.stringify(coverage,null,2));
 await writeFile(resolve(output,'wave-materials.json'),JSON.stringify(materials,null,2));
 await writeFile(resolve(output,'wave-pixels.json'),JSON.stringify({result,errors},null,2));assert.deepEqual(errors,[]);console.log('Wave GPU/CPU controls passed: '+result.cases.length);
}finally{await browser?.close();await app.close();}
