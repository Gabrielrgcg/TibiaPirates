import test from 'node:test';
import assert from 'node:assert/strict';
import {createLinkedArms,linkedArmPoints,linkedCollisionGeometry,linkedProjectileHit,linkedArmPickGeometry} from '../src/linked-kraken.mjs';
import {tentacleRadius} from '../src/tentacle-animation.mjs';
import {RIG_REACH} from '../src/chain-solver.mjs';
import {sweepCapsule3D} from '../../naval/src/ballistics.mjs';

const fixture=()=>{const e={id:'kraken',x:4,y:6,z:-.5,heading:.31};e.arms=createLinkedArms(e,0);return e;};
const reference=(e,a,start,end,time)=>{
 const points=linkedArmPoints(e,a,Math.floor(time*12)/12);let first=Infinity;
 for(let i=1;i<points.length;i++){const hit=sweepCapsule3D(start,end,points[i-1],points[i],Math.max(.2,tentacleRadius((i-1)/28)*a.reach/RIG_REACH));if(hit!==null)first=Math.min(first,hit);}
 return first;
};
test('collision queries reuse exact arm geometry and retain every arm hit',()=>{
 const e=fixture();
 for(const a of e.arms){
  const geometry=linkedCollisionGeometry(e,a,1.01);
  assert.equal(linkedCollisionGeometry(e,a,1.02),geometry);
  for(const p of geometry.points){const start={x:p.x-2,y:p.y+.1,z:p.z+.05},end={x:p.x+2,y:p.y-.1,z:p.z-.05};assert.equal(linkedProjectileHit(e,a,start,end,1.02),reference(e,a,start,end,1.02));}
  assert.equal(linkedProjectileHit(e,a,{x:1e4,y:1e4,z:100},{x:1e4+1,y:1e4,z:100},1),Infinity);
 }
});
test('collision cache invalidates exact root, tip, reach, phase and throw mutations within one time bin',()=>{
 const e=fixture(),a=e.arms[0];let geometry=linkedCollisionGeometry(e,a,1);
 for(const mutate of [()=>e.x+=.01,()=>e.heading+=.001,()=>a.tip.z+=.01,()=>a.reach-=.01,()=>a.index++,()=>a.variant='hook',()=>{a.state='whipping';a.whipAt=.8;a.throwPlan={velocity:{x:1,y:2}};},()=>a.throwPlan.velocity.y++,()=>a.whipAt+=.01]){
  mutate();const next=linkedCollisionGeometry(e,a,1);assert.notEqual(next,geometry);assert.deepEqual(next.points,linkedArmPoints(e,a,1));geometry=next;
 }
 assert.notEqual(linkedCollisionGeometry(e,a,1.09),geometry);
});
test('unrigged arm roots and large crossing trajectories remain conservative',()=>{
 const e=fixture(),a=e.arms[0];a.rigged=false;
 const before=linkedCollisionGeometry(e,a,1);a.x+=.02;assert.notEqual(linkedCollisionGeometry(e,a,1),before);
 const p=linkedArmPoints(e,a,1)[15],start={x:p.x-100,y:p.y,z:p.z},end={x:p.x+100,y:p.y,z:p.z};
 assert.equal(linkedProjectileHit(e,a,start,end,1),reference(e,a,start,end,1));
});
test('picking caches exact current poses independently of collision cadence and radii',()=>{
 const e=fixture(),a=e.arms[0],pick=linkedArmPickGeometry(e,a,1.012);
 assert.equal(pick,linkedArmPickGeometry(e,a,1.012));assert.deepEqual(pick.points,linkedArmPoints(e,a,1.012));
 assert.notEqual(pick,linkedArmPickGeometry(e,a,1.013));assert.notDeepEqual(pick.points,linkedCollisionGeometry(e,a,1.012).points);
 assert.ok(pick.segments.at(-1).r<linkedCollisionGeometry(e,a,1.012).segments.at(-1).r,'aiming keeps its original thinner tip radius');
});
