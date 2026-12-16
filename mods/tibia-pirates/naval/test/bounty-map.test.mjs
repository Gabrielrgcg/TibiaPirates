import test from 'node:test';
import assert from 'node:assert/strict';
import {generateBountyMap,terrainBody,distanceToSegment} from '../src/bounty-map.mjs';
import {shoalModels} from '../src/shoal-models.mjs';
import {BountyCampaign} from '../src/bounty-campaign.mjs';
import {BountyStore} from '../src/bounty-store.mjs';
import {kineticEnergy,resolveHullCollision,COLLISION,hullContact,hullGeometry} from '../src/ship-collision.mjs';
import {MORTAR} from '../src/weapon-profile.mjs';
import {readFileSync} from 'node:fs';

test('every sea preserves a large-ship course and open starting and boss areas',()=>{
  for(let index=0;index<6;index++){
    const maps=Array.from({length:16},(_,seed)=>generateBountyMap({index,seed})),islands=maps.flatMap(m=>m.islands),{width,height}=maps[0];
    assert.ok(islands.some(o=>o.y<height/2));assert.ok(islands.some(o=>o.y>height/2));
    for(const m of maps)for(const o of m.islands){
      assert.ok(o.x-o.radius>=0&&o.x+o.radius<=width&&o.y-o.radius>=0&&o.y+o.radius<=height);
      assert.ok(Math.hypot(o.x-56,o.y-96)>=o.radius+32);assert.ok(Math.hypot(o.x-650,o.y-108)>=o.radius+48);
      for(let i=1;i<m.sailingRoute.length;i++)assert.ok(distanceToSegment(o,m.sailingRoute[i-1],m.sailingRoute[i])>=o.radius+m.routeHalfWidth-1e-7);
    }
  }
});

test('six repeatable horizontal acts grow bounded total budgets with act and difficulty',()=>{
  for(const difficulty of ['story','standard','nightmare']){
    let previous=0;
    for(let index=0;index<6;index++){
      const m=generateBountyMap({index,difficulty,seed:860});
      assert.equal(m.width,768);assert.equal(m.height,192);
      assert.deepEqual(m,generateBountyMap({index,difficulty,seed:860}));
      assert.notDeepEqual(m.islands,generateBountyMap({index,difficulty,seed:861}).islands);
      assert.ok(m.islands.length>previous);previous=m.islands.length;assert.ok(m.islands.length<=50);
      if(difficulty!=='story')assert.ok(m.islands.length>generateBountyMap({index,difficulty:difficulty==='standard'?'story':'standard'}).islands.length);
      for(const o of m.islands){
        assert.ok(o.x-o.radius>=0&&o.x+o.radius<=m.width);
        assert.ok(o.y-o.radius>=0&&o.y+o.radius<=m.height);
        for(const p of m.islands)if(p.id!==o.id&&p.clusterId!==o.clusterId)assert.ok(Math.hypot(p.x-o.x,p.y-o.y)>p.radius+o.radius+2);
      }
    }
  }
  for(const options of [{index:6},{index:-1},{difficulty:'invalid'},{seed:NaN}])assert.throws(()=>generateBountyMap(options),RangeError);
});

test('five rock and five coral editor recipes cross the waterline and have distinct geometry',()=>{
  assert.equal(Object.keys(shoalModels).length,10);
  const shapes=new Set();
  for(const [id,model] of Object.entries(shoalModels)){
    assert.match(id,/^(rock|coral)-[1-5]$/);
    assert.equal(model.options.camera,'Tibia oblique');
    assert.ok(model.scene.parts.some(p=>p.z-p.sz/2<0));
    assert.ok(model.scene.parts.some(p=>p.z+p.sz/2>16));
    shapes.add(JSON.stringify(model.scene.parts.map(({color,...p})=>p)));
    const native=JSON.parse(readFileSync(new URL(`../assets/shoals/${id}-model.json`,import.meta.url)));
    assert.equal(native.tool,'surface-model');assert.equal(native.scene.parts.length,model.scene.parts.length);
    for(let i=0;i<model.scene.parts.length;i++)for(const key of ['kind','x','y','z','sx','sy','sz','rx','ry','rz','color'])assert.equal(native.scene.parts[i][key],model.scene.parts[i][key],`${id} native ${key}`);
  }
  assert.equal(shapes.size,10);
});

