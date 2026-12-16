import test from 'node:test';import assert from 'node:assert/strict';
import {pickRecipe,prepareRecipePick,pickPreparedRecipe} from '../src/aim-picking.mjs';
import {weaponModelAtPitch,weaponGeometry,pitchedPoint} from '../src/weapon-geometry.mjs';
import {interpolateProjectiles} from '../src/client-motion.mjs';
import {ShipWarsRenderer} from '../src/renderer.mjs';
import {installCanvas} from './helpers/canvas.mjs';

test('pointer aiming before the first frame returns current water coordinates',t=>{
 const browser=installCanvas(t),renderer=new ShipWarsRenderer(browser.makeCanvas(),{},{useWorker:false,outfitPainter:{draw(){}}});t.after(()=>renderer.dispose());
 const water=renderer.unproject(10,10),point=renderer.aimAt(10,10);
 assert.equal(point.z,0);assert.ok(Math.hypot(point.x-water.x,point.y-water.y)<1e-9);
});
test('P45 recipe picking finds an elevated rotated solid and rejects empty space',()=>{
 const ray={origin:{x:0,y:0,z:20},direction:{x:0,y:0,z:-1}},ship={x:0,y:0,heading:.8,heave:1},piece={x:0,y:0,z:2},model={options:{rx:0,ry:0,rz:0,scale:32}},part={x:0,y:0,z:0,sx:2,sy:2,sz:2,rx:0,ry:0,rz:0};
 assert.equal(pickRecipe(ray,ship,piece,model,[part],.8),16);
 assert.equal(pickRecipe({...ray,origin:{x:10,y:10,z:20}},ship,piece,model,[part],.8),null);
});

test('prepared picks reuse local solids without trigonometry per ray and retain current placement',()=>{
 const model={options:{scale:32,rx:0,ry:0,rz:0}},parts=[{x:0,y:0,z:0,sx:2,sy:2,sz:2,rx:0,ry:0,rz:0}],piece={x:0,y:0,z:2},ship={x:0,y:0,heading:.8,heave:1};
 const prepared=prepareRecipePick(ship,piece,model,parts,.8),again=prepareRecipePick(ship,piece,model,parts,.8),ray={origin:{x:0,y:0,z:20},direction:{x:0,y:0,z:-1}};
 assert.equal(prepared.geometry,again.geometry);const sin=Math.sin,cos=Math.cos;Math.sin=Math.cos=()=>assert.fail('a new ray must reuse prepared rotations');
 try{assert.equal(pickPreparedRecipe(ray,prepared),16);assert.equal(pickPreparedRecipe({...ray,origin:{x:50,y:50,z:20}},prepared),null);}finally{Math.sin=sin;Math.cos=cos;}
 ship.heave++;const moved=prepareRecipePick(ship,piece,model,parts,.8);assert.equal(pickPreparedRecipe(ray,moved),15);assert.equal(moved.geometry,prepared.geometry);
 assert.notEqual(prepareRecipePick(ship,piece,structuredClone(model),parts,.8).geometry,prepared.geometry);
 assert.notEqual(prepareRecipePick(ship,piece,model,parts.map(p=>({...p,rz:20})),.8).geometry,prepared.geometry);
});
test('weapon elevation keeps carriage fixed and rotates bore around authored trunnion',()=>{
 for(const kind of ['cannon-small','cannon-large','cannon-piercing','harpoon-small','harpoon-large']){
  const spec=weaponGeometry(kind),model={scene:{parts:[{name:'Barrel',...spec.muzzle,rx:0,ry:0,rz:0},{name:'Carriage foot',x:0,y:0,z:0}]}};
  const posed=weaponModelAtPitch(model,kind,.4);assert.deepEqual(posed.scene.parts[1],model.scene.parts[1]);
  const muzzle=pitchedPoint(spec.muzzle,spec.pivot,.4);assert.ok(muzzle.z>spec.muzzle.z);if(kind.startsWith('cannon'))assert.equal(posed.scene.parts[0].z,muzzle.z);
 }
});
test('interpolation reconstructs newly born shots on the actual gravity curve',()=>{
 const p={id:'p',x:10,y:2,z:3,vx:5,vy:0,vz:2,age:.1,ttl:3};
 const [q]=interpolateProjectiles({time:0,projectiles:[]},{time:.1,projectiles:[p]},.5);
 assert.ok(Math.abs(q.z-(3-2*.05-9.81*.05**2/2))<1e-8);assert.ok(q.vz>p.vz);
});
