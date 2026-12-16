import test from 'node:test';
import assert from 'node:assert/strict';
import { ShipWarsRenderer } from '../src/renderer.mjs';
import { ShipWarsMatch } from '../src/simulation.mjs';
import { installCanvas } from './helpers/canvas.mjs';
import { createShipWarsServer } from '../server.mjs';

test('Ship Wars switches all camera modes, preserves chart return and keeps camera movement presentation-only', async t=>{
  const browser=installCanvas(t),match=new ShipWarsMatch({bots:false}),actor=match.join('camera-test');
  const renderer=new ShipWarsRenderer(browser.makeCanvas(),{},{useWorker:false,outfitPainter:{draw(){}}});t.after(()=>renderer.dispose());
  let paints=0,frames=0;renderer.painter.draw=()=>paints++;
  await renderer.enableCameras(()=>{}, {createPerspective:async()=>({canvas:{style:{}},async warmup(){},render(){frames++;},dispose(){}})});
  const before=JSON.stringify(match.snapshot());renderer.update(match.snapshot(),actor.id);
  await renderer.setCameraMode('third');renderer.frame(renderer.received+1000);
  assert.equal(renderer.cameraController.mode,'third');assert.equal(frames,1);assert.equal(paints,0);
  renderer.cameraLook(100,0);renderer.frame(renderer.received+1100);assert.notDeepEqual(renderer.cameraInput(1,0),{moveX:0,moveY:1});
  renderer.toggleChart();assert.equal(renderer.overview,true);assert.equal(renderer.cameraController.mode,'p45');
  renderer.toggleChart();assert.equal(renderer.cameraController.mode,'third');
  await renderer.cycleCameraMode();assert.equal(renderer.cameraController.mode,'p45');await renderer.cycleCameraMode();assert.equal(renderer.cameraController.mode,'third');
  renderer.followPlayer();assert.equal(renderer.cameraController.mode,'third','following does not restore a stale chart preference');
  assert.equal(JSON.stringify(match.snapshot()),before);
  renderer.setCameraMode('p45');assert.equal(renderer.cameraInput(1,0),null);
});

test('standalone Ship Wars serves the shared perspective dependency graph locally',async()=>{
  const app=createShipWarsServer(),address=await app.listen(0),base='http://127.0.0.1:'+address.port;
  try{for(const path of ['/fishing/src/perspective-renderer.mjs','/fishing/src/perspective-environment.mjs','/modules/naval/src/camera.mjs']){
    const response=await fetch(base+path);assert.equal(response.status,200,path);assert.match(response.headers.get('content-type'),/javascript/);
  }}finally{await app.close();}
});

test('opening the chart releases held traversal controls before changing the view',()=>{
 let released=0;const host={releaseControls(){released++;},cameraSelection:0,overview:false,standbyPerspective:ShipWarsRenderer.prototype.standbyPerspective,releasePerspective(){},cameraController:{setChart(){},ragdoll:false}};ShipWarsRenderer.prototype.toggleChart.call(host);assert.equal(released,1);assert.equal(host.overview,true);
});
