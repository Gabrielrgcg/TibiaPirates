import test from 'node:test';
import assert from 'node:assert/strict';
import {ShipWarsRenderer} from '../src/renderer.mjs';
import {installCanvas} from './helpers/canvas.mjs';

test('a render failure during a floor change returns to playable P45 without a transition lock',async t=>{
 const b=installCanvas(t),r=new ShipWarsRenderer(b.makeCanvas(),{},{useWorker:false,cardinalCamera:true});t.after(()=>r.dispose());
 const failures=[];await r.enableCameras(message=>failures.push(message),{createPerspective:async()=>({canvas:{style:{}},async warmup(){},dispose(){},render(){throw Error('stair render failure');}})});
 await r.setCameraMode('third');r.perspectivePreparing=false;r.cameraController.select('third',0);r.cameraController.sample(1);r.selected='p';
 r.renderAlternate({state:{id:'world',time:1,phase:'live',crew:[{id:'p',groundSurface:{floor:6}}]},u:32,now:performance.now()});
 assert.equal(r.cameraController.mode,'p45');assert.equal(r.cameraInputLocked,false);assert.equal(r.cameraController.transition,null);assert.equal(r.cameraRequested,null);assert.equal(r.perspective,null);assert.equal(failures.length,1);
 await r.setCameraMode('p45');r.renderAlternate({state:{},u:32,now:performance.now()+1000});assert.equal(r.cameraInputLocked,false,'selecting P45 again after failure cannot recreate a permanent lock');
});
