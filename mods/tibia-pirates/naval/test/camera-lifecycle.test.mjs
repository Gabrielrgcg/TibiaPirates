import test from 'node:test';import assert from 'node:assert/strict';
import {ShipWarsRenderer} from '../src/renderer.mjs';import {installCanvas} from './helpers/canvas.mjs';
function fixture(t){const browser=installCanvas(t),r=new ShipWarsRenderer(browser.makeCanvas(),{},{useWorker:false});t.after(()=>r.dispose());return r;}
const fake=()=>({canvas:{style:{}},warmups:0,disposals:0,async warmup(){this.warmups++;},dispose(){this.disposals++;},render(){}});

test('world entry preloads nearby 3D without selecting it, then reuses it on C',async t=>{
 const r=fixture(t);r.cardinalCamera=true;const v=fake();let ready=false,creates=0;v.sceneReady=true;v.eye={};v.coast={world:{stats:{ready:true,chunks:1},readyNear:()=>ready}};
 await r.enableCameras(()=>{},{createPerspective:async()=>{creates++;return v;}});await r.preloadPerspective();r.selected='p';const frame={state:{id:'v',time:1,phase:'live',crew:[{id:'p'}]},u:20,now:performance.now()};
 r.renderAlternate(frame);assert.equal(r.cameraController.mode,'p45');assert(r.perspectiveLifecycle.standby);assert.equal(r.cameraLoading,false);
 ready=true;r.renderAlternate({...frame,now:frame.now+30});assert(r.perspectiveLifecycle.standby);assert.equal(r.cameraLoading,false);assert.equal(r.cameraController.mode,'p45');assert.equal(r.cameraController.preferred,'p45');assert.equal(v.canvas.style.opacity,'0');
 await r.setCameraMode('third');r.renderAlternate({...frame,now:frame.now+60});assert.equal(r.cameraController.mode,'third');assert.equal(creates,1);
});

test('standby maintenance is throttled, stops for hidden/busy frames, and never runs before first 3D use',t=>{
 const r=fixture(t);r.cardinalCamera=true;r.cameraController={mode:'p45'};r.standbyFrame={now:0};let preparations=0;
 r.maintainPerspective(performance.now());assert.equal(preparations,0);
 r.perspective={...fake(),prepareStandby(){preparations++;}};
 r.entryLoading=true;r.maintainPerspective(performance.now());assert.equal(preparations,0);
 r.entryLoading=false;
 r.maintainPerspective(performance.now());assert.equal(preparations,1);
 r.standbyFrame.now=50;r.maintainPerspective(performance.now());assert.equal(preparations,1);
 r.standbyFrame.now=101;r.maintainPerspective(performance.now()-100);assert.equal(preparations,1);
 document.hidden=true;r.maintainPerspective(performance.now());assert.equal(preparations,1);document.hidden=false;
 r.maintainPerspective(performance.now());assert.equal(preparations,2);
});

test('an explicit C switch retries third person after a previous render failure',async t=>{
 const r=fixture(t),views=[];await r.enableCameras(()=>{}, {createPerspective:async()=>{const v=fake();views.push(v);return v;}});
 await r.setCameraMode('third');r.cameraFailure('Temporary scene failure');
 assert.equal(r.perspective,null);assert.equal(r.cameraController.mode,'p45');
 const retry=r.cycleCameraMode();assert(retry instanceof Promise);assert.equal(await retry,true);
 assert.equal(r.cameraFailed,false);assert.equal(r.cameraController.mode,'third');assert.equal(views.length,2);
 assert.equal(r.perspective,views[1]);
});
test('enabling cameras in P45 does not load WebGL; leaving third person disposes after the fade',async t=>{
 const r=fixture(t),views=[];await r.enableCameras(()=>{}, {createPerspective:async()=>{const v=fake();views.push(v);return v;}});assert.equal(views.length,0);
 await r.setCameraMode('third');assert.equal(views.length,1);assert.equal(r.cameraController.mode,'third');assert.equal(r.perspective,views[0]);
 r.setCameraMode('p45');const frame={state:{id:'v',time:1,phase:'live',crew:[{id:'p'}]},u:20,now:performance.now()+1000};r.selected='p';assert.equal(r.renderAlternate(frame),false);assert.equal(views[0].disposals,1);assert.equal(r.perspective,null);
 await r.setCameraMode('third');assert.equal(views.length,2);assert.equal(r.perspective,views[1]);
});
test('rapid third/P45 selection cancels loading and keeps P45 controls',async t=>{
 const r=fixture(t);let complete;const v=fake();await r.enableCameras(()=>{}, {createPerspective:()=>new Promise(resolve=>complete=resolve)});
 const pending=r.setCameraMode('third');assert.equal(r.cameraController.mode,'p45');r.cycleCameraMode();assert.equal(r.cameraController.mode,'p45');complete(v);await pending;assert.equal(r.perspective,null);assert.equal(v.disposals,1);
});
test('third/P45/third/P45 cancels queued re-entry before another context is created',async t=>{
 const r=fixture(t),v=fake();let complete,creates=0;await r.enableCameras(()=>{}, {createPerspective:()=>++creates===1?new Promise(resolve=>complete=resolve):Promise.resolve(fake())});
 const first=r.setCameraMode('third');r.setCameraMode('p45');const second=r.setCameraMode('third');r.setCameraMode('p45');complete(v);await Promise.all([first,second]);assert.equal(creates,1);assert.equal(r.perspective,null);assert.equal(r.cameraController.mode,'p45');
});
test('forced water/kraken camera can request 3D from a cold P45 renderer and chart release is temporary',async t=>{
 const r=fixture(t),views=[];await r.enableCameras(()=>{}, {createPerspective:async()=>{const v=fake();views.push(v);return v;}});r.selected='p';
 const frame={state:{id:'v',time:1,phase:'live',crew:[{id:'p',water:{}}]},u:20,now:performance.now()};r.renderAlternate(frame);await r.perspectiveLifecycle.ensure();assert.equal(views.length,1);assert.equal(r.cameraController.mode,'third');assert.ok(r.perspective);
 r.cameraController.ragdoll=false;r.cameraController.ragdollReturn=null;r.toggleChart();r.renderAlternate({...frame,state:{...frame.state,crew:[{id:'p'}]},now:frame.now+1000});assert.equal(r.perspective,null);assert.equal(views[0].disposals,1);
 r.toggleChart();r.renderAlternate({...frame,state:{...frame.state,crew:[{id:'p'}]},now:frame.now+1300});await r.perspectiveLifecycle.ensure();assert.equal(views.length,2);
});

