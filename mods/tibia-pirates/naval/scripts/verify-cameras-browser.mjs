import assert from 'node:assert/strict';
import { mkdir,writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createShipWarsServer } from '../server.mjs';
import { createFishingServer } from '../../fishing/server.mjs';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE).href:'playwright');
const output=resolve(process.argv[2]??'build/test-results/camera-review');await mkdir(output,{recursive:true});
const browser=await chromium.launch({headless:true,...(process.env.BROWSER_EXECUTABLE?{executablePath:process.env.BROWSER_EXECUTABLE}:{})});
const errors=[],checks=[];
try{
 for(const game of ['ship-wars','fishing']){
  const app=game==='fishing'?createFishingServer({development:true,experimentalCameras:true}):createShipWarsServer({matchOptions:{seed:42,bots:false}});
  const address=await app.listen(0,'127.0.0.1'),page=await browser.newPage({viewport:{width:1100,height:800},deviceScaleFactor:Number(process.env.CAMERA_DPR??1)});
  page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  try{
   await page.route('**/__camera_review',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><style>html,body,#game{margin:0;width:100%;height:100%;overflow:hidden}</style><main id="game"></main>'}));
   await page.goto(`http://127.0.0.1:${address.port}/__camera_review`);
   await page.evaluate(game=>{
    const module=game==='fishing'?'/modules/fishing/src/client.mjs':'/src/avatar-client.mjs',name=game==='fishing'?'mountFishing':'mountShipWars';
    window.boarding=import(module).then(m=>m[name]({element:document.querySelector('#game')})).then(handle=>window.cameraReview=handle);
   },game);
   await page.locator('.naval-heroes-entry [data-hero="corsair"]').click();
   await page.waitForFunction(()=>Boolean(window.cameraReview));
   await page.waitForFunction(()=>window.cameraReview.state.phase==='live');
   await page.evaluate(()=>window.cameraReview.renderer.canvas.focus());
   const position=()=>page.evaluate(()=>{const g=window.cameraReview;return g.state.crew.find(a=>a.id===(g.session?.seatId??g.renderer.selected)).local;});
   const start=await position();let walked=false;
   // Spawn positions can face a solid station. Find a free walking direction as a player would.
   for(const key of ['w','d','s','a']){await page.keyboard.down(key);await page.waitForTimeout(250);await page.keyboard.up(key);await page.waitForTimeout(150);const end=await position();if(Math.hypot(end.x-start.x,end.y-start.y)>.1){walked=true;break;}}
   assert.ok(walked,`${game}: ordinary keyboard movement works`);
   let p45CrewTiles;
   for(const mode of ['p45','third']){
    await page.evaluate(mode=>window.cameraReview.renderer.setCameraMode(mode),mode);
    await page.waitForFunction(mode=>{const r=window.cameraReview.renderer;return r.cameraController.mode===mode&&!r.cameraController.transition;},mode);
    assert.equal(await page.evaluate(()=>Boolean(window.cameraReview.renderer.cameraFailed)),false);
    if(mode==='p45'){
     const compared=await page.evaluate(async game=>{
      const {Color}=await import(game==='fishing'?'/modules/naval/vendor/three/three.module.min.js':'/vendor/three/three.module.min.js');
      const {nativeOuterOutline}=await import(game==='fishing'?'/modules/naval/src/hero-models.mjs':'/src/hero-models.mjs');
      const r=window.cameraReview.renderer,painter=r.outfitPainter,size=painter.raster.size;let compared=0,maxColorDifference=0;
      const actors=[...(painter.p45Images?.keys()??[])].map(id=>{
       let actor=id===r.selected&&r.predictedPlayer?r.predictedPlayer:r.viewState.crew.find(a=>a.id===id);
       if(actor.krakenMotion||actor.dead||actor.knockdown)actor={...actor,moving:false};return actor;
      });
      // Pin both captures to the same animation time, rather than comparing a cached 12 Hz pose with a newer subframe.
      for(const actor of actors)painter.entries.get(actor.id).key=null;painter.prepareP45(actors,painter.clock);
      for(const actor of actors){
       const entry=painter.entries.get(actor.id),expected=entry.image.getContext('2d').getImageData(0,0,size,size).data;
       const region=painter.p45Readback.region(actor.id),raw=new Uint8Array(size*size*4),flipped=new Uint8ClampedArray(raw.length);
       painter.renderer.readRenderTargetPixels(painter.p45Readback.target,region.x,region.y,size,size,raw);
       for(let row=0;row<size;row++)flipped.set(raw.subarray((size-1-row)*size*4,(size-row)*size*4),row*size*4);
       const atlas=nativeOuterOutline(flipped,size,size);
       if(atlas.some((v,i)=>v!==expected[i]))throw Error('P45 batched CPU extraction differs from direct atlas tile read');
       // Render the identical posed rig, without advancing its stateful animator/ragdoll a second time.
       const renderer=painter.renderer,target=renderer.getRenderTarget(),color=renderer.getClearColor(new Color()),alpha=renderer.getClearAlpha();
       painter.scene.add(entry.instance.root);
       try{renderer.setRenderTarget(painter.target);renderer.setClearColor(0,0);renderer.clear();renderer.render(painter.scene,painter.camera);renderer.readRenderTargetPixels(painter.target,0,0,size,size,painter.raw);painter.writeImage(entry,painter.raw);}
       finally{entry.instance.root.removeFromParent();renderer.setRenderTarget(target);renderer.setClearColor(color,alpha);}
       const actual=entry.image.getContext('2d').getImageData(0,0,size,size).data;
       for(let i=0;i<actual.length;i++){
        const difference=Math.abs(actual[i]-expected[i]);
        if(i%4===3&&difference)throw Error('P45 native alpha/outline coverage changed');
        if(i%4!==3){maxColorDifference=Math.max(maxColorDifference,difference);if(difference>1)throw Error('P45 native color changed beyond one GPU rounding level');}
       }compared++;
      }return {compared,maxColorDifference,exactAtlasExtraction:true};
     },game);assert.ok(compared.compared>0,'P45 atlas compared against independent single-target renders');p45CrewTiles=compared;
    }
    await page.screenshot({path:resolve(output,`${game}-${mode}.jpg`),type:'jpeg',quality:75});
   }
   await page.evaluate(()=>{
    const r=window.cameraReview.renderer,ray=r.perspective.raycaster,frame=r.frame,intersect=ray.intersectObjects;
    window.pointerPacing={frames:0,queries:0,restore(){r.frame=frame;ray.intersectObjects=intersect;}};
    r.frame=function(...args){window.pointerPacing.frames++;return frame.apply(this,args);};
    ray.intersectObjects=function(...args){window.pointerPacing.queries++;return intersect.apply(this,args);};
   });
   await page.mouse.move(540,400);await page.mouse.move(620,420,{steps:40});
   const pointerPacing=await page.evaluate(()=>{const p=window.pointerPacing;p.restore();return {frames:p.frames,queries:p.queries};});
   assert.ok(pointerPacing.queries<=pointerPacing.frames+2,'pointer events coalesce picking into rendered frames');
   await page.evaluate(()=>window.cameraReview.renderer.setCameraMode('third'));await page.waitForTimeout(400);
   const exactCrewTiles=await page.evaluate(async game=>{
    const {nativeOuterOutline}=await import(game==='fishing'?'/modules/naval/src/hero-models.mjs':'/src/hero-models.mjs');
    const r=window.cameraReview.renderer,view=r.perspective,size=r.outfitPainter.raster.size;let compared=0;
    for(const [id,mesh]of view.crews)if(mesh.visible){
      const entry=r.outfitPainter.entries.get(id),actual=entry.image.getContext('2d').getImageData(0,0,size,size).data,raw=new Uint8Array(size*size*4),flipped=new Uint8ClampedArray(raw.length);
      const region=mesh.userData.region;view.renderer.readRenderTargetPixels(mesh.userData.target,region.x,region.y,size,size,raw);
      for(let y=0;y<size;y++)flipped.set(raw.subarray((size-1-y)*size*4,(size-y)*size*4),y*size*4);
      const expected=nativeOuterOutline(flipped,size,size);if(actual.some((v,i)=>v!==expected[i]))throw Error('Batched crew tile differs from direct native readback');compared++;
    }
    return compared;
   },game);
   assert.ok(exactCrewTiles>0,'compared at least the local third-person actor');
   const depthReprojectionPixels=await page.evaluate(async game=>{
    const THREE=await import(game==='fishing'?'/modules/naval/vendor/three/three.module.min.js':'/vendor/three/three.module.min.js');
    const view=window.cameraReview.renderer.perspective,source=[...view.crews.values()].find(mesh=>mesh.visible),size=window.cameraReview.renderer.outfitPainter.raster.size;
    const reference=`vec4 point=inverseReferenceProjection*vec4(0.0,0.0,capturedDepth*2.0-1.0,1.0);point/=point.w;point.z+=depthShift.z;vec4 clip=referenceProjection*point;float expected=(clip.z/clip.w+1.0)*.5;gl_FragColor=abs(depth-expected)<.000002?vec4(0.0,1.0,0.0,1.0):vec4(1.0,0.0,capturedDepth>=.99999?1.0:0.0,1.0);`;
    const fragment='uniform mat4 referenceProjection;uniform mat4 inverseReferenceProjection;\n'+source.material.fragmentShader.replace('if(abs(depthShift.z)','float capturedDepth=depth;if(abs(depthShift.z)').replace('gl_FragColor=vec4(color.rgb*light,opacity);',reference).replace('#include <colorspace_fragment>','');
    const material=new THREE.ShaderMaterial({vertexShader:source.material.vertexShader,fragmentShader:fragment,uniforms:{...source.material.uniforms,depthShift:{value:new THREE.Vector3(view.camera.projectionMatrix.elements[10],view.camera.projectionMatrix.elements[14],.12)},referenceProjection:{value:view.camera.projectionMatrix},inverseReferenceProjection:{value:view.camera.projectionMatrixInverse}}});
    const target=new THREE.WebGLRenderTarget(size,size),scene=new THREE.Scene(),geometry=new THREE.PlaneGeometry(2,2),mesh=new THREE.Mesh(geometry,material),camera=new THREE.OrthographicCamera(-1,1,1,-1,.1,10);camera.position.z=1;scene.add(mesh);
    const renderer=view.renderer,previous=renderer.getRenderTarget(),color=renderer.getClearColor(new THREE.Color()),alpha=renderer.getClearAlpha();let pixels=0;
    try{
     renderer.setRenderTarget(target);renderer.setClearColor(0,0);renderer.clear();renderer.render(scene,camera);
     const bytes=new Uint8Array(size*size*4);renderer.readRenderTargetPixels(target,0,0,size,size,bytes);
     let failedSurface=0,failedClear=0;
     for(let i=0;i<bytes.length;i+=4)if(bytes[i+3]){if(bytes[i]>0){if(bytes[i+2])failedClear++;else failedSurface++;}pixels++;}
     if(failedSurface||failedClear)throw Error(`Cached native depth differs from full matrix reprojection: ${failedSurface} surface / ${failedClear} clear-depth pixels`);
    }finally{renderer.setRenderTarget(previous);renderer.setClearColor(color,alpha);target.dispose();geometry.dispose();material.dispose();}
    return pixels;
   },game);
   assert.ok(depthReprojectionPixels>0,'native depth reprojection checked on real GPU pixels');
   await page.evaluate(()=>window.cameraReview.renderer.setCameraMode('third'));await page.waitForTimeout(400);
   await page.keyboard.press('Escape');
   await page.locator('.naval-view-settings select[name=quality]').selectOption('low');
   await page.locator('.naval-view-settings input[name=fov]').fill('80');
   await page.locator('.naval-view-settings input[name=cinematic]').uncheck();
   await page.getByRole('button',{name:'Back to sea',exact:true}).click();
   await page.waitForTimeout(200);
   const preferences=await page.evaluate(()=>{const r=window.cameraReview.renderer;return {value:r.presentation.value,far:r.perspective.camera.far,fov:r.perspective.camera.fov,ratio:r.perspective.renderer.getPixelRatio(),water:r.perspective.waterSegments};});
   assert.equal(preferences.far,150);assert.equal(preferences.fov,80);assert.equal(preferences.water,24);assert.ok(preferences.ratio<=.75);assert.equal(preferences.value.cinematic,false);
   await page.keyboard.press('m');await page.waitForTimeout(300);assert.equal(await page.evaluate(()=>window.cameraReview.renderer.overview),true);
   await page.keyboard.press('m');await page.waitForTimeout(400);assert.equal(await page.evaluate(()=>window.cameraReview.renderer.cameraController.mode),'third');
   for(let i=0;i<3;i++)for(const mode of ['third','p45']){await page.evaluate(mode=>window.cameraReview.renderer.setCameraMode(mode),mode);await page.waitForTimeout(400);}
   const retained=await page.evaluate(()=>window.cameraReview.renderer.perspective.stats());
   await page.setViewportSize({width:390,height:844});await page.waitForTimeout(200);
   await page.keyboard.press('Escape');
   await page.screenshot({path:resolve(output,`${game}-mobile-settings.jpg`),type:'jpeg',quality:75});
   const bounds=await page.locator('.naval-view-settings').boundingBox();assert.ok(bounds.x>=0&&bounds.x+bounds.width<=391);
   await page.getByRole('button',{name:'Back to sea',exact:true}).click();
   await page.evaluate(()=>window.cameraReview.renderer.perspective.renderer.getContext().getExtension('WEBGL_lose_context').loseContext());
   await page.waitForFunction(()=>window.cameraReview.renderer.cameraFailed);
   assert.equal(await page.evaluate(()=>window.cameraReview.renderer.cameraController.mode),'p45');
   checks.push({game,ordinaryMovement:true,cameras:2,devicePixelRatio:Number(process.env.CAMERA_DPR??1),pointerPacing,p45CrewTiles,exactCrewTiles,depthReprojectionPixels,preferences,chartReturn:true,retained,contextLossFallback:true});
   await page.evaluate(()=>window.cameraReview.dispose());
  }finally{await page.close();await app.close();}
 }
 assert.deepEqual(errors,[]);
}finally{await writeFile(resolve(output,'verification.json'),JSON.stringify({checks,errors},null,2));await browser.close();}
console.log(JSON.stringify({checks:checks.length,errors}));