test('fast ships cannot tunnel through fixed islands in the normal integration path',()=>{
  const store=new BountyStore();
  try{
    const w=new BountyCampaign({store}),ship=w.ships[0],o=terrainBody({id:'swept',model:'rock-1',x:100,y:108,z:0,heading:0,scale:3,radius:5});
    w.terrain=[o];w.campaignPhase='combat';
    Object.assign(ship,{x:100,y:100,heading:0,vx:0,vy:180,turnRate:0,throttle:0});
    w.ships[1].x=600;w.creatures=[];
    w.integrateFleet(.1,new Map());
    assert.ok(w.events.some(e=>e.type==='terrain-collision'));
    assert.ok(ship.hp<ship.maxHp);assert.ok(ship.y<o.y);assert.equal(hullContact(ship,o),null);
  }finally{store.close();}
});

test('pure rotation hits terrain and lethal impacts settle defeat without minting rewards',()=>{
  const store=new BountyStore();
  try{
    const w=new BountyCampaign({store}),ship=w.ships[0],o=terrainBody({id:'rotating',model:'rock-1',x:103,y:103.8,z:0,heading:0,scale:3,radius:5});
    Object.assign(ship,{x:100,y:100,heading:0,vx:0,vy:0,turnRate:2});
    const before=kineticEnergy(ship),hit=resolveHullCollision(ship,o);
    assert.ok(hit.energyLost>0);assert.ok(Math.abs(before-kineticEnergy(ship)-hit.energyLost)<1e-7);
    w.join('p',{profileId:'p'});w.campaignPhase='combat';w.terrain=[o];
    Object.assign(ship,{x:100,y:100,heading:0,vx:0,vy:8,turnRate:0,hp:1});
    w.resolveShipCollision();w.settle();assert.equal(w.campaignPhase,'ship-defeat');assert.equal(store.load('p').gold,0);
    for(let i=0;i<100;i++)w.step(.1);assert.equal(w.campaignPhase,'defeat');assert.equal(store.load('p').gold,0);
  }finally{store.close();}
});

test('fixed island impacts consume actual ship kinetic energy, preserve tangent, and never move the island',()=>{
  const store=new BountyStore();
  try{
    const world=new BountyCampaign({store}),ship=world.ships[0];
    const island=terrainBody({id:'test',model:'rock-1',x:100,y:104,heading:0,scale:3});
    Object.assign(ship,{x:100,y:100,heading:0,vx:2,vy:5,turnRate:0});
    assert.ok(hullContact(ship,island));
    const before=kineticEnergy(ship),pose=structuredClone(island),result=resolveHullCollision(ship,island);
    assert.ok(result.energyLost>0);
    assert.ok(Math.abs(before-kineticEnergy(ship)-result.energyLost)<1e-7);
    assert.equal(result.damageA,result.energyLost/COLLISION.energyPerHp*COLLISION.solidDamageMultiplier);
    const tangent={x:-result.normal.y,y:result.normal.x};
    assert.ok(Math.abs(ship.vx*tangent.x+ship.vy*tangent.y-(2*tangent.x+5*tangent.y))<1e-7);
    assert.deepEqual(island,pose);assert.equal(hullContact(ship,island),null);
    assert.equal(resolveHullCollision(ship,island),null);
  }finally{store.close();}
});

test('resting and separating island contacts deal no damage, speed squared raises impact damage',()=>{
  const store=new BountyStore();
  try{
    const ship=new BountyCampaign({store}).ships[0];let slow;
    for(const speed of [0,-4,2,4]){
      Object.assign(ship,{x:100,y:100,heading:0,vx:0,vy:speed,turnRate:0});
      const island=terrainBody({id:'test',model:'coral-1',x:100,y:104,heading:0,scale:3});
      const result=resolveHullCollision(ship,island);assert.ok(result);
      if(speed<=0)assert.equal(result.damageA,0);
      if(speed===2)slow=result.damageA;
      if(speed===4)assert.ok(Math.abs(result.damageA-slow*4)<1e-7);
    }
  }finally{store.close();}
});

