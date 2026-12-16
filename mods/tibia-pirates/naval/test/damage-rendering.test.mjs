import test from 'node:test';
import assert from 'node:assert/strict';
import {DamageEffects} from '../src/damage-effects.mjs';
import {fractureRecipes} from '../src/component-damage.mjs';
import {damageVariant,damageVariantCount,clearDamageVariants} from '../src/damage-visuals.mjs';
import {compileSurfaceModel,renderSurfaceModel} from '../src/surface-compat.mjs';
import {installCanvas} from './helpers/canvas.mjs';
import {BrowserWorker} from './helpers/worker.mjs';
test('debris and particles have hard caps, expire, and release all resources on disposal',t=>{
  const browser=installCanvas(t),effects=new DamageEffects(),state={time:1,events:[],effects:[]};
  const model='cannon-piercing';for(let id=1;id<=60;id++)state.events.push({type:'component-break',id,time:1,model,role:'cannon',x:0,y:0,z:1,heading:0,seed:id,direction:{x:1,y:0}});
  for(let id=1;id<=90;id++)state.effects.push({kind:'material-hit',id,age:0,x:0,y:0,material:'wood'});
  const host={width:1280,height:800,dpr:1,camera:{x:0,y:0},project:(x,y,z)=>({x:640+x*20-z*10,y:400-y*20-z*10})};
  effects.draw(browser.context,state,host);assert.equal(effects.fragments.length,16);assert.equal(effects.particles.length,128);assert.ok(effects.meshes.size<=64);
  effects.draw(browser.context,{time:6,events:[],effects:[]},host);assert.equal(effects.fragments.length,0);assert.equal(effects.particles.length,0);
  effects.dispose();assert.equal(effects.meshes.size,0);assert.equal(effects.seen.size,0);assert.equal(effects.buffer.length,0);
});
test('worker pixels match the fallback for the actual broken piercing cannon',async t=>{
  const worker=new BrowserWorker(new URL('../src/surface-worker.mjs',import.meta.url));t.after(()=>worker.terminate());
  const image=await new Promise((resolve,reject)=>{const timeout=setTimeout(()=>reject(Error('damage worker timeout')),5000);t.after(()=>clearTimeout(timeout));worker.onerror=reject;
    worker.onmessage=({data})=>{if(data.ready)worker.postMessage({jobs:[{kind:'cannon-piercing',key:'broken',angle:37.4,damage:['cannon'],slots:['gun']}]});else if(data.images)resolve(data.images[0]);};worker.postMessage({models:{}});});
  const expected=renderSurfaceModel(compileSurfaceModel(damageVariant('cannon-piercing',['cannon'])),37.4);assert.deepEqual(image.pixels,expected.pixels);
  assert.ok(fractureRecipes['cannon-piercing'].fragments.some(f=>f.id==='cannon-barrel'));
});
test('debris expires after a draw even when the stopped match clock cannot advance',()=>{
  let now=0;const effects=new DamageEffects({clock:()=>now}),state={time:10,phase:'finished',events:[{id:1,type:'component-break',time:10,model:'cannon-piercing',role:'cannon',x:0,y:0}],effects:[]};
  effects.receive(state);assert.ok(effects.fragments.length);now=4100;effects.receive(state);assert.equal(effects.fragments.length,0);
});
test('a collapsed support omits parts already destroyed and keeps a distinct cached assembly',()=>{
  const effects=new DamageEffects(),event={id:1,type:'component-break',time:1,model:'lookout-mast',role:'support',x:0,y:0,assemblyRoles:['support','platform','ladder']};
  effects.receive({time:1,events:[event],effects:[]});const complete=effects.fragments[0].fragment;
  effects.reset();effects.receive({time:1,events:[{...event,assemblyRoles:['support','ladder']}],effects:[]});const partial=effects.fragments[0].fragment;
  assert.notEqual(complete.id,partial.id);assert.ok(partial.parts.length<complete.parts.length);effects.dispose();
});

test('cycling the complete model library and repeated disposal keeps damage caches bounded',()=>{
  clearDamageVariants();
  for(let cycle=0;cycle<3;cycle++){
    const effects=new DamageEffects();
    for(const[kind,recipe]of Object.entries(fractureRecipes)){
      for(const role of recipe.regions.map(r=>r.role))damageVariant(kind,[role]);
      effects.mesh(kind,recipe.fragments[0]);
    }
    assert.equal(effects.meshes.size,64);assert.ok(damageVariantCount()<=96);
    effects.dispose();assert.equal(effects.meshes.size,0);assert.equal(effects.fragments.length,0);assert.equal(effects.particles.length,0);
  }
  clearDamageVariants();assert.equal(damageVariantCount(),0);
});
