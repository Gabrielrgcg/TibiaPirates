import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {ShipWarsMatch} from '../src/simulation.mjs';
import {FishingExpedition} from '../../fishing/src/simulation.mjs';
import {GHOST_CREW,enemyById,crewBody} from '../src/ghost-crew.mjs';
import {actorAppearance} from '../src/hero-appearance.mjs';
import {measureHeight,scaleGLB} from '../scripts/import-ghost-crew.mjs';
import {readGLB} from '../scripts/surface-pirates.mjs';
import {HeroModelLibrary} from '../src/hero-models.mjs';
import {ENEMY_RASTER,heroP45Camera} from '../src/hero-appearance.mjs';
import * as THREE from '../vendor/three/three.module.min.js';
import {advancePiercing,damageWorldPoint,crewElevation} from '../src/component-damage.mjs';

test('standard opposing AI ships use the five ghost enemies, while human crews retain pirate helpers',()=>{
 const world=new ShipWarsMatch();const human=world.join('p',{team:'azure'});
 assert.equal(human.enemyType,null);
 assert.ok(world.crew.filter(a=>a.team==='azure').every(a=>!a.enemyType));
 const enemies=world.crew.filter(a=>a.team==='coral');
 assert.deepEqual(new Set(enemies.map(a=>a.enemyType)),new Set(GHOST_CREW.map(e=>e.id)));
 for(const actor of enemies){assert.equal(actorAppearance(actor),actor.enemyType);assert.equal(actor.name,enemyById(actor.enemyType).name);}
 const saved=enemies.map(a=>[a.heroId,a.hp,a.maxHp]);for(const actor of enemies){world.damageActor(actor,1,'azure');world.respawnActor(actor);}
 assert.deepEqual(enemies.map(a=>[a.heroId,a.hp,a.maxHp]),saved);
 const rival=world.join('rival',{team:'coral',enemyType:'brakka',heroId:'brakka',heroUnlocks:['brakka']});
 assert.equal(rival.enemyType,null);assert.equal(rival.heroId,'brakka');
 assert.ok(world.crew.every(a=>!a.enemyType),'human-controlled ships keep regular fill-in crew');
 world.leave('rival');assert.ok(world.crew.filter(a=>a.team==='coral').every(a=>a.enemyType));
 world.switchSeat('p',{team:'coral'});assert.ok(world.crew.filter(a=>a.team==='azure').every(a=>a.enemyType));
 assert.ok(world.crew.filter(a=>a.team==='coral').every(a=>!a.enemyType));
});
test('fishing allies and disabled bots do not gain ghost enemy identities',()=>{
 assert.ok(new FishingExpedition().crew.every(a=>!a.enemyType));
 assert.ok(new ShipWarsMatch({bots:false}).crew.every(a=>!a.enemyType));
 assert.equal(actorAppearance({bot:false,heroId:'corsair',enemyType:'brakka'}),'corsair');
 assert.deepEqual(crewBody({bot:false,enemyType:'brakka'}),{radius:.2,height:1.1,ratio:1});
 const b=crewBody({bot:true,enemyType:'brakka'});assert.equal(b.radius,.4);assert.equal(b.height,2.2);
});
test('uniform GLB scaling scales geometry, pivots and bind matrices without changing motion timing',async()=>{
 const bytes=await readFile(new URL('../assets/pirates/corsair-rigged.glb',import.meta.url)),before=readGLB(bytes),scaled=scaleGLB(bytes,1.6),after=readGLB(scaled);
 assert.ok(Math.abs(measureHeight(scaled).height/measureHeight(bytes).height-1.6)<1e-6);
 assert.deepEqual(after.data.animations.map(a=>a.name),before.data.animations.map(a=>a.name));
 assert.deepEqual(after.data.nodes.map(n=>n.rotation),before.data.nodes.map(n=>n.rotation));
 for(let i=0;i<before.data.nodes.length;i++)if(before.data.nodes[i].translation)
  for(let j=0;j<3;j++)assert.ok(Math.abs(after.data.nodes[i].translation[j]-before.data.nodes[i].translation[j]*1.6)<1e-8);
});
test('installed enemies have exact requested heights, shared atlases, independent rigs and the actual hip bone',async t=>{
 const old=globalThis.createImageBitmap;
 globalThis.createImageBitmap=async blob=>{const b=Buffer.from(await blob.arrayBuffer());return {width:b.readUInt32BE(16),height:b.readUInt32BE(20),close(){}};};
 t.after(()=>{if(old)globalThis.createImageBitmap=old;else delete globalThis.createImageBitmap;});
 const fetchImpl=async url=>{const b=await readFile(url);return {ok:true,arrayBuffer:async()=>b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength)};};
 const library=new HeroModelLibrary({enemies:true,fetchImpl});t.after(()=>library.dispose());
 for(const enemy of GHOST_CREW) {
  const asset=await library.prepare(enemy.id);asset.mesh.computeBoundingBox();
  assert.ok(Math.abs((asset.mesh.boundingBox.max.y-asset.mesh.boundingBox.min.y)-enemy.visualHeight)<1e-5,enemy.id);
  assert.equal(asset.mesh.geometry.groups.length,0,'one skinned draw per enemy');
  assert.ok(asset.mesh.material.map&&asset.mesh.material.emissiveMap);
  const a=library.create(enemy.id),b=library.create(enemy.id);
  try{
   assert.notEqual(a.mesh.skeleton,b.mesh.skeleton);assert.equal(a.mesh.geometry,b.mesh.geometry);assert.equal(a.hip.name,'Hips');
   const rest=a.rest.map(r=>r.quaternion.clone());
   a.update({heroId:'corsair',moving:true},0);a.update({heroId:'corsair',moving:true},350);
   a.update({heroId:'corsair',jumping:true,lift:1},400);a.update({heroId:'corsair',jumping:true,lift:1},700);
   assert.equal(a.hip.position.y,a.hipY,'server physics overrides only actual hip lift');
   a.update({heroId:'corsair'},4000);assert.equal(a.animator.clip,null);
   assert.ok(a.rest.every((r,i)=>r.bone.quaternion.angleTo(rest[i])<1e-6));
   const camera=heroP45Camera(ENEMY_RASTER),point=new THREE.Vector3(),half=ENEMY_RASTER.size/2;
   for(const clip of asset.clips)for(let direction=0;direction<8;direction++)for(let frame=0;frame<Math.ceil(clip.duration*12);frame++){
    a.mixer.stopAllAction();for(const r of a.rest){r.bone.position.copy(r.position);r.bone.quaternion.copy(r.quaternion);}
    a.actions.get(clip.name).reset().play();a.mixer.setTime(frame/12);a.root.rotation.y=direction*Math.PI/4;
    a.root.updateMatrixWorld(true);a.mesh.skeleton.update();
    for(let i=0;i<a.mesh.geometry.attributes.position.count;i++){
     a.mesh.getVertexPosition(i,point);point.applyMatrix4(a.mesh.matrixWorld).project(camera);
     const x=(point.x+1)*half,y=(1-point.y)*half;
     assert.ok(x>2&&y>2&&x<ENEMY_RASTER.size-3&&y<ENEMY_RASTER.size-3,enemy.id+' padded animation frame');
    }
   }
  }finally{a.dispose();b.dispose();}
 }
});
test('scaled enemies can be hit above the regular human hit volume',()=>{
 const world=new ShipWarsMatch(),ship=world.ships[1],actor=world.crew.find(a=>a.team===ship.team&&a.enemyType==='brakka');
 actor.local={x:0,y:0};for(const other of world.crew)if(other!==actor)other.dead=true;
 ship.components=[];actor.stationId=null;
 const p=damageWorldPoint(ship,{x:-1,y:0}),q=damageWorldPoint(ship,{x:1,y:0}),z=crewElevation(ship,actor)+1.8;
 const shell={...p,z,team:'azure',vx:1,vy:0};const hp=actor.hp;
 advancePiercing(world,shell,{...q,z});assert.equal(actor.hp,hp-85);
 world.respawnActor(actor);actor.local={x:0,y:0};actor.enemyType=null;
 advancePiercing(world,{...p,z,team:'azure',vx:1,vy:0},{...q,z});assert.equal(actor.hp,actor.maxHp);
});