test('campaign installs authoritative terrain, applies hull damage and publishes isolated map snapshots',()=>{
  const store=new BountyStore();
  try{
    for(let index=0;index<6;index++){
      const world=new BountyCampaign({store,index}),ship=world.ships[0];
      assert.equal(world.map.height,192);assert.ok(world.map.islands.length);
      assert.ok(world.ships.every(s=>s.y>10&&s.y<182));
      assert.ok(world.creatures.every(c=>c.x>=10&&c.x<=758&&c.y>=10&&c.y<=182),'ambient wildlife starts inside the shallower sea');
      assert.ok(world.waypoint.y>10&&world.waypoint.y<182);
      const snapshot=world.snapshot();snapshot.map.islands[0].x=-999;assert.notEqual(world.map.islands[0].x,-999);
      const o=world.terrain.find(o=>o.kind==='rock');world.terrain=[o];Object.assign(ship,{x:o.x,y:o.y-2,heading:0,vx:4,vy:4,turnRate:0});
      world.resolveShipCollision();
      const event=world.events.find(e=>e.type==='terrain-collision');
      assert.ok(event);assert.ok(event.energyLost>0);assert.equal(ship.hp,ship.maxHp-event.damage);
      assert.equal(event.damage,event.energyLost/COLLISION.energyPerHp*COLLISION.solidDamageMultiplier);
    }
  }finally{store.close();}
});

test('broadcast metadata is shared and frozen while ordinary snapshots stay independently mutable',()=>{
 const store=new BountyStore();try{
  const world=new BountyCampaign({store,index:2}),a=world.snapshot({immutableMetadata:true}),b=world.snapshot({immutableMetadata:true});
  assert.equal(a.map,b.map);assert.equal(a.campaign.profile,b.campaign.profile);assert.ok(Object.isFrozen(a.map.islands[0]));
  const ordinary=world.snapshot();ordinary.map.islands[0].x=-999;ordinary.campaign.profile.gold=-10;ordinary.campaign.saves.push({id:'local-only'});
  assert.notEqual(world.map.islands[0].x,-999);assert.notEqual(world.profile.gold,-10);assert.equal(world.saves.length,0);
  world.profile={...world.profile,revision:1,gold:42};world.saves=[{id:'new-save'}];
  const next=world.snapshot({immutableMetadata:true});assert.notEqual(next.campaign.profile,a.campaign.profile);assert.equal(next.campaign.profile.gold,42);assert.equal(next.campaign.saves[0].id,'new-save');
  assert.deepEqual(JSON.parse(JSON.stringify(next)),JSON.parse(JSON.stringify(world.snapshot())));
 }finally{store.close();}
});

test('ordinary helmsman completes all voyage beacons as weather rises',()=>{
  const store=new BountyStore();
  try{
    for(let index=0;index<6;index++){
      const w=new BountyCampaign({store,index,difficulty:'story'});
      w.join('sailor',{profileId:'sailor'});w.campaignPhase='approach';
      // A starter with one sail must clear every gate within five simulated minutes.
      for(let n=0;n<9000&&w.campaignPhase==='approach';n++)w.step(1/30);
      assert.equal(w.campaignPhase,'cinematic',`act ${index+1}: the entire route must remain navigable under the rising wind/current field`);
      assert.equal(w.routeIndex,w.route.length-1);assert.ok(w.ships[0].hp>0);
      const [own,boss]=w.ships;
      assert.ok(Math.hypot(boss.x-own.x,boss.y-own.y)-hullGeometry(own).radius-hullGeometry(boss).radius>MORTAR.range,'the drifting boss still lies beyond mortar range after a natural voyage');
    }
  }finally{store.close();}
});
