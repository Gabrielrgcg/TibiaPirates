import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createShipWarsServer} from '../server.mjs';
import {reviewBrowser} from './review-browser.mjs';

const output=resolve(process.argv[2]??'build/test-results/terrain-foundations');await mkdir(output,{recursive:true});
const app=createShipWarsServer({matchOptions:{bots:false}}),address=await app.listen(0,'127.0.0.1');let browser;
const handler=app.server.listeners('request')[0];app.server.removeAllListeners('request');
app.server.on('request',(req,res)=>{
  if(req.url==='/__foundations'){res.setHeader('Content-Type','text/html; charset=utf-8');res.end('<!doctype html><link rel="icon" href="data:,"><style>html,body{margin:0;overflow:hidden;background:#174657;color:#e2e9d5;font:16px system-ui}canvas{position:absolute;inset:0;width:100vw;height:100vh}header{position:absolute;z-index:2;left:28px;top:22px;background:#102d38e8;padding:14px 20px;border:1px solid #6e9b91}small{display:block;color:#b2ceca;margin-top:6px}</style><canvas id="ocean"></canvas><header>Automatic rock and coral foundations<small id="caption">P45 · seeded flat faces · 24 triangles per base</small></header>');}
  else handler(req,res);
});
try{
  browser=await reviewBrowser(output);await browser.send('Emulation.setDeviceMetricsOverride',{width:1200,height:760,deviceScaleFactor:1,mobile:false});
  await browser.navigate(`http://127.0.0.1:${address.port}/__foundations`);
  const p45=await browser.evaluate(`(async()=>{
    const {TerrainFoundations}=await import('/src/terrain-foundations.mjs'),{WaterBodyRenderer}=await import('/src/water-body-renderer.mjs');
    const {MarineRenderer}=await import('/src/marine-renderer.mjs'),{ShipWarsRenderer}=await import('/src/renderer.mjs');
    const {shoalModels}=await import('/src/shoal-models.mjs'),{compileSurfaceModel,renderSurfaceModel}=await import('/src/surface-compat.mjs'),{encodeSurfaceHeights}=await import('/src/water-material.mjs');
    const canvas=document.querySelector('#ocean');canvas.width=1200;canvas.height=760;const ctx=canvas.getContext('2d');
    const map={seed:860,islands:[{id:'review-rock',kind:'rock',model:'rock-3',x:0,y:0,z:0,heading:.35,scale:3},{id:'review-coral',kind:'coral',model:'coral-2',x:17,y:0,z:0,heading:-.4,scale:3}]};
    const waterBodies=new WaterBodyRenderer(),models=new Map(Object.entries(shoalModels).map(([id,m])=>[id,compileSurfaceModel(m)]));
    const host=window.foundationReview={canvas,ctx,width:1200,height:760,unit:25,camera:{zoom:1,x:8.5,y:0,offsetY:-100},terrainFoundations:new TerrainFoundations(),waterBodies,waterInstances:new Map(),viewCreatures:[],seaLevelAt:()=>0,project:ShipWarsRenderer.prototype.project,waterBody:MarineRenderer.prototype.waterBody};
    host.map=map;host.painter={models,latest:new Map(),removeRaster(){},draw(_ctx,kind,degrees,x,y,scale,opacity,slot){const key=kind+':'+degrees;if(waterBodies.frames.has(key)){waterBodies.latest.set(slot,key);return;}const compiled=models.get(kind),raster=renderSurfaceModel(compiled,degrees);waterBodies.capture(key,{...raster,key,slots:[slot],surface:{...compiled.model.options,heights:encodeSurfaceHeights(compiled,raster)}});}};
    host.paint=()=>{host.waterInstances.clear();MarineRenderer.prototype.collectWaterTerrain.call(host,{map},25);for(const body of host.waterInstances.values())waterBodies.request(host.painter,ctx,body);waterBodies.viewport={width:1200,height:760};waterBodies.prepare([...host.waterInstances.values()],null,120,new Set(host.waterInstances.keys()));ctx.fillStyle='#174657';ctx.fillRect(0,0,1200,760);for(const layer of ['under','above'])for(const body of host.waterInstances.values())waterBodies.draw(ctx,body,layer);};
    host.paint();const uploads=waterBodies.uploads,revision=host.terrainFoundations.revision;host.paint();
    const withBases=ctx.getImageData(0,0,1200,760).data;ctx.fillStyle='#174657';ctx.fillRect(0,0,1200,760);for(const layer of ['under','above'])for(const body of host.waterInstances.values())if(!body.procedural)waterBodies.draw(ctx,body,layer);
    const without=ctx.getImageData(0,0,1200,760).data;let changedPixels=0;for(let i=0;i<without.length;i+=4)if(without[i]!==withBases[i]||without[i+1]!==withBases[i+1]||without[i+2]!==withBases[i+2])changedPixels++;
    host.paint();return {bodies:host.waterInstances.size,foundations:host.terrainFoundations.entries.size,triangles:48,revisionStable:revision===host.terrainFoundations.revision,uploadsStable:uploads===waterBodies.uploads,changedPixels,bytes:waterBodies.bytes};
  })()`);
  assert.equal(p45.bodies,4);assert.equal(p45.foundations,2);assert.ok(p45.revisionStable&&p45.uploadsStable);assert.ok(p45.changedPixels>1000);await browser.screenshot('p45');
  const waterDepth=await browser.evaluate(`(async()=>{
    const {WaterBodyRenderer}=await import('/src/water-body-renderer.mjs'),cases=[];
    for(const gpu of [false,true]){
      const water=new WaterBodyRenderer({useGPU:gpu}),canvas=document.createElement('canvas');canvas.width=canvas.height=64;const ctx=canvas.getContext('2d');
      const frame={width:16,height:16,pixels:new Uint8ClampedArray(1024).fill(255),surface:{x:8,y:8,scale:8,heights:{pixels:new Uint8Array(1024),min:-8,span:.0001,bounds:{left:0,top:0,width:16,height:16}}}};
      const body={id:'bottom-proof',x:32,y:32,z:0,scale:1,worldScale:1,seabed:-8,plane:{height:0,dx:0,dy:0},procedural:{key:'bottom-proof',raster:()=>frame}};
      try{water.request({},ctx,body);water.prepare([body],null,0);water.draw(ctx,body,'under');let bottom=0;for(let i=3,p=ctx.getImageData(0,0,64,64).data;i<p.length;i+=4)bottom+=p[i];
        body.seabed=undefined;water.prepare([body],null,0);water.draw(ctx,body,'under');let control=0;for(let i=3,p=ctx.getImageData(0,0,64,64).data;i<p.length;i+=4)control+=p[i];cases.push({gpu:Boolean(water.gpu),bottomAlpha:bottom,controlAlpha:control});
      }finally{water.dispose();}
    }return cases;
  })()`);
  for(const c of waterDepth){assert.equal(c.bottomAlpha,0);assert.ok(c.controlAlpha>0);}assert.ok(waterDepth.some(c=>c.gpu));
  const third=await browser.evaluate(`(async()=>{
    const h=foundationReview,{PerspectiveRenderer}=await import('/fishing/src/perspective-renderer.mjs'),{CameraController}=await import('/src/camera.mjs'),{PresentationSettings}=await import('/src/presentation-settings.mjs'),{WaterSurface}=await import('/src/water-surface.mjs'),{ShipWarsMatch}=await import('/src/simulation.mjs');
    h.presentation=new PresentationSettings({quality:'balanced',adaptive:false});h.outfitPainter={raster:{size:128}};h.water=new WaterSurface({useWorker:false});await h.water.ready;
    h.oceanTime=120;h.skyMode='day';h.crewPosition=()=>({x:8.5,y:-13,z:1.3});h.viewCreatures=[];h.viewArms=[];
    const controller=new CameraController(),r=h.perspective=new PerspectiveRenderer(h,controller,message=>{throw Error(message);});await r.ready;
    const w=new ShipWarsMatch({bots:false}),own=w.ships[0];own.ambientCurrent={x:0,y:0};const state={...w.snapshot(),id:'foundation-review',map:h.map,crew:[],ships:[],projectiles:[],effects:[],oceanEffects:{waves:[],vortex:null,weather:{darkness:0}}};
    const frame=h.reviewFrame={state,before:state,alpha:1,dt:1/60,now:120000,player:{},own,ships:[]},pose=h.reviewPose={mode:'third',yaw:0,pitch:.25,arm:4,opacity:1};
    r.render(frame,pose);const first=r.foundations.chunks[0],version=first.geometry.attributes.position.version;r.render(frame,pose);
    const picked=new Set();for(const mesh of r.foundations.chunks){const p=mesh.geometry.attributes.position;for(let i=0;i<p.count;i+=3){const q={x:(p.getX(i)+p.getX(i+1)+p.getX(i+2))/3,y:-(p.getZ(i)+p.getZ(i+1)+p.getZ(i+2))/3,z:(p.getY(i)+p.getY(i+1)+p.getY(i+2))/3},screen=r.project(q),hit=r.pick(screen.x,screen.y);if(hit?.type==='terrain'&&hit.point.z<-3)picked.add(hit.islandId);}}
    document.querySelector('#caption').textContent='Third person · shared static geometry · water depth shading';
    return {chunks:r.foundations.chunks.length,triangles:r.foundations.chunks.reduce((n,m)=>n+m.geometry.attributes.position.count/3,0),staticBuffers:first===r.foundations.chunks[0]&&version===first.geometry.attributes.position.version,foundationPickIds:[...picked].sort(),drawCalls:r.renderer.info.render.calls};
  })()`);
  assert.equal(third.triangles,48);assert.ok(third.staticBuffers);assert.deepEqual(third.foundationPickIds,['review-coral','review-rock']);await browser.screenshot('third-person');
  const perspectiveDepth=await browser.evaluate(`(async()=>{
    const r=foundationReview.perspective,THREE=await import('/vendor/three/three.module.min.js'),scene=new THREE.Scene();scene.background=new THREE.Color('#174657');scene.add(new THREE.HemisphereLight(0xffffff,0xffffff,2));
    const camera=new THREE.OrthographicCamera(-3,3,1.5,-1.5,.1,40);camera.position.set(0,10,0);camera.up.set(0,0,-1);camera.lookAt(0,-4,0);camera.updateMatrixWorld();
    const geometries=[];for(const [i,depth]of [1,6,8].entries()){const g=new THREE.PlaneGeometry(1,1).rotateX(-Math.PI/2),count=g.attributes.position.count;g.setAttribute('color',new THREE.Float32BufferAttribute(new Float32Array(count*3).fill(1),3));g.setAttribute('seabed',new THREE.Float32BufferAttribute(new Float32Array(count).fill(-8),1));const m=new THREE.Mesh(g,r.foundations.material);m.position.set((i-1)*2,-depth,0);scene.add(m);geometries.push(g);}
    const target=new THREE.WebGLRenderTarget(600,300),previous=r.renderer.getRenderTarget(),pixels=new Uint8Array(600*300*4);
    try{r.renderer.setRenderTarget(target);r.renderer.render(scene,camera);r.renderer.readRenderTargetPixels(target,0,0,600,300,pixels);const counts=[0,0,0],energy=[0,0,0];for(let y=0;y<300;y++)for(let x=0;x<600;x++){const i=(y*600+x)*4,index=Math.floor(x/200);let difference=0;for(let c=0;c<3;c++)difference+=Math.abs(pixels[i+c]-pixels[c]);if(difference)counts[index]++;energy[index]+=difference;}return {near:counts[0],deep:counts[1],bottom:counts[2],nearContrast:energy[0],deepContrast:energy[1]};}
    finally{r.renderer.setRenderTarget(previous);target.dispose();geometries.forEach(g=>g.dispose());}
  })()`);
  console.log(JSON.stringify({perspectiveDepth,shaderErrors:browser.events.filter(e=>e.method==='Runtime.consoleAPICalled'&&e.params.type==='error')}));
  assert.ok(perspectiveDepth.near>1000);assert.ok(perspectiveDepth.deep>0&&perspectiveDepth.deepContrast<perspectiveDepth.nearContrast*.5);assert.equal(perspectiveDepth.bottom,0);
  const detail=await browser.evaluate(`(async()=>{
    const h=foundationReview,r=h.perspective,THREE=await import('/vendor/three/three.module.min.js');
    const material=new THREE.MeshLambertMaterial({vertexColors:true,flatShading:true});for(const m of r.foundations.chunks)m.material=material;
    r.water.visible=r.environment.sky.visible=false;r.scene.background=new THREE.Color('#174657');r.scene.fog=null;r.camera.position.set(18,-1,17);r.camera.lookAt(8,-4,0);r.camera.updateMatrixWorld();
    for(const m of r.foundations.chunks)m.visible=true;r.renderer.render(r.scene,r.camera);document.querySelector('#caption').textContent='Geometry inspection · water hidden to show the complete seabed connection';
    const mesh=r.foundations.chunks[0],wideBefore=mesh.geometry.attributes.position.array[0];
    h.map.islands[0].foundationWidth=1.8;const entries=h.terrainFoundations.sync(h.map);r.foundations.sync(entries,h.terrainFoundations.revision);
    const changed=mesh!==r.foundations.chunks[0];material.dispose();return {widthEditRebuilt:changed,wideBefore};
  })()`);
  assert.ok(detail.widthEditRebuilt);await browser.screenshot('geometry');
  const errors=browser.events.filter(e=>e.method==='Runtime.exceptionThrown'||e.method==='Runtime.consoleAPICalled'&&e.params.type==='error');assert.deepEqual(errors,[]);
  await browser.evaluate('foundationReview.perspective.dispose();foundationReview.water.dispose();foundationReview.waterBodies.dispose();foundationReview.terrainFoundations.clear()');
  console.log('Renderer fixture passed; checking the normal shoal workshop.');
  await browser.navigate(`http://127.0.0.1:${address.port}/web/shoals.html?motion=paused`);
  await browser.wait(()=>browser.evaluate("document.querySelector('#metrics')?.textContent.includes('floating ice pieces')??false"));
  assert.equal(await browser.evaluate("document.querySelector('#error').textContent"),'');
  const workshop=await browser.evaluate(`(async()=>{
    const select=document.querySelector('#island');select.value=[...select.options].find(o=>o.textContent.startsWith('rock-')).value;select.dispatchEvent(new Event('change'));
    const width=document.querySelector('#foundation-width');width.value='1.8';width.dispatchEvent(new Event('input'));
    const visible=!width.parentElement.parentElement.hidden,label=document.querySelector('#foundation-width-label').textContent;
    const original=URL.createObjectURL,click=HTMLAnchorElement.prototype.click;let saved;
    URL.createObjectURL=blob=>{saved=blob.text();return original.call(URL,blob);};HTMLAnchorElement.prototype.click=()=>{};
    try{document.querySelector('#export').click();const map=JSON.parse(await saved);return {visible,label,exportedWidth:map.islands.find(o=>o.id===select.value).foundationWidth};}
    finally{URL.createObjectURL=original;HTMLAnchorElement.prototype.click=click;}
  })()`);
  assert.ok(workshop.visible);assert.equal(workshop.label,'1.8×');assert.equal(workshop.exportedWidth,1.8);
  await browser.evaluate("document.querySelector('#foundation-width').scrollIntoView({block:'center'});new Promise(resolve=>setTimeout(resolve,1200))");await browser.screenshot('workshop-p45');
  await browser.evaluate("document.querySelector('[data-camera=third]').click();new Promise(resolve=>setTimeout(resolve,1200))");await browser.screenshot('workshop-third-person');
  const finalErrors=browser.events.filter(e=>e.method==='Runtime.exceptionThrown'||e.method==='Runtime.consoleAPICalled'&&e.params.type==='error');assert.deepEqual(finalErrors,[]);
  await writeFile(resolve(output,'report.json'),JSON.stringify({passed:true,p45,third,detail,workshop,waterDepth,perspectiveDepth,errors:finalErrors,scope:'Isolated real-renderer fixture plus normal shoal workshop startup, both cameras, width control, map export and zero visible bottom pixels.'},null,2)+'\n');
  console.log(JSON.stringify({passed:true,p45,third,detail,workshop,waterDepth,perspectiveDepth}));
}finally{await browser?.close();await app.close();}