test('MMO cold preparation keeps P45 input live until nearby scenery can hand off',async t=>{
 const b=installCanvas(t),r=new ShipWarsRenderer(b.makeCanvas(),{},{useWorker:false,cardinalCamera:true});t.after(()=>r.dispose());let complete,ready=false,releases=0;const v=fake();v.eye={};v.coast={world:{stats:{ready:true,chunks:1},readyNear:()=>ready}};r.releaseControls=()=>releases++;await r.enableCameras(()=>{},{createPerspective:()=>new Promise(ok=>complete=ok)});
 const job=r.setCameraMode('third');assert.equal(r.cameraInputLocked,false);complete(v);await job;assert.equal(r.cameraController.mode,'p45');assert.equal(r.cameraInputLocked,false);assert(r.cameraLoading);
 r.selected='p';const frame={state:{id:'v',time:1,phase:'live',crew:[{id:'p'}]},u:20,now:performance.now()};r.renderAlternate(frame);assert.equal(r.cameraPose.opacity,0);assert.equal(r.cameraController.mode,'p45');ready=true;r.renderAlternate({...frame,now:frame.now+30});assert.equal(r.cameraController.mode,'third');assert.equal(r.cameraInputLocked,true);assert.equal(releases,2,'release fresh P45 input at the actual handoff');
});
test('MMO P45 return retains one context without drawing it for the world session',async t=>{
 const b=installCanvas(t),r=new ShipWarsRenderer(b.makeCanvas(),{},{useWorker:false,cardinalCamera:true});t.after(()=>r.dispose());let creates=0,draws=0;const v=fake();v.render=()=>draws++;v.eye={};v.coast={world:{stats:{ready:true,chunks:1},readyNear:()=>true}};await r.enableCameras(()=>{},{createPerspective:async()=>{creates++;return v;}});await r.setCameraMode('third');r.selected='p';let now=performance.now();const f=()=>({state:{id:'v',time:1,phase:'live',crew:[{id:'p'}]},u:20,now});r.renderAlternate(f());now+=600;r.renderAlternate(f());await r.setCameraMode('p45');now+=1000;r.renderAlternate(f());const before=draws;now+=180000;r.renderAlternate(f());assert.equal(draws,before);assert.equal(v.disposals,0);assert.equal(r.perspective,v);r.toggleChart();r.renderAlternate(f());assert.equal(r.perspective,v);r.toggleChart();await r.setCameraMode('third');r.renderAlternate(f());assert.equal(creates,1);assert.equal(r.cameraController.mode,'third');r.dispose();assert.equal(v.disposals,1);
});

test('cancelling re-entry during scene shader retirement never creates a replacement context',async t=>{
 const r=fixture(t);let finish,creates=0;const v=fake();v.dispose=()=>new Promise(ok=>finish=ok);await r.enableCameras(()=>{},{createPerspective:async()=>{creates++;return v;}});await r.setCameraMode('third');r.releasePerspective();const enter=r.setCameraMode('third');await r.setCameraMode('p45');finish();assert.equal(await enter,false);assert.equal(creates,1);assert.equal(r.perspective,null);
});
