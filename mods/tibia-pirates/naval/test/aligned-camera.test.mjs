import test from 'node:test';
import assert from 'node:assert/strict';
import {CameraController} from '../src/camera.mjs';
import {ShipWarsRenderer} from '../src/renderer.mjs';
import {WorldControls} from '../../world/web/game-controls.mjs';
import {installCanvas} from './helpers/canvas.mjs';
import * as T from '../vendor/three/three.module.min.js';
import {PerspectiveRenderer} from '../../fishing/src/perspective-renderer.mjs';
import {bridgeP45Projection} from '../../fishing/src/camera-projection.mjs';
import {defaultControls} from '../../world/web/controls.mjs';
import {HeroAppearancePainter,HERO_RASTER} from '../src/hero-appearance.mjs';

test('the free diving camera stays on the swimmer side of a rock foundation',()=>{
 const view=Object.create(PerspectiveRenderer.prototype);
 view.camera=new T.PerspectiveCamera(55,1.5,.05,200);
 view.eye=new T.Vector3(10,-1,-10);
 const land={sweep:(a,b)=>({t:(9.5-a.y)/(b.y-a.y)})};
 view.host={landClient:{world:land}};
 const pose={mode:'third',pitch:.35,yaw:0,arm:4,p45Mix:0};
 const frame={playerWorld:{x:10,y:10,z:-1},player:{water:{floor:7,diving:true,surfaceZ:.65}}};
 view.positionCamera(pose,frame);
 assert(-view.camera.position.z>9.5,'the lens must stay in front of the rock');
 assert(view.camera.position.distanceTo(view.eye)>.1,'leave space to view the swimmer');
 land.sweep=()=>null;view.positionCamera(pose,frame);
 assert(-view.camera.position.z<7,'the normal orbit returns in open water');
});

test('C holds the fully visible P45 projection until the next press from either endpoint',()=>{
 for(const start of ['p45','third']){
  const c=new CameraController();c.cardinal=true;c.select(start,0);c.sample(1);c.cycle(2);
  assert.equal(c.mode,'aligned');assert(c.transition.duration<=.2);const held=c.sample(3);assert.equal(held.opacity,1);assert.equal(held.p45Mix,1);assert.equal(c.transition,null);
  c.look(100,90);c.zoom(300);assert.deepEqual(c.sample(30),held,'usable stop must not rotate, zoom its orbit or complete itself');
  c.cycle(31);assert.equal(c.mode,start==='p45'?'third':'p45');c.sample(32);assert.equal(c.transition,null);
 }
});

test('the held camera returns from Map and forced water camera with its second C destination intact',()=>{
 const c=new CameraController();c.cardinal=true;c.cycle(0);c.sample(1);c.setChart(true,2);c.sample(3);c.setChart(false,4);assert.equal(c.sample(5).mode,'aligned');
 c.observe({id:'world',time:1,actor:{water:{},respawnSerial:0}},6);assert.equal(c.mode,'third');c.cycle(7);assert.equal(c.mode,'third');
 c.observe({id:'world',time:2,actor:{respawnSerial:1}},8);assert.equal(c.sample(9).mode,'aligned');c.cycle(10);assert.equal(c.mode,'third');
});

test('the held 3D camera uses P45 control bindings while retaining 3D picking',()=>{
 const controls=Object.create(WorldControls.prototype);controls.renderer={perspectiveActive:true,cameraController:{mode:'aligned'}};
 assert.equal(controls.mode,'p45');controls.renderer.cameraController.mode='third';assert.equal(controls.mode,'third');
});

test('another C press during the camera fade can finish switching while movement is locked',()=>{
 let presses=0;const controls=Object.assign(Object.create(WorldControls.prototype),{renderer:{perspectiveActive:false,cameraInputLocked:true,cameraController:{mode:'aligned'}},config:defaultControls(),root:{querySelectorAll:()=>[],querySelector:()=>null},getActor:()=>({dead:false}),enabled:()=>false,camera:()=>presses++});
 controls.keyDown({code:'KeyC',target:{closest:()=>false},preventDefault(){}});assert.equal(presses,1);
 controls.renderer.entryLoading=true;controls.keyDown({code:'KeyC',target:{closest:()=>false},preventDefault(){}});assert.equal(presses,1,'world entry remains blocked');
});

