import test from 'node:test';import assert from 'node:assert/strict';
import {waterSplash,splashGeometry} from '../src/water-splash.mjs';
test('cosmetic splash quality reduces geometry while preserving event lifetime and world location',()=>{
 const event={...waterSplash({x:12,y:23,z:.3},{vx:3,vy:2,vz:-8},42),age:.2},saved=structuredClone(event);
 const high=splashGeometry(event),low=splashGeometry(event,{detail:.5});
 assert.ok(low.lines.length<high.lines.length);assert.ok(low.triangles.length<high.triangles.length);
 assert.equal(low.alpha,high.alpha);assert.deepEqual(event,saved);
 assert.equal(splashGeometry({...event,age:event.life},{detail:.5}).alpha,0);
});
test('splash intensity follows pre-impact speed and explicit scale is bounded',()=>{
 const slow=waterSplash({x:1,y:2,z:0},{vx:5,vy:0,vz:-2},4),fast=waterSplash({x:1,y:2,z:0},{vx:5,vy:0,vz:-12},4);
 assert.ok(fast.scale>slow.scale);assert.equal(waterSplash({x:0,y:0,z:0},{},1,2).scale,2);
 assert.equal(waterSplash({x:0,y:0,z:0},{},1,100).scale,3);
});
test('shared splash geometry is deterministic, rises in Z, returns to water and expires',()=>{
 const e={...waterSplash({x:1,y:2,z:.3},{vx:3,vy:2,vz:-8},42),age:.2};
 const a=splashGeometry(e);assert.deepEqual(a,splashGeometry(e));assert.ok(a.droplets.length<=24);assert.ok(a.droplets.some(p=>p.z>e.z+.4));assert.ok(a.lines.length>0);
 assert.equal(splashGeometry({...e,age:e.life}).droplets.length,0);
 assert.ok(splashGeometry({...e,age:e.life*.9}).droplets.every(p=>p.z>=e.z));
});
test('surviving droplets keep their trajectories when neighboring droplets reach water',()=>{
 const e=waterSplash({x:1,y:2,z:0},{vz:-8},42),early=splashGeometry({...e,age:.2}).droplets,late=splashGeometry({...e,age:.9}).droplets;
 assert.ok(late.length>0&&late.length<early.length);
 for(const p of late)assert.ok(early.some(q=>Math.abs((p.x-e.x)/.9-(q.x-e.x)/.2)<1e-8&&Math.abs((p.y-e.y)/.9-(q.y-e.y)/.2)<1e-8&&p.radius===q.radius));
});
