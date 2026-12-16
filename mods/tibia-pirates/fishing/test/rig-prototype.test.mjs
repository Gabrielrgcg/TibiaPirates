import test from 'node:test';
import assert from 'node:assert/strict';
import {solveChain, RigPrototype, localPoint} from '../src/rig-prototype.mjs';
import {chainFrames,poseSurfaceChain} from '../../naval/src/surface-chain.mjs';
import {surfacePoseKey} from '../../naval/src/surface-pose.mjs';
import {createTentacleModel} from '../src/tentacle-animation.mjs';

const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
const root={x:0,y:0,z:0};
test('FABRIK pins moving roots and reachable tips, preserving every bone length',()=>{
  for(const start of [root,{x:24,y:-17,z:8}])for(const delta of [{x:140,y:30,z:25},{x:0,y:150,z:0},{x:0,y:0,z:60},{x:5,y:0,z:0}]){
    const target={x:start.x+delta.x,y:start.y+delta.y,z:start.z+delta.z};
    const result=solveChain({root:start,target});
    assert.deepEqual(result.points[0],start);
    assert.ok(distance(result.points.at(-1),target)<.05,JSON.stringify({delta,error:result.error}));
    for(let i=1;i<result.points.length;i++)assert.ok(Math.abs(distance(result.points[i],result.points[i-1])-8)<1e-6);
    assert.ok(result.iterations<=128);
    for(let i=2;i<result.points.length;i++){
      const a=result.points[i-2],b=result.points[i-1],c=result.points[i];
      const dot=((b.x-a.x)*(c.x-b.x)+(b.y-a.y)*(c.y-b.y)+(b.z-a.z)*(c.z-b.z))/64;
      assert.ok(dot>Math.cos(.95)-1e-6,'no sharp folded joints');
    }
  }
});
test('unreachable free targets extend the chain without stretching',()=>{
  const r=solveChain({root,target:{x:0,y:1000,z:0}});
  assert.equal(r.reachable,false);assert.equal(r.points.at(-1).y,224);
  assert.ok(r.points.every(p=>Object.values(p).every(Number.isFinite)));
});
test('ship and deck-player attachments follow local transforms and release beyond reach',()=>{
  const rig=new RigPrototype();
  assert.equal(rig.attach('ship'),true);
  rig.ship.heading=Math.PI/2;rig.step(1/60);
  assert.ok(distance(rig.arms[0].target,localPoint(rig.ship,rig.shipGrip))<1e-8);
  assert.equal(rig.attach('player'),true);rig.player.x+=10;rig.step(1/60);
  assert.ok(distance(rig.arms[0].target,localPoint(rig.ship,rig.player))<1e-8);
  rig.ship.x=1000;rig.step(1/60);assert.equal(rig.mode,'free');assert.match(rig.message,/reach/i);
  assert.equal(rig.attach('ship'),false);assert.equal(rig.mode,'free');
  rig.reset();rig.attach('ship');rig.release();assert.equal(rig.mode,'free');
});
test('secondary motion is deterministic, damped, and leaves endpoints pinned',()=>{
  const a=new RigPrototype(),b=new RigPrototype();a.looseness=b.looseness=1;
  a.step(1/60);b.step(1/60);const before=structuredClone(a.arms[0].points);
  for(let i=0;i<45;i++){a.step(1/60);b.step(1/60);}
  assert.deepEqual(a.arms,b.arms);assert.notDeepEqual(before.slice(1,-1),a.arms[0].points.slice(1,-1));
  assert.ok(a.arms[0].error<.05);assert.deepEqual(a.arms[0].points[0],a.arms[0].root);
  a.setArmCount(8);a.step(1/60);assert.equal(a.arms.length,8);
  assert.equal(new Set(a.arms.map(arm=>JSON.stringify(arm.target))).size,8);
  a.setArmCount(1);assert.equal(a.arms.length,1);
});
test('axis-aligned chains produce finite orthonormal frames without modifying artwork',()=>{
  const model=createTentacleModel(),before=JSON.stringify(model);
  for(const axis of ['x','y','z']){
    const points=Array.from({length:29},(_,i)=>({x:0,y:0,z:0,[axis]:i*8}));
    for(const frame of chainFrames(points))for(const vector of frame.axes){assert.ok(Object.values(vector).every(Number.isFinite));assert.ok(Math.abs(Math.hypot(...Object.values(vector))-1)<1e-8);}
    const posed=poseSurfaceChain(model,points);
    assert.ok(posed.scene.parts.every(p=>['x','y','z','rx','ry','rz'].every(k=>Number.isFinite(p[k]))));
    assert.deepEqual(posed.scene.parts.map(p=>p.id),model.scene.parts.map(p=>p.id));
  }
  assert.equal(JSON.stringify(model),before);
});
test('independent arm revisions cannot alias at equal animation times',()=>{
  const pose={kind:'tentacle',clip:'rig',time:0,revision:'arm:0:1'};
  assert.notEqual(surfacePoseKey(pose),surfacePoseKey({...pose,revision:'arm:1:1'}));
  assert.notEqual(surfacePoseKey(pose),surfacePoseKey({...pose,revision:'arm:0:2'}));
});

test('singular poses and invalid parameters cannot produce NaN transforms',()=>{
  const r=solveChain({root,target:root,previous:Array.from({length:29},()=>({...root}))});
  assert.ok(r.error<.05);assert.ok(r.points.every(p=>Object.values(p).every(Number.isFinite)));
  const frames=chainFrames([root,{x:0,y:0,z:8},{x:8,y:0,z:8},{x:8,y:8,z:8}]);
  assert.ok(frames.every(f=>f.axes.every(a=>Object.values(a).every(Number.isFinite))));
  assert.throws(()=>chainFrames([root,root]),/nonzero/);
  assert.throws(()=>solveChain({root,target:{x:NaN,y:0,z:0}}));
  assert.throws(()=>solveChain({root,target:root,maxIterations:129}));
});