test('MMO C loads the held view, stays playable, then finishes both legs without a new context',async t=>{
 const b=installCanvas(t),r=new ShipWarsRenderer(b.makeCanvas(),{},{useWorker:false,cardinalCamera:true});t.after(()=>r.dispose());let creates=0,draws=0;
 await r.enableCameras(()=>{},{createPerspective:async()=>{creates++;return {canvas:{style:{}},eye:{},coast:{world:{stats:{ready:true,chunks:1},readyNear:()=>true}},async warmup(){},render(){draws++;},dispose(){}};}});r.selected='p';
 let now=performance.now();const frame=()=>({state:{id:'world',time:1,phase:'live',crew:[{id:'p'}]},u:32,now});
 await r.cycleCameraMode();r.renderAlternate(frame());now+=1000;r.renderAlternate(frame());assert.equal(r.cameraController.mode,'aligned');assert.equal(r.cameraPose.p45Mix,1);assert.equal(r.cameraPose.opacity,1);assert.equal(r.cameraInputLocked,false);assert.equal(r.perspectiveActive,true);assert.equal(r.cameraInput(1,0),null);
 now+=5000;r.renderAlternate(frame());assert.equal(r.cameraController.mode,'aligned');await r.cycleCameraMode();now+=1000;r.renderAlternate(frame());assert.equal(r.cameraController.mode,'third');
 await r.cycleCameraMode();now+=1000;r.renderAlternate(frame());assert.equal(r.cameraController.mode,'aligned');await r.cycleCameraMode();now+=1000;r.renderAlternate(frame());assert.equal(r.cameraController.mode,'p45');assert.equal(creates,1);assert(draws>0);
});

test('a cold login at sea can enter 3D with no nearby terrain mesh',async t=>{
 const b=installCanvas(t),r=new ShipWarsRenderer(b.makeCanvas(),{},{modelsOnly:true,useWorker:false,cardinalCamera:true});
 t.after(()=>r.dispose());
 let near=false;
 const world={stats:{ready:true,chunks:0,pendingChunks:7},readyNear:()=>near};
 const view={canvas:{style:{}},eye:{},coast:{world},sceneReady:false,async warmup(){},render(){},dispose(){}};
 await r.enableCameras(()=>{},{createPerspective:async()=>view});
 await r.setCameraMode('aligned');r.selected='p';
 const draw=()=>r.renderAlternate({state:{id:'world',time:1,phase:'live',crew:[{id:'p'}]},u:32,now:performance.now()});
 view.sceneReady=true;draw();assert(r.perspectivePreparing,'wait for nearby world data');
 near=true;view.sceneReady=false;draw();assert(r.perspectivePreparing,'wait for the scene to render');
 view.sceneReady=true;draw();assert.equal(r.perspectivePreparing,false,'open water needs no land mesh');
});

test('double C during a cold GPU load queues the other endpoint without creating another context',async t=>{
 const b=installCanvas(t),r=new ShipWarsRenderer(b.makeCanvas(),{},{useWorker:false,cardinalCamera:true});t.after(()=>r.dispose());let finish,creates=0;
 await r.enableCameras(()=>{},{createPerspective:()=>{creates++;return new Promise(ok=>finish=ok);}});
 const held=r.cycleCameraMode(),end=r.cycleCameraMode();assert.equal(r.cameraRequested,'third');finish({canvas:{style:{}},eye:{},coast:{world:{stats:{ready:true,chunks:1},readyNear:()=>true}},async warmup(){},render(){},dispose(){}});await Promise.all([held,end]);r.selected='p';r.renderAlternate({state:{id:'world',time:1,phase:'live',crew:[{id:'p'}]},u:32,now:performance.now()});assert.equal(r.cameraController.mode,'third');assert.equal(creates,1);assert(r.cameraController.transition.duration<=.2,'queued double press uses the short handoff');
});

test('held-camera projection and mouse rays agree at native tile positions and on upper/cave floors',()=>{
 for(const z of [1.205,8,-8])for(const p45Mix of [0,.35,.7,1]){
  const v=Object.assign(Object.create(PerspectiveRenderer.prototype),{width:1200,height:800,camera:new T.PerspectiveCamera(70,1.5,.025,45),eye:new T.Vector3(221,z+.9,-348),pointer:new T.Vector2(),raycaster:new T.Raycaster(),floorVisibility:{first:0},host:{cardinalCamera:true,camera:{x:221-z/2,y:348+z/2,offsetY:0}}});
  const pose={mode:'aligned',p45Mix,opacity:1,arm:14,yaw:0,pitch:.8};v.positionCamera(pose);v.camera.updateMatrixWorld();bridgeP45Projection(v,{u:65,playerWorld:{x:221,y:348,z}},pose);
  for(const point of [{x:221,y:348,z},{x:224,y:346,z:z+1.5},{x:219,y:350,z:z+2}]){
   const pixel=v.project(point);if(p45Mix===1){assert(Math.abs(pixel.x-(600+(point.x-221+z/2-point.z/2)*65))<1e-6);assert(Math.abs(pixel.y-(424-(point.y-348-z/2+point.z/2)*65))<1e-6);}
   const hit=v.deckPoint(pixel.x,pixel.y,point.z);assert(hit);assert(Math.hypot(hit.x-point.x,hit.y-point.y)<1e-6,'mouse picking must follow the held P45 projection');assert(v.ray(pixel.x,pixel.y).ray.origin.y<25,'picking starts near the visible floors');
  }
 }
});

