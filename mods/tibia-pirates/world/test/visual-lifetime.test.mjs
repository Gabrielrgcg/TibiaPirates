import test from 'node:test';
import assert from 'node:assert/strict';
import {WorldVisuals} from '../web/visuals.mjs';

test('P45 standby applies collision and feedback without rebuilding cosmetic item meshes',()=>{
 let collision=0,feedback=0;const visual=Object.create(WorldVisuals.prototype),view={programs:{}};
 Object.assign(visual,{view,renderer:{perspective:view,perspectiveLifecycle:{standby:true}},applyItems(){collision++;},feedback(){feedback++;},list(){assert.fail('standby must not scan/build cosmetic items each P45 frame');}});
 visual.update({});assert.equal(collision,1);assert.equal(feedback,1);
});

test('a live frame positions combat feedback after the camera draws',()=>{
 const calls=[],visual=Object.create(WorldVisuals.prototype),view={};
 Object.assign(visual,{view,renderer:{perspective:view,frame(now,dt){calls.push(['frame',now,dt]);}},
  applyItems(){calls.push('collision');},updateItems(){calls.push('items');},feedback(state,now){calls.push(['feedback',now]);}});
 visual.update({},1200,.016);
 assert.deepEqual(calls,['collision','items',['frame',1200,.016],['feedback',1200]]);
});

test('World cosmetics keep compiling materials alive while collision updates continue',async()=>{
 let finish,freed=0,collision=0;const pending=new Promise(ok=>finish=ok),visual=Object.create(WorldVisuals.prototype);
 const view={programs:{pending}},mesh={removeFromParent(){},userData:{},material:{dispose(){freed++;}}};
 Object.assign(visual,{renderer:{perspective:view},view,meshes:new Map([['item',mesh]]),textures:new Map(),applyItems(){collision++;},feedback(){},list(){assert.fail('compiling scene cosmetics must remain stable');}});
 visual.update({});assert.equal(collision,1);visual.releaseView();assert.equal(visual.meshes.size,0);assert.equal(freed,0);
 finish();await pending;await Promise.resolve();assert.equal(freed,1);
});
