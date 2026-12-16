import test from 'node:test';import assert from 'node:assert/strict';
import {CameraController,cameraRenderBudget} from '../src/camera.mjs';
import {CAMERA} from '../src/client-motion.mjs';
import {ShipWarsRenderer} from '../src/renderer.mjs';
import {installCanvas} from './helpers/canvas.mjs';
const delta=(a,b)=>Math.atan2(Math.sin(a-b),Math.cos(a-b));
test('MMO transitions align every heading north before fading, then enter 3D from that aligned orbit',()=>{
 for(let i=0;i<8;i++){const c=new CameraController();c.cardinal=true;c.mode=c.preferred='third';c.yaw=i*Math.PI/4;c.distance=7;c.pitches.third=.6;const from=c.sample(1);c.select('p45',1);assert.equal(c.sample(1.15).opacity,1);const end=c.sample(1.5);assert(Math.abs(delta(end.yaw,0))<1e-9);assert.equal(end.opacity,0);assert(Math.abs(delta(c.yaw,i*Math.PI/4))<1e-9);c.select('third',2);const start=c.sample(2);assert(Math.abs(delta(start.yaw,0))<1e-9);assert.equal(start.opacity,0);assert(Math.abs(delta(c.sample(2.5).yaw,0))<1e-9);assert.equal(c.distance,end.arm);assert.equal(c.pitches.third,.6);assert(Math.abs(delta(from.yaw,i*Math.PI/4))<1e-9);}
});
test('MMO P45 wheel clamps to the former closest scale and twice that size independently of 3D',t=>{
 const b=installCanvas(t),r=new ShipWarsRenderer(b.makeCanvas(),{},{useWorker:false,cardinalCamera:true,p45Scale:2,zoomLimits:{...CAMERA,minimum:CAMERA.maximum,maximum:CAMERA.maximum*2}});t.after(()=>r.dispose());r.cameraController=new CameraController();r.cameraController.p45Distance=4;r.cameraZoom(-100000);assert.equal(r.zoom,CAMERA.maximum*2);r.cameraZoom(100000);assert.equal(r.zoom,CAMERA.maximum);const saved=r.zoom;r.cameraController.mode='third';r.cameraZoom(100000);assert.equal(r.cameraController.distance,12);assert.equal(r.zoom,saved);
});
test('the 3D budget halves vision with a smaller water grid and hidden prefetch ring',()=>{const b=cameraRenderBudget('third',80);assert.equal(b.radius,30);assert.equal(b.prefetchRadius,42);assert.equal(b.fogNear,17.5);assert.equal(b.fogFar,30);assert(b.waterSize<=84);assert(b.waterSegments<=12);});

import {ShipWarsMatch} from '../src/simulation.mjs';
test('camera interpolation never mixes a newer boat/support identity into an older snapshot',t=>{const b=installCanvas(t),m=new ShipWarsMatch({bots:false}),a=m.join('camera-support'),r=new ShipWarsRenderer(b.makeCanvas(),{},{useWorker:false});t.after(()=>r.dispose());r.painter.draw=()=>{};r.update(m.snapshot(),a.id);const authority=r.state.crew.find(c=>c.id===a.id);r.walker.sample=()=>({...authority,team:'newer-boat'});r.renderAlternate=frame=>{assert.equal(frame.player.team,authority.team);assert.equal(frame.own.team,authority.team);return true;};assert.doesNotThrow(()=>r.frame(r.received+1000));});

test('camera selection releases held controls before starting either view transition',async t=>{const b=installCanvas(t),r=new ShipWarsRenderer(b.makeCanvas(),{},{useWorker:false,cardinalCamera:true});t.after(()=>r.dispose());let releases=0;r.releaseControls=()=>releases++;await r.enableCameras(()=>{},{createPerspective:async()=>({canvas:{style:{}},async warmup(){},dispose(){},render(){}})});await r.setCameraMode('third');assert.equal(releases,1);await r.setCameraMode('p45');assert.equal(releases,2);});

test('entering a mapped sewer pool keeps the selected camera available until rescue',()=>{
 for(const mode of ['p45','third']){
  const camera=new CameraController();camera.select(mode,0);
  camera.observe({id:'sewer',time:1,actor:{water:{floor:9,surfaceZ:-2.605}}},1);
  assert.equal(camera.mode,mode);assert.equal(camera.ragdoll,false);
 }
});

test('model cameras keep one opaque view across old preferences, chart visits and repeated switches',()=>{
 const camera=new CameraController({modelsOnly:true});camera.cardinal=true;
 assert.equal(camera.mode,'aligned');
 for(const next of ['third','aligned','third']){
  camera.cycle(1);assert.equal(camera.mode,next);
  assert.equal(camera.sample(1.1).opacity,1);assert.equal(camera.sample(2).opacity,1);
  camera.setChart(true,2);assert.equal(camera.mode,next);
  camera.setChart(false,3);assert.equal(camera.mode,next);
 }
 camera.select('p45',4);assert.equal(camera.mode,'aligned');assert.equal(camera.sample(5).opacity,1);
});
