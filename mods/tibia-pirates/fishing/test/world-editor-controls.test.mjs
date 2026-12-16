import {modelPlacementCategory} from '../src/world-placements.mjs';
import test from 'node:test';import assert from 'node:assert/strict';import {flyStep,recordAtFace,snapped,flightCamera,editorEntry,editorOutfit} from '../src/world-editor-controls.mjs';
test('free flight follows the camera, normalizes diagonals, bounds frame gaps and supports vertical travel',()=>{
 const p={x:100,y:100,z:2,yaw:0,pitch:0},a=flyStep(p,new Set(['w']),.05),b=flyStep(p,new Set(['w','d']),.05);assert(Math.abs(Math.hypot(b.x-p.x,b.y-p.y)-(a.y-p.y))<1e-8);assert(a.y>p.y);assert.equal(flyStep(p,new Set(['e']),.05).z,2.3);assert.deepEqual(flyStep(p,new Set(['w']),10),a);assert.equal(flyStep(p,new Set(),.05).y,p.y);assert(flyStep({...p,yaw:Math.PI/2},new Set(['w']),.05).x<p.x);
});
test('merged native wall picking preserves source record identity across invisible entries',()=>{assert.equal(recordAtFace([[0,0],[12,1],[12,2],[24,3]],15),2);assert.equal(recordAtFace([[0,0],[12,1]],11),0);assert.equal(snapped(.126,.05),.15);});
test('third-person flight keeps the camera behind the character at every heading and height',()=>{
 for(const yaw of [0,Math.PI/2,Math.PI,-Math.PI/2])for(const pitch of [-.8,.35,.8]){
  const p={x:100,y:200,z:-12,yaw,pitch},v=flightCamera(p,3),forward=[-Math.sin(yaw)*Math.cos(pitch),Math.cos(yaw)*Math.cos(pitch),-Math.sin(pitch)];
  assert.deepEqual(v.target,{x:100,y:200,z:-11.1});
  assert(Math.abs(Math.hypot(v.eye.x-v.target.x,v.eye.y-v.target.y,v.eye.z-v.target.z)-3)<1e-8);
  for(const [i,k]of ['x','y','z'].entries())assert(Math.abs(v.eye[k]+3*forward[i]-v.target[k])<1e-8);
 }
});
test('editor entry carries only public outfit and position; malformed cosmetics use a safe outfit',()=>{
 const outfit={looktype:136,head:22,body:45,legs:76,feet:12,addons:3},url=editorEntry({x:1,y:2,z:3},{...outfit,token:'private',inventory:['private']});
 assert(!url.includes('private'));const params=new URLSearchParams(url.split('#')[1]);assert.deepEqual(editorOutfit(params),outfit);assert.equal(params.get('x'),'1');
 for(const value of ['','999:1:2:3:4:0','136:999:2:3:4:0','136:1:2:3:4:5','136:1:2:3:4:0:99'])assert.equal(editorOutfit(new URLSearchParams({outfit:value})).looktype,128);
});

test('mountain scenery shares the mountain picker without changing its correction namespace',()=>{assert.equal(modelPlacementCategory('scenery','mountain'),'mountain');assert.equal(modelPlacementCategory('scenery','large Mountain'),'mountain');assert.equal(modelPlacementCategory('scenery','stone railing'),'scenery');assert.equal(modelPlacementCategory('tile','earth','mountain'),'mountain');assert.equal(modelPlacementCategory('tile','wooden floor','floor'),'floor');});
