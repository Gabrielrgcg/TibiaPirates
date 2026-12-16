import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three/three.module.min.js';
import {HeroProgramWarmup} from '../src/hero-program-warmup.mjs';
const targetMethods=()=>({getRenderTarget:()=>null,setRenderTarget:()=>{},render:()=>{}});

function fixture(){const created=[],scene=new THREE.Scene(),library={assets:new Map([['corsair',{}],['sile',{}]]),create(id){const instance={id,root:new THREE.Group(),update(actor){this.slot=actor.itemSlot;},dispose(){this.disposed=true;this.root.removeFromParent();}};created.push(instance);return instance;}};return {scene,library,created};}
test('prepared materials survive actor replacement and compile once per rendering context',async()=>{
 const {scene,library,created}=fixture(),warmup=new HeroProgramWarmup(library,scene);let calls=0;
 const renderer={...targetMethods(),async compileAsync(s){calls++;assert.equal(s.children.length,2);}};
 await Promise.all([warmup.prepare(renderer,{}),warmup.prepare(renderer,{})]);assert.equal(calls,1);
 assert.equal(scene.children.length,0);assert.ok(created.every(i=>i.slot===1&&!i.disposed));
 await warmup.prepare(renderer,{});assert.equal(calls,1);
 await warmup.prepare({...targetMethods(),compileAsync:renderer.compileAsync},{});assert.equal(calls,2);assert.equal(created.length,2);
 warmup.dispose();assert.ok(created.every(i=>i.disposed));assert.equal(scene.children.length,0);
});
test('compile failure detaches temporary roots and permits a clean retry',async()=>{
 const {scene,library}=fixture(),warmup=new HeroProgramWarmup(library,scene);let fail=true;
 const renderer={...targetMethods(),async compileAsync(){if(fail)throw Error('lost graphics');}};
 await assert.rejects(warmup.prepare(renderer,{}),/lost graphics/);assert.equal(scene.children.length,0);
 fail=false;await warmup.prepare(renderer,{});assert.equal(scene.children.length,0);warmup.dispose();
});
test('warmup uses the sprite render target and restores it even after compilation fails',async()=>{
 const {scene,library}=fixture(),warmup=new HeroProgramWarmup(library,scene),old={},sprite={};let target=old;
 const renderer={getRenderTarget:()=>target,setRenderTarget:t=>target=t,async compileAsync(){assert.equal(target,sprite);throw Error('compile failed');}};
 await assert.rejects(warmup.prepare(renderer,{},sprite),/compile failed/);assert.equal(target,old);assert.equal(scene.children.length,0);warmup.dispose();
});
test('exit while compilation is pending disposes references and cannot prepare again',async()=>{
 const {scene,library,created}=fixture(),warmup=new HeroProgramWarmup(library,scene);let complete;
 const renderer={...targetMethods(),compileAsync:()=>new Promise(r=>{complete=r;})},work=warmup.prepare(renderer,{});
 await Promise.resolve();warmup.dispose();complete();await work;
 assert.ok(created.every(i=>i.disposed));assert.equal(scene.children.length,0);
 await assert.rejects(warmup.prepare(renderer,{}),/disposed/);
});
