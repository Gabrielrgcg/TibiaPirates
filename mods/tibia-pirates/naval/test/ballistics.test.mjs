import test from 'node:test';
import assert from 'node:assert/strict';
import {GRAVITY,ARC_FACTORS,solveBallistic,advanceBallistic,clampAim,heightInterval,sweepSphere,sweepCapsule3D} from '../src/ballistics.mjs';

const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,`${a} != ${b}`);
test('all profiles arrive at the selected point with no environmental forces',()=>{
 for(const kind of Object.keys(ARC_FACTORS))for(const z of [-8,0,12])for(const x of [0,1,40]){
  const origin={x:0,y:2,z:1.3},target={x,y:2,z},shot=solveBallistic(origin,target,kind,{x:3,y:-2,z:.4});
  const end=advanceBallistic({...origin,...shot.velocity},shot.flightTime);
  near(end.x,target.x);near(end.y,target.y);near(end.z,target.z);
  near(shot.relativeVelocity.x+3,shot.velocity.vx);near(shot.relativeVelocity.z+.4,shot.velocity.vz);
  assert.ok(Number.isFinite(shot.speed));
 }
});
test('profiles produce increasing arcs and angle and power vary with cursor distance',()=>{
 const a={x:0,y:0,z:1},b={x:30,y:0,z:0};
 const shots=['harpoon','cannon','mortar'].map(k=>solveBallistic(a,b,k));
 assert.ok(shots[0].apex<shots[1].apex&&shots[1].apex<shots[2].apex);
 const close=solveBallistic(a,{...b,x:5},'cannon');assert.notEqual(close.speed,shots[1].speed);assert.notEqual(close.pitch,shots[1].pitch);
});
test('analytic integration is independent of substep size',()=>{
 const p={x:0,y:0,z:10,vx:20,vy:-3,vz:8};let q=p;
 for(let i=0;i<120;i++)q=advanceBallistic(q,1/120);
 const end=advanceBallistic(p,1);for(const k of ['x','y','z','vz'])near(q[k],end[k]);near(end.vz,8-GRAVITY);
});
test('aim clamps turning and range and resamples height only when displaced',()=>{
 let calls=0;const surface=()=>{calls++;return 2;};
 const a=clampAim({x:0,y:0,z:1},{x:0,y:100,z:9},0,.5,40,surface);
 near(Math.hypot(a.x,a.y),40);near(Math.atan2(a.y,a.x),.5);assert.equal(a.z,2);assert.equal(calls,1);
 assert.equal(clampAim({x:0,y:0},{x:4,y:0,z:9},0,.5,40,surface).z,9);assert.equal(calls,1);
});
test('3D sweeps reject overhead crossings and accept a vertical descent',()=>{
 assert.equal(sweepSphere({x:-2,y:0,z:5},{x:2,y:0,z:5},{x:0,y:0,z:0},1),null);
 near(sweepSphere({x:0,y:0,z:2},{x:0,y:0,z:-2},{x:0,y:0,z:0},1),.25);
 assert.equal(heightInterval({z:10},{z:9},0,2),null);
 near(heightInterval({z:4},{z:0},1,2).entry,.5);
 near(sweepCapsule3D({x:-2,y:0,z:2},{x:2,y:0,z:2},{x:0,y:0,z:0},{x:0,y:0,z:4},.5),.375);
});
