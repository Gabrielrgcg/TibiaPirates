import test from 'node:test';
import assert from 'node:assert/strict';
import {ShipWarsRenderer} from '../src/renderer.mjs';
import {ShipWarsMatch} from '../src/simulation.mjs';
import {cinematicCamera,BossIntroDirector} from '../src/arcade-presentation.mjs';
import {installCanvas} from './helpers/canvas.mjs';

function fixture(t){
 const browser=installCanvas(t),world=new ShipWarsMatch({bots:false}),actor=world.join('camera-return');
 const renderer=new ShipWarsRenderer(browser.makeCanvas(),{},{useWorker:false,outfitPainter:{draw(){}}});t.after(()=>renderer.dispose());renderer.painter.draw=()=>{};
 const state=world.snapshot();state.campaign={phase:'cinematic',cutscene:{elapsed:3,duration:6}};
 renderer.update(state,actor.id);
 return {renderer,state,actor,handle:{renderer,session:{seatId:actor.id}}};
}
test('following the player releases all boss camera overrides and immediately reacquires the moving player',t=>{
 const {renderer:r,state,actor}=fixture(t);
 r.cinematicTarget={x:600,y:600};r.cinematicZoom=.4;r.cinematicView={target:{x:600,y:600,z:2}};r.cameraReady=true;
 r.frame(r.received+50);r.followPlayer();
 assert.equal(r.cinematicTarget,null);assert.equal(r.cinematicView,null);assert.equal(r.cinematicZoom,null);assert.equal(r.cameraReady,false);
 state.crew.find(a=>a.id===actor.id).local.x+=.5;r.update(state,actor.id,r.received+100);r.frame(r.received+50);
 const player=r.crewPosition(r.predictedPlayer??r.viewState.crew.find(a=>a.id===actor.id),r.viewShips.find(s=>s.team===actor.team),0);
 assert.ok(Math.hypot(r.camera.x-player.x,r.camera.y-player.y)<.001);
 assert.equal(r.pan,r.navigation.offset);assert.deepEqual(r.pan,{x:0,y:0});
});
test('the boss intro uses a temporary zoom without changing the player zoom or pan ownership',t=>{
 const {renderer:r,state,handle}=fixture(t);r.zoom=.95;r.followPlayer();r.zoom=.95;
 const pan=r.pan;cinematicCamera(handle,state);
 assert.equal(r.zoom,.95);assert.equal(r.pan,pan);assert.equal(r.cinematicZoom,1.15);
});
test('every intro exit restores the selected camera, zoom and player anchor, including skipped and interrupted intros',async t=>{
 const {renderer:r,state,handle}=fixture(t);await r.enableCameras(()=>{}, {createPerspective:async()=>({canvas:{style:{}},async warmup(){},render(){},dispose(){}})});
 for(const mode of ['p45','third'])for(const phase of ['bounty','combat','paused','intro','defeat','reward']){
  await r.setCameraMode(mode);r.cameraController.yaw=.7;r.cameraController.distance=6;r.zoom=.95;
  state.campaign.phase='cinematic';const director=new BossIntroDirector();director.update(handle,state);
  assert.equal(r.cameraController.mode,'p45');assert.equal(r.zoom,.95);assert.ok(r.cinematicTarget);
  state.campaign.cutscene.elapsed=5;director.update(handle,state);
  r.cameraController.sample(performance.now()/1000+1);const entry=r.cameraController.sample(performance.now()/1000);state.campaign.phase=phase;director.update(handle,state);
  assert.equal(r.cameraController.mode,mode);assert.equal(r.cameraController.preferred,mode);assert.equal(r.cameraController.yaw,mode==='third'?entry.yaw:.7);assert.equal(r.cameraController.distance,mode==='third'?entry.arm:6);
  assert.equal(r.zoom,.95);assert.equal(r.cinematicTarget,null);assert.equal(r.cinematicZoom,null);assert.equal(r.cinematicView,null);assert.equal(r.cameraReady,false);
  r.frame(r.received+100);const player=r.crewPosition(r.predictedPlayer??r.viewState.crew.find(a=>a.id===handle.session.seatId),r.viewShips[0],0);
  assert.ok(Math.hypot(r.camera.x-player.x,r.camera.y-player.y)<.001);
  director.update(handle,state);assert.equal(r.zoom,.95);
 }
});
test('a long P45 intro releases 3D and restores its selected camera through a fresh lazy view',async t=>{
 const {renderer:r,state,handle}=fixture(t);let creates=0;await r.enableCameras(()=>{}, {createPerspective:async()=>{creates++;return {canvas:{style:{}},async warmup(){},render(){},dispose(){}};}});
 await r.setCameraMode('third');r.cameraController.yaw=.7;r.cameraController.distance=6;
 const director=new BossIntroDirector();director.update(handle,state);r.frame(r.received+1000);assert.equal(r.perspective,null);assert.equal(creates,1);
 r.cameraController.sample(performance.now()/1000+1);const entry=r.cameraController.sample(performance.now()/1000);state.campaign.phase='combat';director.update(handle,state);await r.perspectiveLifecycle.ensure();assert.equal(creates,2);assert.equal(r.cameraController.mode,'third');assert.equal(r.cameraController.yaw,entry.yaw);assert.equal(r.cameraController.distance,entry.arm);
});