test('actor tile depth follows the held projection and cached actors keep correct depth while moving',()=>{
 const width=1200,height=800,foot={x:221,y:348,z:1.205},point=new T.Vector3(foot.x,foot.z,-foot.y),camera=new T.PerspectiveCamera(70,width/height,.025,45);camera.position.copy(point).add(new T.Vector3(0,5,5));camera.lookAt(point);camera.updateMatrixWorld(true);
 const view={camera,width,height,host:{cardinalCamera:true,camera:{x:foot.x-foot.z/2,y:foot.y+foot.z/2,offsetY:0}}};bridgeP45Projection(view,{u:65,playerWorld:foot},{p45Mix:1});
 let capture,entry;const painter={raster:HERO_RASTER,renderSprite(actor,now,v){if(!entry){capture=v.camera.clone();entry={sourceDepth:v.sourceDepth,sourcePoint:v.sourcePoint.clone(),captureProjectionInverse:v.camera.projectionMatrixInverse.clone()};}return entry;}};
 for(const offset of [new T.Vector3(),new T.Vector3(.4,.2,-.5)]){
  const moved={x:foot.x+offset.x,y:foot.y-offset.z,z:foot.z+offset.y},tile=HeroAppearancePainter.prototype.perspectiveTile.call(painter,{id:'player'},0,camera,moved,width,height);assert(tile.depthTransform,'actor depth must be transformed into the actual world projection');
  for(const p of [new T.Vector3(.1,.2,0),new T.Vector3(-.2,1.4,.15)]){
   const captured=new T.Vector4(p.x,p.y,p.z,1).applyMatrix4(capture.matrixWorldInverse).applyMatrix4(capture.projectionMatrix);captured.divideScalar(captured.w);
   const depth=captured.clone().applyMatrix4(tile.depthTransform),expected=new T.Vector4(point.x+p.x+offset.x,point.y+p.y+offset.y,point.z+p.z+offset.z,1).applyMatrix4(camera.matrixWorldInverse).applyMatrix4(camera.projectionMatrix);
   assert(Math.abs(depth.z/depth.w-expected.z/expected.w)<1e-8,'actor pixels must not retain physical perspective depth behind the floor');
  }
 }
});

test('rotating free 3D cannot tilt the next native-to-aligned camera handoff',()=>{
 const camera=new CameraController();camera.cardinal=true;
 camera.cycle(0);camera.sample(1);camera.cycle(2);camera.sample(3);
 camera.look(270,-30);camera.cycle(4);camera.sample(5);camera.cycle(6);
 const native=camera.sample(7);camera.cycle(8);
 for(const time of [8,8.1,9]){const pose=camera.sample(time);assert.equal(pose.pitch,native.pitch);assert.equal(pose.yaw,native.yaw);}
});

test('an explicit first camera request streams the current frame while GPU warmup is pending',async t=>{
 const b=installCanvas(t),r=new ShipWarsRenderer(b.makeCanvas(),{},{useWorker:false,cardinalCamera:true});t.after(()=>r.dispose());
 let finish,stages=0;const waiting=new Promise(ok=>finish=ok);
 const view={canvas:{style:{}},warmup:()=>waiting,prepareWhileWarming(f){assert.equal(f.state.id,'world');stages++;},dispose(){}};
 await r.enableCameras(()=>{},{createPerspective:async()=>view});
 const request=r.cycleCameraMode();await new Promise(ok=>setImmediate(ok));
 const frame={state:{id:'world',time:1,phase:'live',crew:[]},u:32,now:performance.now()};
 try{
  r.entryLoading=true;r.renderAlternate(frame);assert.equal(stages,0);
  r.entryLoading=false;r.renderAlternate(frame);assert.equal(stages,1);
  r.toggleChart();r.renderAlternate(frame);assert.equal(stages,1);
 }finally{finish();await request;}
});
