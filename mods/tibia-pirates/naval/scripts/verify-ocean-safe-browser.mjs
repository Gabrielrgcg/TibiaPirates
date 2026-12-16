import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve,sep,extname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createShipWarsServer} from '../server.mjs';
const output=resolve(process.argv[2]??'build/test-results/ocean-safe'),reference=process.env.RENDER_REFERENCE_DIR;
assert.ok(reference,'Capture RENDER_REFERENCE_DIR before editing');await mkdir(output,{recursive:true});
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE).href:'playwright');
const app=createShipWarsServer(),address=await app.listen(0,'127.0.0.1'),errors=[];let browser;
try{
 browser=await chromium.launch({headless:true,...(process.env.BROWSER_EXECUTABLE?{executablePath:process.env.BROWSER_EXECUTABLE}:{}),args:['--disk-cache-size=1048576','--disable-gpu-shader-disk-cache']});
 const page=await browser.newPage({viewport:{width:1280,height:800}});page.setDefaultTimeout(120000);page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/__reference/**',async route=>{
  const path=decodeURIComponent(new URL(route.request().url()).pathname.slice('/__reference/'.length)),root=resolve('mods/tibia-pirates/naval');assert.ok(resolve(root,path).startsWith(root+sep));
  let body;try{body=await readFile(resolve(reference,'mods/tibia-pirates/naval',path));}catch(e){if(e.code!=='ENOENT')throw e;body=await readFile(resolve(root,path));}
  await route.fulfill({contentType:{'.png':'image/png','.json':'application/json'}[extname(path)]??'text/javascript',body});
 });
 await page.route('**/__ocean-safe',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><style>body{margin:0}canvas{width:640px;height:480px}</style><canvas></canvas><canvas></canvas>'}));await page.goto(`http://127.0.0.1:${address.port}/__ocean-safe`);
 const result=await page.evaluate(async({opaqueTrial})=>{
  const {WaterSurface:Before}=await import('/__reference/src/water-surface.mjs'),{WaterSurface:After}=await import('/src/water-surface.mjs'),{OceanGeometry}=await import('/src/ocean-surface.mjs'),{SEA_STATES,OCEAN_EFFECTS}=await import('/src/ocean-effects.mjs');
  const waters=[new Before({useWorker:false}),new After({useWorker:false})],canvases=[...document.querySelectorAll('canvas')],cases=[],opaque=[];
  const scene=(state,time=30)=>({width:640,height:480,unit:26,time,current:{x:.2,y:-.1},camera:{x:-123.417,y:976.371,zoom:.8,offsetY:21.7},oceanEffects:{waves:state==='calm'?[]:SEA_STATES.storm.waves,vortex:state==='vortex'?{...OCEAN_EFFECTS.vortex,x:-110,y:985}:null,seaState:state,weather:{foam:state==='calm'?0:2.4,darkness:state==='calm'?0:.32,next:state,blend:0}}});
  const diff=(a,b)=>{let max=0,total=0,changed=0;for(let i=0;i<a.length;i++){const n=Math.abs(a[i]-b[i]);max=Math.max(max,n);total+=n;changed+=n!==0;}return {max,mean:total/a.length,changed};};
  try{
   await Promise.all(waters.map(w=>w.ready));const started=performance.now();await waters[1].prewarm({width:640,height:480});const prewarmMs=performance.now()-started;
   const ocean=waters[1].ocean.accelerator;if(!ocean.ready)throw Error('Real WebGL required');if(opaqueTrial&&!ocean.draw.toString().includes('opaqueDraws'))throw Error('Opaque trial requires the archived candidate source');let programs=0;const create=ocean.gl.createProgram.bind(ocean.gl);ocean.gl.createProgram=()=>{programs++;return create();};
   waters[1].paint(canvases[1].getContext('2d'),scene('storm'));if(programs)throw Error('First gameplay frame compiled '+programs+' programs after loading prewarm');
   for(const dpr of [1,1.5])for(const state of ['calm','storm','vortex'])for(const reflections of [false,true])for(const pixelSize of [1,2,4]){
    const pixels=[];for(const [i,w]of waters.entries()){
     w.reflections={...w.reflections,enabled:reflections};const canvas=canvases[i];canvas.width=640*dpr;canvas.height=480*dpr;const ctx=canvas.getContext('2d');ctx.setTransform(dpr,0,0,dpr,0,0);w.paint(ctx,scene(state),1,pixelSize);pixels.push(ctx.getImageData(0,0,canvas.width,canvas.height).data);
    }
    const comparison={dpr,state,reflections,pixelSize,...diff(...pixels)};cases.push(comparison);if(comparison.max>1||comparison.mean>.02)throw Error('Ocean pixels changed: '+JSON.stringify(comparison));
    if(opaqueTrial){ocean.opaqueDraws=true;const canvas=canvases[1],ctx=canvas.getContext('2d');ctx.clearRect(0,0,640,480);waters[1].paint(ctx,scene(state),1,pixelSize);const blend=diff(pixels[1],ctx.getImageData(0,0,canvas.width,canvas.height).data);if(blend.max)throw Error('Opaque draw changed pixels: '+JSON.stringify(blend));ocean.opaqueDraws=false;}
    if(ocean.gl.getError()!==ocean.gl.NO_ERROR)throw Error('WebGL state error');
   }
   // This isolated diagnostic explicitly waits for completion; production does not.
   if(opaqueTrial)for(const state of ['calm','storm','vortex'])for(const enabled of [false,true,true,false]){
    const canvas=canvases[1];canvas.width=960;canvas.height=720;const ctx=canvas.getContext('2d');ctx.setTransform(1.5,0,0,1.5,0,0);ocean.opaqueDraws=enabled;waters[1].reflections={...waters[1].reflections,enabled:true};const v=scene(state),samples=[];
    for(let n=0;n<50;n++){const at=performance.now();waters[1].paint(ctx,v,1);ocean.gl.finish();ctx.getImageData(0,0,1,1);if(n>=10)samples.push(performance.now()-at);}
    const sorted=samples.toSorted((a,b)=>a-b);opaque.push({state,enabled,p50:sorted[20],p95:sorted[38],samples});
   }
   ocean.opaqueDraws=false;
   if(ocean.materialPrograms.size!==4)throw Error('Shader variant cache is not bounded to four');
   const geometry=new OceanGeometry(),flat=geometry.update(scene('calm'),[{age:0,opacity:1}],true);if(flat[0].points.length!==4)throw Error('Calm quad missing');
   const variants=ocean.materialPrograms.size,extension=ocean.gl.getExtension('WEBGL_lose_context');extension.loseContext();await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame);
   if(ocean.ready)throw Error('Lost renderer remained ready');waters[1].paint(canvases[1].getContext('2d'),scene('storm'),.5);if(!waters[1].ocean.waveMask?.pixels)throw Error('CPU graphics-loss fallback failed');
   return {cases,opaque,prewarmMs,variants,graphicsLoss:true};
  }finally{waters.forEach(w=>w.dispose());}
 },{opaqueTrial:process.env.OCEAN_OPAQUE_TRIAL==='1'});
 await writeFile(resolve(output,'report.json'),JSON.stringify({result,errors},null,2));assert.deepEqual(errors,[]);console.log(JSON.stringify({pixels:result.cases.length,opaqueBlocks:result.opaque.length,prewarmMs:result.prewarmMs}));
}finally{await browser?.close();await app.close();}
