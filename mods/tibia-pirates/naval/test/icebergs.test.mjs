import test from 'node:test';
import assert from 'node:assert/strict';
import {generateBountyMap,terrainBody} from '../src/bounty-map.mjs';
import {icebergModels} from '../src/iceberg-models.mjs';
import {advanceTerrain,resolveTerrain,terrainSnapshot,terrainView,stageIcebergImpact} from '../src/floating-terrain.mjs';
import {ShipWarsMatch} from '../src/simulation.mjs';
import {kineticEnergy,resolveHullCollision,hullContact} from '../src/ship-collision.mjs';
import {BountyCampaign} from '../src/bounty-campaign.mjs';
import {BountyStore} from '../src/bounty-store.mjs';
import {readFileSync} from 'node:fs';
import {SnapshotEncoder,SnapshotDecoder} from '../src/snapshot-codec.mjs';

const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,`${a} != ${b}`);
function fixture(scale=1){
  const w=new ShipWarsMatch({bots:false,oceanEffects:{waves:[],vortex:null}}),ship=w.ships[0];
  Object.assign(ship,{x:100,y:100,heading:0,vx:0,vy:5,turnRate:0});
  const ice=terrainBody({id:'ice',kind:'iceberg',model:'iceberg-1',x:100,y:104,z:0,heading:0,scale});
  return {w,ship,ice};
}
test('five original iceberg recipes expose white crowns over substantial submerged blue keels',()=>{
  assert.equal(Object.keys(icebergModels).length,5);
  for(const [id,m]of Object.entries(icebergModels)){
    assert.match(id,/^iceberg-[1-5]$/);assert.equal(m.options.camera,'Tibia oblique');
    assert.ok(m.scene.parts.some(p=>p.z-p.sz/2<0));assert.ok(m.scene.parts.some(p=>p.z+p.sz/2>0));
    const native=JSON.parse(readFileSync(new URL(`../assets/icebergs/${id}-model.json`,import.meta.url)));
    assert.equal(native.scene.parts.length,m.scene.parts.length);
    for(let i=0;i<m.scene.parts.length;i++)for(const key of ['kind','x','y','z','sx','sy','sz','rx','ry','rz','color'])assert.equal(native.scene.parts[i][key],m.scene.parts[i][key],`${id} native ${key}`);
  }
});
test('authoritative ship hits push ice, damage the hull, and delta-stream motion without rewriting the map',()=>{
  const store=new BountyStore();
  try{
    const w=new BountyCampaign({store}),{ice}=fixture(),ship=w.ships[0];ice.y=103;w.terrain=[ice];w.campaignPhase='combat';
    Object.assign(ship,{x:100,y:100,heading:0,vx:0,vy:6,turnRate:0});
    const encoder=new SnapshotEncoder(),decoder=new SnapshotDecoder(),first=encoder.encode(w.snapshot());decoder.receive(first.event,JSON.parse(first.data));
    w.integrateFleet(1/30,new Map());
    assert.ok(ice.vy>0);assert.ok(ship.hp<ship.maxHp);assert.ok(w.events.some(e=>e.type==='terrain-collision'&&e.kind==='iceberg'));
    const second=encoder.encode(w.snapshot()),packet=JSON.parse(second.data),received=decoder.receive(second.event,packet);
    assert.equal(second.event,'snapshot-delta');assert.ok(!packet.patch.p.some(([key])=>key==='map'));
    close(received.icebergs[0].y,ice.y);close(received.icebergs[0].mass,ice.mass);
  }finally{store.close();}
});
test('icebergs are finite-mass bodies: impact conserves momentum and transfers motion from the ship',()=>{
  const {ship,ice}=fixture(),before=kineticEnergy(ship)+kineticEnergy(ice),momentum=ship.mass*ship.vy;
  assert.equal(ice.fixed,false);assert.ok(ice.mass>0&&Number.isFinite(ice.inertia));assert.ok(hullContact(ship,ice));
  const hit=resolveHullCollision(ship,ice);
  assert.ok(hit.energyLost>0);assert.ok(ice.vy>0);assert.ok(ship.vy<5);
  close(ship.mass*ship.vy+ice.mass*ice.vy,momentum);
  close(kineticEnergy(ship)+kineticEnergy(ice),before-hit.energyLost);
  assert.equal(hit.protectedA,false);assert.equal(hit.protectedB,false);
  const y=ice.y;advanceTerrain([ice],1/30,{width:768,height:192});assert.ok(ice.y>y);
});
test('the workshop push stages a real nonzero contact for every model, heading and placement size',()=>{
  const {ship}=fixture();
  for(const model of Object.keys(icebergModels))for(const heading of [0,.7,1.8,3.1])for(const scale of [1.1,2.1]){
    const ice=terrainBody({id:'demo',kind:'iceberg',model,x:300,y:100,z:0,heading,scale});
    const hit=stageIcebergImpact(ship,ice);assert.ok(hit?.energyLost>0,`${model}/${heading}/${scale}`);assert.ok(Math.hypot(ice.vx,ice.vy)>0);
  }
});
test('volume controls mass and a heavier iceberg recoils less; off-centre hits produce rotation',()=>{
  const light=fixture(),heavy=fixture();heavy.ice.mass*=4;heavy.ice.inertia*=4;
  resolveHullCollision(light.ship,light.ice);resolveHullCollision(heavy.ship,heavy.ice);
  assert.ok(light.ice.vy>heavy.ice.vy);
  const heavyShip=fixture();heavyShip.ship.mass*=4;heavyShip.ship.inertia*=4;resolveHullCollision(heavyShip.ship,heavyShip.ice);
  assert.ok(heavyShip.ice.vy>light.ice.vy,'a heavier ship transfers more motion at the same impact speed');
  close(terrainBody({...light.ice,scale:2}).mass,light.ice.mass*8);
  const {ship,ice}=fixture();ice.x+=4;ice.y=103.7;resolveHullCollision(ship,ice);assert.ok(Math.abs(ice.turnRate)>.01);
});
test('ice formations are deterministic, grouped, in bounds and capped at higher difficulties',()=>{
  let previous=0;
  for(const difficulty of ['story','standard','nightmare']){
    const m=generateBountyMap({index:5,difficulty}),ice=m.islands.filter(o=>o.kind==='iceberg');
    assert.deepEqual(m,generateBountyMap({index:5,difficulty}));assert.ok(ice.length>previous);previous=ice.length;
    assert.ok(m.iceFields.length>=1);assert.ok(ice.length<=8);
    for(const field of m.iceFields){
      const group=m.islands.filter(o=>o.fieldId===field.id);assert.ok(group.length>=1);assert.ok(field.radiusX>0&&field.radiusY>0);
      for(const o of group){assert.ok(((o.x-field.x)/field.radiusX)**2+((o.y-field.y)/field.radiusY)**2<=1.00001);assert.ok(o.x>=o.radius&&o.y>=o.radius&&o.x+o.radius<=m.width&&o.y+o.radius<=m.height);}
    }
    for(const o of ice)for(const p of m.islands)if(o.id!==p.id&&o.clusterId!==p.clusterId)assert.ok(Math.hypot(p.x-o.x,p.y-o.y)>p.radius+o.radius+2);
  }
});
test('ice collides with ice and stationary rocks, slows gradually, and remains inside the sea',()=>{
  const {ice}=fixture(),other=terrainBody({...ice,id:'other',y:ice.y+2});ice.vy=3;
  resolveTerrain([], [ice,other]);assert.ok(other.vy>0);
  const rock=terrainBody({id:'rock',kind:'rock',model:'rock-1',x:ice.x,y:ice.y+2,heading:0,scale:1}),pose=structuredClone(rock);
  ice.vy=4;resolveTerrain([], [ice,rock]);assert.deepEqual(rock,pose);
  Object.assign(ice,{x:767,y:191,vx:20,vy:20,turnRate:1});advanceTerrain([ice],.1,{width:768,height:192});
  assert.ok(ice.x+ice.radius<=768&&ice.y+ice.radius<=192);assert.ok(ice.vx<0&&ice.vy<0);assert.ok(ice.turnRate<1);
});
test('campaign publishes motion separately from the static map and both camera paths interpolate it',()=>{
  const store=new BountyStore();
  try{
    const w=new BountyCampaign({store,index:3}),ice=w.terrain.find(o=>o.kind==='iceberg'),spawn=structuredClone(w.map);
    assert.ok(ice);ice.vx=3;w.campaignPhase='combat';w.integrateFleet(1/30,new Map());
    const state=w.snapshot();assert.deepEqual(w.map,spawn);assert.ok(state.icebergs.some(o=>o.id===ice.id&&o.vx!==0));
    const pose=state.icebergs.find(o=>o.id===ice.id);pose.x=-99;assert.notEqual(ice.x,-99);
    const previous={map:spawn,icebergs:[{...pose,x:10,y:20,heading:Math.PI-.1}]};
    const current={map:spawn,icebergs:[{...pose,x:14,y:24,heading:-Math.PI+.1}]};
    const shown=terrainView(current,previous,.5).find(o=>o.id===ice.id);
    close(shown.x,12);close(shown.y,22);close(Math.abs(shown.heading),Math.PI);
    assert.equal(terrainSnapshot(w.terrain).length,w.terrain.filter(o=>!o.fixed).length);
  }finally{store.close();}
});
