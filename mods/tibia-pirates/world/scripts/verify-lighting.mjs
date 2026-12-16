import {checkSkyAndGroundShadows} from './sky-shadow-review.mjs';
import {installLightingReview} from './light-review-scene.mjs';
import assert from 'node:assert/strict';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createPiratesDev} from '../../dev.mjs';
import {loadMainland} from '../../naval/mainland.mjs';
import {mintWorldTicket} from '../tickets.mjs';
import {reviewBrowser} from '../../naval/scripts/review-browser.mjs';

const output=resolve(process.argv[2]??'build/pirates-lighting-review');await mkdir(output,{recursive:true});
const directory=resolve(output,'saves-'+Date.now()),app=await createPiratesDev({directory,mainland:loadMainland({enabled:true}),worldEnabled:true}),report={};
const streetLamps=process.argv.includes('--street-lamps');
const overlook=process.argv.includes('--overlook');
let browser;const pause=ms=>new Promise(ok=>setTimeout(ok,ms));
try{
 const {port}=await app.listen(0),base='http://127.0.0.1:'+port,c=app.world.store.createCharacter('lighting-review',{name:'Lighting Mariner',sex:'male'}),p=overlook?{x:188.5,y:383.5,z:3.06}:streetLamps?{x:193.5,y:374.5,z:1.205}:{x:213.5,y:369.5,z:1.205};
 const support=app.world.world.land.support(p);assert(support);p.z=support.z;assert(app.world.world.land.clearance(p));app.world.store.change('lighting-review',c.id,d=>{d.position=p;for(const i of d.items)if(i.slot==='left')delete i.slot;d.items.push({uid:'review-torch',parent:'inventory',slot:'left',type:2051,count:1,burnUntil:Math.floor(Date.now()/1000)+600});});
 const secret=await readFile(resolve(directory,'world/local-secret'),'utf8'),ticket=mintWorldTicket({account:'lighting-review',scope:'world',characterId:c.id},secret,Math.floor(Date.now()/1000));
 const entry=await(await fetch(base+'/world/api/enter',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ticket})})).json();assert(entry.token);
 browser=await reviewBrowser(output,{profileDirectory:resolve(output,'chromium'),commandTimeoutMs:90000});await browser.send('Emulation.setDeviceMetricsOverride',{width:1920,height:960,deviceScaleFactor:1,mobile:false});await browser.send('Network.enable');await browser.navigate(base+'/');
 await browser.wait(()=>browser.evaluate("Boolean(document.querySelector('.world-login'))"));
 report.pixels=await browser.evaluate(`(async()=>{
  const T=await import('/pirates/modules/naval/vendor/three/three.module.min.js'),{createSceneryMaterial}=await import('/pirates/modules/fishing/src/world-scenery-view.mjs'),{LandScene,bindLandCutaway}=await import('/pirates/modules/naval/src/land-scene.mjs');
  const canvas=document.createElement('canvas'),renderer=new T.WebGLRenderer({canvas,antialias:false}),scene=new T.Scene(),camera=new T.OrthographicCamera(-1,1,1,-1,.1,10),target=new T.WebGLRenderTarget(8,8),geometry=new T.PlaneGeometry(1,1),textures=[],materials=[],land=new LandScene(scene);
  camera.position.z=3;target.texture.colorSpace=T.SRGBColorSpace;renderer.outputColorSpace=T.SRGBColorSpace;renderer.setSize(8,8,false);renderer.setClearColor(0,0);
  const tex=rgba=>{const t=new T.DataTexture(new Uint8Array(rgba),1,1);t.colorSpace=T.SRGBColorSpace;t.needsUpdate=true;textures.push(t);return t;},albedo=tex([128,96,64,255]),black=tex([0,0,0,255]);
  const split=f=>{const c=new T.Color(128/255,96/255,64/255).convertSRGBToLinear().multiplyScalar(f).convertLinearToSRGB();return tex([Math.round(c.r*255),Math.round(c.g*255),Math.round(c.b*255),255]);};
  materials.push(new T.MeshLambertMaterial({map:albedo,side:T.DoubleSide}),createSceneryMaterial(albedo,black),createSceneryMaterial(black,albedo),createSceneryMaterial(split(.7),split(.3)));
  materials.forEach(m=>bindLandCutaway(m,land.uniform,{clipCeiling:true}));const mesh=new T.Mesh(geometry,materials[0]);scene.add(mesh);
  const hemi=new T.HemisphereLight(0xffffff,0x777777,1),sun=new T.DirectionalLight(0xffffff,1),torch=new T.PointLight(0xffb56b,0,10,2);sun.position.set(1,1,3);torch.position.z=2;scene.add(hemi,sun,torch);
  const samples=[];try{
   for(const [name,h,s,t]of [['day',2,2,0],['night',.2,.1,0],['dark',0,0,0],['torch',0,0,8]]){
    hemi.intensity=h;sun.intensity=s;torch.intensity=t;const pixels=[];
    for(const material of materials){mesh.material=material;renderer.setRenderTarget(target);renderer.clear();renderer.render(scene,camera);const p=new Uint8Array(4);renderer.readRenderTargetPixels(target,4,4,1,1,p);pixels.push([...p]);}samples.push({name,reference:pixels[0],authored:pixels[1],spritePaint:pixels[2],splitPaint:pixels[3]});
   }
   const transparent=createSceneryMaterial(tex([128,96,64,0]),albedo);materials.push(transparent);mesh.material=transparent;renderer.setRenderTarget(target);renderer.clear();renderer.render(scene,camera);const alpha=new Uint8Array(4);renderer.readRenderTargetPixels(target,4,4,1,1,alpha);
   return {samples,transparent:[...alpha]};
  }finally{renderer.setRenderTarget(null);materials.forEach(m=>m.dispose());textures.forEach(t=>t.dispose());geometry.dispose();target.dispose();land.dispose();renderer.dispose();renderer.forceContextLoss();}
 })()`);
 await browser.evaluate(`window.qaPromise=import('/pirates/modules/world/web/client.mjs').then(m=>m.mountWorld({element:document.body,token:${JSON.stringify(entry.token)},characterId:${JSON.stringify(c.id)},onExit(){},onGames(){}})).then(h=>window.qa=h);true`);
 await browser.wait(()=>browser.evaluate('Boolean(window.qa)'));await browser.evaluate("qa.renderer.setCameraMode('third')");
 await browser.wait(()=>browser.evaluate('Boolean(window.qa?.renderer.perspectiveActive&&qa.renderer.perspective.coast?.world.scenery?.stats.instances>100)'));
 await browser.evaluate("qa.renderer.cameraController.distance=10;qa.renderer.cameraController.pitches.third=.45;qa.renderer.setCameraMode('third');true");
 if(streetLamps)await browser.evaluate("qa.renderer.cameraController.yaw=-1.5;qa.renderer.cameraController.distance=6;true");
 await pause(2500);report.views=[];
 for(const sky of ['day','night']){
  await browser.evaluate(`qa.renderer.skyMode=${JSON.stringify(sky)};true`);await pause(1200);await browser.screenshot(sky);
  report.views.push(await browser.evaluate('({mode:qa.renderer.skyMode,scenery:qa.renderer.perspective.coast.world.scenery.stats,coast:qa.renderer.perspective.coast.world.stats,materials:[...qa.renderer.perspective.coast.world.scenery.pages.values()].filter(p=>p.material).map(p=>({emissive:p.material.emissive.getHex(),key:p.material.customProgramCacheKey()}))})'));
  if(streetLamps){
   const probe=await browser.evaluate(`(async()=>{
    const T=await import('/pirates/modules/naval/vendor/three/three.module.min.js'),host=qa.renderer,view=host.perspective,{playerAnchor}=host.worldLights.gpu;
    const {renderer,camera,scene}=view,frame=view.frame,p=host.worldLights.positions(frame.state,frame.alpha)(frame.player);
    const foot=new T.Vector3(p.x,p.z,-p.y).project(camera),w=view.width,h=view.height,old=renderer.getRenderTarget(),target=new T.WebGLRenderTarget(w,h);
    const x=Math.max(0,Math.min(w-144,Math.floor((foot.x+1)*w/2)-72)),y=Math.max(0,Math.min(h-144,Math.floor((foot.y+1)*h/2)-72));
    const enabled=playerAnchor.z;
    const read=()=>{renderer.setRenderTarget(target);renderer.render(scene,camera);const pixels=new Uint8Array(144*144*4);renderer.readRenderTargetPixels(target,x,y,144,144,pixels);return pixels;};
    try{
     const shaded=read();playerAnchor.z=0;const plain=read();
     let darkerPixels=0,peak=0;for(let i=0;i<plain.length;i+=4){const delta=plain[i]-shaded[i];if(delta>1)darkerPixels++;peak=Math.max(peak,delta);}
     return {darkerPixels,peak};
    }finally{playerAnchor.z=enabled;renderer.setRenderTarget(old);target.dispose();}
   })()`);
   report.views.at(-1).playerShadow=probe;assert(probe.darkerPixels>0,'the '+sky+' player projection must visibly darken the actual road');
  }
 }
 if(overlook){
  await browser.wait(()=>browser.evaluate('qa.renderer.floorVisibility.floor===6 && qa.renderer.worldLights.field.lowerFields.get(7)?.presented>0'));
  report.overlook=await browser.evaluate(`(async()=>{
   const T=await import('/pirates/modules/naval/vendor/three/three.module.min.js'),r=qa.renderer,v=r.perspective,g=r.worldLights.gpu;
   const p=qa.state.crew.find(a=>a.id===r.selected).worldPosition,rows=qa.state.fixedLights.filter(l=>l[2]===7&&l[3]===1480);
   const lamp=rows.sort((a,b)=>Math.hypot(a[0]-p.x,a[1]-p.y)-Math.hypot(b[0]-p.x,b[1]-p.y))[0];
   const camera=new T.OrthographicCamera(-4,4,4,-4,.1,40),target=new T.WebGLRenderTarget(96,96),old=v.renderer.getRenderTarget(),last=g.floors.y;
   camera.position.set(lamp[0],10,-lamp[1]);camera.up.set(0,0,-1);camera.lookAt(lamp[0],1.205,-lamp[1]);
   const render=()=>{const data=new Uint8Array(96*96*4);v.renderer.setRenderTarget(target);v.renderer.render(v.scene,camera);v.renderer.readRenderTargetPixels(target,0,0,96,96,data);return data;};
   try{const lit=render();g.floors.y=g.floors.x;const off=render();let brighter=0;for(let i=0;i<lit.length;i+=4)if(lit[i]>off[i]+2)brighter++;
    return {brighter,fixtures:rows.length,range:r.floorVisibility.range,lamp};
   }finally{g.floors.y=last;v.renderer.setRenderTarget(old);target.dispose();}
  })()`);assert(report.overlook.brighter>10,'the actual road must receive its lights when viewed from upstairs');
 }
 if(streetLamps){
  // The pole's collider stays at its native coordinates even when the editor moves its light.
  const nativeLamp=app.world.world.atlas.data.fixedLights.find(([x,y,f,type])=>x===196.5&&y===373.5&&f===7&&type===1480);
  assert(nativeLamp,'Expected the native street lamp on the reported road.');
  report.streetLamp=await browser.evaluate(`(async()=>{
   const {WorldLightField}=await import('/pirates/modules/world/web/light-field.mjs'),field=new WorldLightField(),world=qa.renderer.landClient.world;
   const lamp=${JSON.stringify(nativeLamp)};
   const p={x:lamp[0],y:lamp[1],z:1.205},actor={id:'probe',worldPosition:p},state={crew:[actor],fixedLights:[lamp],events:[],time:0};
   const pole='prop:196:373:7:1480',data=world.geometry.query(p.x,p.y,p.x,p.y,p.z-.05,p.z+2);
   const collision=data.solids.some(r=>r[7]===pole&&world.solid(r,data,{z:p.z,floor:7}));
   for(let i=0;i<1000;i++){field.update({state,player:actor,point:p,getPosition:a=>a.worldPosition,world,sun:{day:1,sunX:.5,sunY:.8,sunZ:-.6,storm:0},now:100});if(!field.job)break;}
   const c=field.image.getContext('2d'),px=64+(p.x-field.center.x)*4,py=64+(p.y-field.center.y)*4;
   const alpha=[[0,0],[4,0],[-4,0],[0,4],[0,-4]].map(([dx,dy])=>c.getImageData(px+dx,py+dy,1,1).data[3]);
   return {collision,shadowCaster:field.solids.some(r=>r[7]===pole),alpha};
  })()`);
  assert(report.streetLamp.collision,'the pole must keep its physical collision');
  assert(report.streetLamp.alpha.every(a=>a>60),'the street lamp must light its center and all four sides');
  assert.equal(report.streetLamp.shadowCaster,false,'the lamp pole must stay out of local and solar shadow geometry');
 }
 for(const sample of report.pixels.samples)for(const kind of ['authored','spritePaint','splitPaint'])for(let i=0;i<3;i++)assert(Math.abs(sample[kind][i]-sample.reference[i])<=1,kind+' follows reference Lambert light in '+sample.name);
 assert.equal(report.pixels.transparent[3],0,'lighting retains source alpha');
 assert(report.pixels.samples.find(s=>s.name==='night').spritePaint[0]<report.pixels.samples.find(s=>s.name==='day').spritePaint[0]);
 report.floorSpill=await browser.evaluate(`(async()=>{
  const {WorldLightField}=await import('/pirates/modules/world/web/light-field.mjs');
  const {landFloorHeight}=await import('/pirates/modules/naval/src/land-surfaces.mjs');
  const field=new WorldLightField(),p={x:0,y:0,z:landFloorHeight(7)},player={id:'me',groundSurface:{floor:7}};
  const state={fixedLights:[[0,0,7,1480]],crew:[],time:0},surfaces=[];
  const world={geometry:{collisionRevision:0,query:()=>({surfaces})}};
  let now=0;
  const warm=()=>{for(let i=0;i<80;i++)field.updateVisible({state,world,player,point:p,sun:{sunY:-1},getPosition:a=>a.worldPosition,now:now+=100},{first:0,last:9,localCutaway:true});};
  const alpha=(floor,x)=>{const layer=floor===7?field:field.lowerFields.get(floor);return layer?.image.getContext('2d').getImageData(64+x*4,64,1,1).data[3]??0;};
  warm();const same=alpha(7,0),above=alpha(6,0),below=alpha(8,0),far=alpha(3,0);
  for(const floor of [6,7])surfaces.push({r:[-8,-8,8,16,landFloorHeight(floor),0,0,0,0,floor]});
  world.geometry.collisionRevision++;warm();
  return {same,above,below,far,aboveCovered:alpha(6,-2),aboveOpen:alpha(6,2),belowCovered:alpha(8,-2),belowOpen:alpha(8,2)};
 })()`);
 const spill=report.floorSpill;
 assert(spill.same>spill.above&&spill.above>20&&spill.below>20&&spill.far===0,JSON.stringify(spill));
 assert(spill.aboveCovered===0&&spill.belowCovered===0&&spill.aboveOpen>15&&spill.belowOpen>10,JSON.stringify(spill));
 report.occlusion=await browser.evaluate(`(async()=>{
  const {WorldLightField}=await import('/pirates/modules/world/web/light-field.mjs'),f=new WorldLightField(),z=1.205;
  const p={x:0,y:0,z},a={id:'me',light:'right',facing:0,worldPosition:p},state={crew:[a],time:0,events:[]};
  const door=[1,-2,.2,4,z,z+1.7,1,'door'],world={geometry:{query:()=>({solids:[door],surfaces:[{r:[-6,-6,12,12,z,0,0,0,0,7]}]})},doorRevision:0,solid:()=>!world.open};
  const sun={day:1,sunX:.5,sunY:.7,sunZ:-.5,storm:0},update=t=>{for(let i=0;i<100;i++){f.update({state,player:a,point:p,getPosition:o=>o.worldPosition,world,sun,now:t});if(!f.job)break;}};
  const pixel=(x,y)=>f.image.getContext('2d').getImageData(64+x*4,64+y*4,1,1).data[3];
  update(100);const closed=pixel(2,0);world.open=true;world.doorRevision++;update(200);const open=pixel(2,0);
  world.open=false;world.doorRevision++;state.fixedLights=[[3,0,7,2059]];update(300);const second=pixel(2,0);
  state.fixedLights=[];door[5]=z+.42;world.doorRevision++;update(400);const nearShadow=pixel(1.5,0),pastCrate=pixel(2.5,0);
  a.light=null;update(500);const extinguished=pixel(0,0);
  const sunPixel=()=>f.shade.getContext('2d').getImageData(72,64,1,1).data[3];
  sun.sunX=-.6;sun.sunY=.8;update(600);const highSun=sunPixel();
  sun.sunY=.2;update(700);const lowSun=sunPixel();
  a.groundSurface={floor:8};update(800);const underground=f.sunAlpha;
  return {closed,open,second,nearShadow,pastCrate,extinguished,highSun,lowSun,underground};
 })()`);const o=report.occlusion;assert.equal(o.closed,0);assert(o.open>20&&o.second>20&&o.pastCrate>o.nearShadow);assert.equal(o.extinguished,0);assert(o.lowSun>o.highSun);assert.equal(o.underground,0);
 report.actorProjection=await browser.evaluate(`(async()=>{
  const T=await import('/pirates/modules/naval/vendor/three/three.module.min.js'),{WorldLightView}=await import('/pirates/modules/world/web/world-light-view.mjs');
  const renderer=qa.renderer.perspective.renderer,scene=new T.Scene(),host={presentation:{value:{quality:'low'}}},lampView=new WorldLightView(host),field=lampView.field;
  const z=1.205,p={x:0,y:0,z},actor={id:'player',worldPosition:p},state={crew:[actor],ships:[],time:0};
  const world={geometry:{query:()=>({surfaces:[{r:[-5,-5,10,10,z,0,0,0,0,7]}]})}},sun={day:1,sunX:1,sunY:.6,sunZ:0,storm:0};
  const material=new T.MeshLambertMaterial(),ground=new T.Mesh(new T.PlaneGeometry(8,8),material);
  ground.rotation.x=-Math.PI/2;ground.position.y=z;scene.add(ground,new T.AmbientLight(0xffffff,1));
  host.landClient={world};
  const view={scene,renderer,sun:new T.DirectionalLight(),hemi:new T.HemisphereLight(),environment:{state:sun,shared:{uAmbientExposure:{value:1}}},rigidObjects:[],renderBatches:new Map()},target=new T.WebGLRenderTarget(128,128),oldTarget=renderer.getRenderTarget();
  const camera=new T.OrthographicCamera(-4,4,4,-4,.1,20);camera.position.set(0,z+6,0);camera.up.set(0,0,-1);camera.lookAt(0,z,0);
  lampView.prepareMaterials(view,[ground]);const gpu=lampView.gpu;gpu.bounds.value.set(0,0,z,1);
  function render(){renderer.setRenderTarget(target);renderer.render(scene,camera);const pixels=new Uint8Array(128*128*4);renderer.readRenderTargetPixels(target,0,0,128,128,pixels);return pixels;}
  function sample(now){
   do{lampView.perspective(view,{state,player:actor,playerWorld:p,alpha:1,now});}while(field.job);
   const shaded=render(),enabled=gpu.playerAnchor.z;gpu.playerAnchor.z=0;const lit=render();gpu.playerAnchor.z=enabled;
   const sides=[0,0];for(let y=55;y<73;y++)for(let x=8;x<120;x++){const i=(128*y+x)*4;if(Math.abs(x-63.5)>3&&lit[i]-shaded[i]>3)sides[Number(x>=64)]++;}
   return sides;
  }
  try{
   const daylight=sample(100),townVersion=field.version,shapeVersion=gpu.playerShade.version,frames=[];
   const native=document.createElement('canvas');native.width=native.height=128;
   const p45={canvas:native,ctx:native.getContext('2d'),nativeFloorItems:[{floor:7,nativeOrder:{base:true}}],unit:16,camera:{zoom:1},landClient:{world},project:(x,y)=>({x:64+16*x,y:64-16*y})};
   const centroid=(pixels,weight)=>{let sum=0,total=0;for(let i=0;i<pixels.length;i+=4){const w=weight(i);sum+=(i/4%128)*w;total+=w;}return sum/total;};
   for(let i=0;i<5;i++){
    p.x=i/8;const now=101+16*i;
    lampView.perspective(view,{state,player:actor,playerWorld:p,alpha:1,now});
    const shaded=render();gpu.playerAnchor.z=0;const lit=render();gpu.playerAnchor.z=1;
    const items=[];field.drawP45(p45,items,sun,actor,state,a=>a.worldPosition,now,[],p);
    p45.ctx.clearRect(0,0,128,128);for(const item of items)item.draw();
    const pixels=p45.ctx.getImageData(0,0,128,128).data;
    frames.push({gpu:centroid(lit,n=>Math.max(0,lit[n]-shaded[n])),native:centroid(pixels,n=>pixels[n+3]),
     cached:townVersion===field.version&&gpu.playerShade.version===shapeVersion});
   }
   p.x=0;sun.day=0;sun.sunY=-1;state.fixedLights=[[-1.5,0,7,1480]];const westLamp=sample(300);
   state.fixedLights=[[1.5,0,7,1480]];const eastLamp=sample(500);state.fixedLights=[];const dark=sample(700);
   state.crew=[actor,...Array.from({length:24},(_,i)=>({id:'probe'+i,worldPosition:{x:i%6-3,y:Math.floor(i/6)-2,z}}))];
   state.fixedLights=Array.from({length:32},(_,i)=>[i%8*1.5-5,Math.floor(i/8)*2-3,7,1480]);
   const timings=[];let clock=1000;
   for(let i=0;i<88;i++){
    for(const a of state.crew)a.worldPosition.x+=.025;
    const start=performance.now();field.update({state,player:actor,point:p,getPosition:a=>a.worldPosition,world,sun,now:clock});clock+=100;
    if(i>=24)timings.push(performance.now()-start);
   }
   timings.sort((a,b)=>a-b);
   const movingFieldMs={median:timings[31],p95:timings[60],p99:timings[63],actors:state.crew.length,fixtures:state.fixedLights.length};
   const {landFloorHeight}=await import('/pirates/modules/naval/src/land-surfaces.mjs');
   const upper=landFloorHeight(6);
   ground.position.y=upper+.2;scene.children.find(o=>o.isAmbientLight).intensity=.03;
   view.floorVisibility={localCutaway:true,first:6,last:7};
   p.x=0;p.y=0;state.crew=[];state.fixedLights=[[0,0,7,1480]];
   for(let i=0;i<40;i++)lampView.perspective(view,{state,player:actor,playerWorld:p,alpha:1,now:20000+i*130});
   const middle=(64*128+64)*4,litUpper=render()[middle];
   gpu.bounds.value.w=0;const unlitUpper=render()[middle];
   return {litUpper,unlitUpper,daylight,westLamp,eastLamp,dark,frames,circles:qa.renderer.perspective.landShadows?.size??0,
    movingFieldMs};
  }finally{renderer.setRenderTarget(oldTarget);lampView.release();ground.geometry.dispose();material.dispose();target.dispose();}
 })()`);
 const {daylight,westLamp,eastLamp,dark,circles,litUpper,unlitUpper}=report.actorProjection;
 assert(litUpper>unlitUpper+10,'a fixture on floor 7 must brighten a mesh on floor 6');
 assert(daylight[0]>0&&daylight[1]===0);assert(westLamp[0]===0&&westLamp[1]>0);
 assert(eastLamp[0]>0&&eastLamp[1]===0);assert.deepEqual(dark,[0,0]);assert.equal(circles,0);
 for(const [i,frame] of report.actorProjection.frames.entries()){
  assert(frame.cached,'translation must reuse the town and player shadow textures');
  for(const camera of ['gpu','native'])assert(Math.abs(frame[camera]-report.actorProjection.frames[0][camera]-2*i)<.1,'the '+camera+' shadow must follow every rendered step');
 }
 report.nativeLayer=await browser.evaluate(`(async()=>{
  const {WorldLightField}=await import('/pirates/modules/world/web/light-field.mjs'),f=new WorldLightField();f.allocate();f.p45Image=f.image;
  const host={canvas:document.createElement('canvas'),nativeFloorItems:[{floor:7,nativeOrder:{base:true}},{floor:6,maskLight:c=>c.fillRect(24,0,8,32)}]};
  f.image.getContext('2d').fillStyle='red';f.image.getContext('2d').fillRect(0,0,128,128);
  f.presentGround(host,7,{x:0,y:32},4,100,[]);
  const sample=(x,y)=>[...f.surface.getContext('2d').getImageData(x,y,1,1).data];
  const result={ground:sample(4,12),covered:sample(28,12),presentedAt:f.surfaceAt};f.surface.remove();return result;
 })()`);assert.deepEqual(report.nativeLayer,{ground:[255,0,0,255],covered:[0,0,0,0],presentedAt:100});
 await browser.evaluate(`(async()=>{const T=await import('/pirates/modules/naval/vendor/three/three.module.min.js'),old=T.Material.prototype.dispose;window.lightDisposals=[];
 T.Material.prototype.dispose=function(){const v=window.qa?.renderer?.perspective;
 if(v?.programs.pending&&v.renderer.properties.has(this)){if(lightDisposals.length>=30)lightDisposals.shift();lightDisposals.push({material:this.type,name:this.name,stack:new Error().stack.slice(0,800)});}
 return old.call(this);};})()`);
 report.gpu=await browser.evaluate("(()=>{const gl=qa.renderer.perspective.renderer.getContext(),ext=gl.getExtension('WEBGL_debug_renderer_info');return ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER)})()");
 report.cameras={};await browser.evaluate('window.lightingReview=('+installLightingReview.toString()+')(qa);true');
 for(const mode of ['aligned','third']){
  await browser.evaluate("qa.renderer.setCameraMode("+JSON.stringify(mode)+")");
  await browser.wait(()=>browser.evaluate("qa.renderer.cameraController.mode==="+JSON.stringify(mode)+"&&!qa.renderer.cameraController.transition"));
  await pause(450);await browser.screenshot('torch-'+mode);
  const active=await browser.evaluate("({field:qa.renderer.worldLights.field.version,hand:qa.state.crew.find(a=>a.id===qa.renderer.selected)?.light,fixtures:qa.state.fixedLights.length,layerVisible:Boolean(qa.renderer.worldLights.field.surface&&!qa.renderer.worldLights.field.surface.hidden),casters:qa.renderer.worldLights.gpu?.proxy.count})");
  assert.equal(active.hand,'left');assert.equal(active.layerVisible,false);assert(active.field>0);report.cameras[mode]=active;
  if(mode==='aligned'){
   await browser.evaluate("document.querySelector('[data-settings]').click();document.querySelector('[name=worldLighting]').click();true");
   await browser.wait(()=>browser.evaluate("!qa.renderer.worldLights.field.enabled&&!qa.renderer.perspective.sun.castShadow"));
   assert.equal(await browser.evaluate("JSON.parse(localStorage.getItem('pirates.world.graphics.v1')).worldLighting"),false);
   await browser.evaluate("document.querySelector('[name=worldLighting]').click();document.querySelector('.naval-view-settings').close();true");
   await browser.wait(()=>browser.evaluate("qa.renderer.worldLights.field.enabled&&qa.renderer.perspective.sun.castShadow"));
   report.graphicsTogglePassed=true;
  }
 }
 await browser.evaluate("qa.renderer.skyMode='day';qa.renderer.cameraController.distance=2;qa.renderer.cameraController.pitches.third=-.55;true");
 await browser.wait(()=>browser.evaluate("qa.renderer.perspective.renderedPitch<-.35 && qa.renderer.perspective.sceneReady"));
 const maskLayout=()=>browser.evaluate(`(()=>{const f=qa.renderer.worldLights.field,s=f.surface,r=s?.getBoundingClientRect();return {hidden:s?.hidden??true,painted:!!s?.isConnected&&r.width>0&&r.height>0&&getComputedStyle(s).display!=='none',pitch:qa.renderer.perspective.renderedPitch};})()`);
 report.skyView=await maskLayout();await browser.screenshot('sky-look-up');
 const skyTest='('+checkSkyAndGroundShadows.toString()+')(qa.renderer.perspective,qa.renderer.worldLights.gpu.proxy)';
 report.shadowChecks=await browser.evaluate(skyTest);
 // The shared naval canvas stylesheet can also be present in an embedded game.
 await browser.evaluate("window.canvasHostStyle=document.createElement('style');canvasHostStyle.textContent='canvas { display:block; width:100%; height:100% }';document.head.append(canvasHostStyle);true");
 report.embeddedSkyView=await maskLayout();await browser.screenshot('sky-embedded');
 await browser.evaluate("canvasHostStyle.remove();qa.renderer.cameraController.pitches.third=.45;qa.renderer.cameraController.distance=10;true");
 assert(report.shadowChecks.groundProbes.every(p=>p.shaded+15<p.lit&&Math.abs(p.lit-p.unshadowed)<5),'the same ground point must stay shadowed from both viewpoints');
 assert(report.shadowChecks.groundProbes.every(p=>p.filterDifferences===0),'directional shadows must match the reference filter at every pixel');
 assert.equal(report.shadowChecks.backlitDifferences,0,'backlit ground must match the reference at every pixel');
 assert(report.shadowChecks.coverage.every(view=>view.exposed===0),'the sky must cover the entire background at every pitch and yaw');
 assert.equal(report.skyView.painted,false,'the P45 mask must be absent when looking up in 3D');
 assert.equal(report.embeddedSkyView.painted,false,'host canvas CSS must not paint the P45 mask over the 3D sky');
 if(process.argv.includes('--bench')){
  await browser.evaluate("qa.renderer.skyMode='day'");
  for(const mode of ['aligned','third']){
   await browser.evaluate("qa.renderer.setCameraMode("+JSON.stringify(mode)+")");
   await browser.wait(()=>browser.evaluate("qa.renderer.cameraController.mode==="+JSON.stringify(mode)+"&&!qa.renderer.cameraController.transition"));
   const trials=[];
   for(const on of [false,true,true,false]){
    const profile=process.argv.includes('--profile')&&trials.length===2;
    if(profile){await browser.send('Profiler.enable');await browser.send('Profiler.start');}
    trials.push({on,...await browser.evaluate('lightingReview.measure('+on+')')});
    if(profile){const result=await browser.send('Profiler.stop');await writeFile(resolve(output,mode+'.cpuprofile'),JSON.stringify(result.profile));await browser.send('Profiler.disable');}
   }
   const delta=metric=>trials.reduce((sum,t)=>sum+(t.on?1:-1)*t[metric].p95,0)/2;
   report.cameras[mode].benchmark={trials,addedCpuP95:delta('cpuMs'),addedIntervalP95:delta('frameIntervalMs')};
   console.log(mode+' paired added p95 CPU '+delta('cpuMs').toFixed(2)+' ms, frame interval '+delta('frameIntervalMs').toFixed(2)+' ms');
  }
 }
 await browser.evaluate('lightingReview.restore();true');
 const world=app.world.world,revision=world.character(c.id).inventoryRevision;
 world.command(c.id,{action:'transfer-item',uid:'review-torch',count:1,from:{kind:'inventory',parent:'inventory'},to:{kind:'inventory',parent:'inventory',slot:'right'},sourceRevision:revision,destinationRevision:revision,receipt:'review-right-hand'});
 const hand="qa.state.crew.find(a=>a.id===qa.renderer.selected)?.light";
 await browser.wait(()=>browser.evaluate(hand+"==='right'"));
 world.command(c.id,{action:'use-light',uid:'review-torch',receipt:'review-extinguish'});
 await browser.wait(()=>browser.evaluate('!('+hand+')'));report.equipmentTransitions=['left','right','extinguished'];
 if(overlook){
  world.place(world.active(c.id),{x:168.5,y:379.5,z:1.205});
  await browser.wait(()=>browser.evaluate('qa.renderer.floorVisibility.floor===7 && Math.abs(qa.renderer.perspective.frame.playerWorld.x-168.5)<.5 && qa.renderer.perspective.environment.waterUniforms.uDryWindow.value.z>0'));
  await pause(2500);
  report.shaft=await browser.evaluate(`(async()=>{
   const T=await import('/pirates/modules/naval/vendor/three/three.module.min.js'),v=qa.renderer.perspective;
   const camera=new T.OrthographicCamera(-.18,.18,.18,-.18,.1,20),target=new T.WebGLRenderTarget(48,48),old=v.renderer.getRenderTarget(),bounds=v.environment.waterUniforms.uDryWindow.value,span=bounds.z;
   const oceanPlaneVisible=v.oceanPlane.visible,oceanPosition=v.oceanPlane.position.clone(),ramp=v.landScene.mesh,ray=new T.Raycaster(new T.Vector3(170.5,5,-379.14),new T.Vector3(0,-1,0));
   const hit=ray.intersectObject(ramp)[0];camera.position.copy(ray.ray.origin);camera.up.set(0,0,-1);camera.lookAt(170.5,-1,-379.14);
   const render=()=>{v.renderer.setRenderTarget(target);v.renderer.render(v.scene,camera);const a=new Uint8Array(48*48*4);v.renderer.readRenderTargetPixels(target,0,0,48,48,a);return a;};
   const diff=(a,b)=>a.reduce((n,v,i)=>n+Number(i%4===0&&Math.abs(v-b[i])>2),0);
   try{const open=render();ramp.visible=false;const noRamp=render();ramp.visible=true;v.water.visible=false;const dry=render();v.water.visible=true;v.oceanPlane.position.set(170.5,0,-379.14);v.oceanPlane.visible=true;bounds.z=0;const flooded=render();
    return {rampHeight:hit?.point.y,range:v.floorVisibility.range,rampPixels:diff(open,noRamp),oceanInOpening:diff(open,dry),oldOceanPixels:diff(dry,flooded)};
   }finally{bounds.z=span;v.oceanPlane.position.copy(oceanPosition);v.oceanPlane.visible=oceanPlaneVisible;ramp.visible=true;v.water.visible=true;v.renderer.setRenderTarget(old);target.dispose();}
  })()`);assert(report.shaft.rampHeight<0);assert(report.shaft.rampPixels>10);assert.equal(report.shaft.oceanInOpening,0);assert(report.shaft.oldOceanPixels>10);
  await browser.screenshot('surface-opening-third');
  await browser.evaluate("qa.renderer.setCameraMode('aligned')");await browser.wait(()=>browser.evaluate("qa.renderer.cameraController.mode==='aligned'&&!qa.renderer.cameraController.transition&&qa.renderer.perspectiveActive"));
  await browser.screenshot('surface-opening-p45-3d');
  await browser.evaluate("qa.renderer.setCameraMode('third')");await browser.wait(()=>browser.evaluate("qa.renderer.perspectiveActive"));
  world.place(world.active(c.id),{x:204.5,y:385.5,z:1.205});
  await browser.wait(()=>browser.evaluate("qa.renderer.perspectiveActive && Math.abs(qa.renderer.perspective.frame.playerWorld.x-204.5)<.25 && qa.renderer.perspective.coast.world.chunks.some(m=>m.userData.support?.floors.includes(8)&&m.visible)"));
  await pause(2500);
  report.hole=await browser.evaluate(`(async()=>{
   const T=await import('/pirates/modules/naval/vendor/three/three.module.min.js'),v=qa.renderer.perspective,map=v.environment.dryMap;
   const bounds=v.environment.waterUniforms.uDryWindow.value,i=(386-bounds.y)*bounds.z+204-bounds.x;
   const ray=new T.Raycaster(new T.Vector3(204.5,4,-386.5),new T.Vector3(0,-1,0));
   const terrain=ray.intersectObjects(v.coast.world.chunks.filter(m=>m.visible&&m.userData.support),false);
   return {dry:map.image.data[2*i],below:terrain.some(h=>Math.abs(h.point.y+.65)<.05),range:v.floorVisibility.range};
  })()`);assert.equal(report.hole.dry,255);assert(report.hole.below,'the plain surface hole must expose actual cave terrain');
  world.place(world.active(c.id),{x:153.5,y:372.5,z:-.65});
  await browser.wait(()=>browser.evaluate('qa.renderer.floorVisibility.floor===8 && Math.abs(qa.renderer.perspective.frame.playerWorld.x-153.5)<.25'));
  await browser.evaluate("qa.renderer.setCameraMode('aligned')");
  const roomProbe=async()=>{
   const T=await import('/pirates/modules/naval/vendor/three/three.module.min.js');
   const {LAND_SLAB_THICKNESS}=await import('/pirates/modules/naval/src/land-surfaces.mjs');
   const v=qa.renderer.perspective,regions=[...v.coast.world.regions.values()],x=152.5,y=372.5;
   const ray=new T.Raycaster(new T.Vector3(x,.3,-y),new T.Vector3(0,-1,0));
   const hits=ray.intersectObjects(regions.flatMap(r=>r.chunks),false);
   const top=floor=>hits.find(h=>h.object.geometry.attributes.sourceFloor?.getX(h.face.a)===floor)?.point.y;
   const floor=top(8),wall=top(9);if(floor==null||wall==null)return null;
   const target=new T.WebGLRenderTarget(48,48),old=v.renderer.getRenderTarget(),camera=new T.OrthographicCamera(-.18,.18,.18,-.18,.05,5);
   camera.position.copy(ray.ray.origin);camera.up.set(0,0,-1);camera.lookAt(x,-1,-y);
   const last=regions.map(r=>r.floorUniform.value.y);
   const read=()=>{v.renderer.setRenderTarget(target);v.renderer.render(v.scene,camera);const pixels=new Uint8Array(48*48*4);v.renderer.readRenderTargetPixels(target,0,0,48,48,pixels);return pixels;};
   try{
    const open=read();for(const r of regions)r.floorUniform.value.y=8;
    const hidden=read();let changed=0;
    for(let i=0;i<open.length;i+=4)if(open[i]!==hidden[i]||open[i+1]!==hidden[i+1]||open[i+2]!==hidden[i+2])changed++;
    return {tile:[x,y],floor,wall,gap:floor-LAND_SLAB_THICKNESS-wall,lowerWallPixels:changed};
   }finally{regions.forEach((r,i)=>r.floorUniform.value.y=last[i]);v.renderer.setRenderTarget(old);target.dispose();}
  };
  await browser.wait(async()=>Boolean(report.caveRoom=await browser.evaluate('('+roomProbe.toString()+')()')));
  assert(report.caveRoom.gap>=.00999,'the cave wall must clear the slab underside by at least 1 cm');
  assert.equal(report.caveRoom.lowerWallPixels,0,'the floor-9 earth cap must not show through the floor-8 room');
  await browser.screenshot('floor-8-room-aligned');
 }
 report.pendingDisposals=await browser.evaluate('window.lightDisposals');
 assert.equal(report.pendingDisposals.filter(d=>d.stack.includes('disposeHeroSurface')).length,0,'removed heroes retain compiling materials');
 report.errors=browser.events.filter(e=>e.method==='Runtime.exceptionThrown').map(e=>e.params.exceptionDetails);
 report.consoleErrors=browser.events.filter(e=>e.method==='Runtime.consoleAPICalled'&&e.params.type==='error').map(e=>e.params.args.map(a=>a.value??a.description));
 report.resources=browser.events.filter(e=>e.method==='Network.responseReceived'&&e.params.response.status>=400).map(e=>({url:e.params.response.url,status:e.params.response.status}));
 assert.deepEqual(report.errors,[]);assert.deepEqual(report.consoleErrors,[]);assert.deepEqual(report.resources,[]);report.visualChecksPassed=true;
 if(process.argv.includes('--bench')){report.withinFrameBudget=Object.values(report.cameras).every(c=>c.benchmark.addedCpuP95<=2&&c.benchmark.addedIntervalP95<=2);if(!report.withinFrameBudget)process.exitCode=1;}
 report.passed=report.withinFrameBudget!==false;
}catch(error){report.error=error.stack;report.diagnostics=browser?.events.filter(e=>e.method==='Runtime.exceptionThrown'||e.method==='Log.entryAdded'||e.method==='Runtime.consoleAPICalled'&&e.params.type==='error').slice(-8).map(e=>JSON.stringify(e.params).slice(0,1200));process.exitCode=1;console.error(error.message);}
finally{await writeFile(resolve(output,'report.json'),JSON.stringify(report,null,2));await browser?.close();await app.close();}
console.log(JSON.stringify(report));
