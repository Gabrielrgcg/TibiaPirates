import test from 'node:test';
import assert from 'node:assert/strict';
import {ARCADE_SEAS,seaProfile} from '../src/arcade-seas.mjs';
import {generateBountyMap,terrainBody,distanceToSegment} from '../src/bounty-map.mjs';
import {arcadeWeather} from '../src/arcade-rules.mjs';
import {growCluster} from '../src/terrain-clusters.mjs';
import {advanceTerrain,terrainSnapshot,resolveTerrain} from '../src/floating-terrain.mjs';
import {ShipWarsMatch} from '../src/simulation.mjs';
import {hullGeometry,kineticEnergy} from '../src/ship-collision.mjs';
import {polygonContact,transformPolygon} from '../src/convex-geometry.mjs';
import {OceanEnvironment} from '../src/ocean-effects.mjs';
import {BountyCampaign} from '../src/bounty-campaign.mjs';
import {BountyStore} from '../src/bounty-store.mjs';

test('six bounded sea profiles introduce scenery and weather in distinct stages',()=>{
  assert.equal(ARCADE_SEAS.length,6);assert.equal(new Set(ARCADE_SEAS.map(p=>p.id)).size,6);
  for(let index=0;index<6;index++){
    const map=generateBountyMap({index});assert.equal(map.sea.id,seaProfile(index).id);
    assert.ok(map.islands.length<=50);assert.ok(map.islands.filter(o=>o.kind==='iceberg').length<=8);
    assert.ok(map.landmarks.length>=1);assert.ok(map.sailingRoute.length>=5);
  }
  const first=generateBountyMap();assert.ok(first.islands.length>=6&&first.islands.length<=10);assert.equal(first.iceFields.length,0);assert.ok(first.islands.every(o=>!o.kind.startsWith('ice')));
  const coral=generateBountyMap({index:1});assert.ok(coral.islands.filter(o=>o.kind==='coral').length>coral.islands.length/2);
  const ice=generateBountyMap({index:3});assert.ok(ice.islands.filter(o=>o.kind.startsWith('ice')).length>ice.islands.length/2);assert.ok(ice.islands.some(o=>o.model==='ice-path-1'));assert.ok(ice.islands.some(o=>o.kind==='icebank'));
});

test('seeded bounded cluster growth connects similarly sized pieces and preserves open shapes',()=>{
  for(const shape of ['mound','chain','crescent','ridge']){
    const pieces=Array.from({length:7},(_,i)=>({id:String(i),radius:2+(i%3)*.1}));
    const a=growCluster({pieces,shape,seed:860});assert.deepEqual(a,growCluster({pieces,shape,seed:860}));assert.equal(a.length,7);
    for(let i=1;i<a.length;i++)assert.ok(a.slice(0,i).some(p=>Math.hypot(p.x-a[i].x,p.y-a[i].y)<p.radius+a[i].radius));
    assert.ok(a.every(p=>Number.isFinite(p.x)&&Number.isFinite(p.y)));
  }
  assert.throws(()=>growCluster({pieces:Array.from({length:8},()=>({radius:2})),shape:'mound',seed:1}),RangeError);
});

test('all seeds retain map bounds, a large-ship route, spawning space and distinct cluster clearance',()=>{
  for(let index=0;index<6;index++)for(const difficulty of ['story','standard','nightmare'])for(const seed of [0,1,42,860,4294967295]){
    const map=generateBountyMap({index,difficulty,seed});assert.deepEqual(map,generateBountyMap({index,difficulty,seed}));assert.ok(map.generationVersion>3);
    assert.ok(map.islands.filter(o=>o.x>=56&&o.x<=560).length>=map.islands.length*.7,'formations accompany the playable sailing sections');
    assert.ok(map.routeHalfWidth>=Math.hypot(29,11)/2+6,'29x11 hull and turning margin');
    for(const o of map.islands){
      assert.ok(o.x-o.radius>=0&&o.x+o.radius<=map.width&&o.y-o.radius>=0&&o.y+o.radius<=map.height);
      for(let i=1;i<map.sailingRoute.length;i++)assert.ok(distanceToSegment(o,map.sailingRoute[i-1],map.sailingRoute[i])>=o.radius+map.routeHalfWidth-1e-7);
      assert.ok(Math.hypot(o.x-56,o.y-96)>=o.radius+32);assert.ok(Math.hypot(o.x-650,o.y-108)>=o.radius+48);
      for(const p of map.islands)if(p!==o&&p.clusterId!==o.clusterId)assert.ok(Math.hypot(o.x-p.x,o.y-p.y)>o.radius+p.radius+2-1e-7);
    }
    for(const cluster of map.clusters){
      const pieces=map.islands.filter(o=>o.clusterId===cluster.id);assert.equal(pieces.length,cluster.pieces);assert.ok(pieces.length<=7);
      if(pieces.length>1){const size=pieces.map(p=>p.sizeM??p.scale);assert.ok(Math.max(...size)/Math.min(...size)<=1.15/.85+1e-7);}
      const bodies=pieces.map(terrainBody);for(let i=1;i<bodies.length;i++)assert.ok(bodies.slice(0,i).some(p=>polygonContact(transformPolygon(p.geometry.polygons[0],p),transformPolygon(bodies[i].geometry.polygons[0],bodies[i]))),'actual solids touch, not just their bounding circles');
    }
    for(const shortcut of map.shortcuts)for(const o of map.islands)assert.ok(distanceToSegment(o,shortcut.from,shortcut.to)>=o.radius+shortcut.clearance);
  }
});

test('physical cross-current and campaign skip keep the selected act climate',()=>{
  const weather=arcadeWeather(1,4),flow=new OceanEnvironment(860,weather).sample({x:200,y:96}),control=new OceanEnvironment(860,{...weather,currentOffset:{x:0,y:0}}).sample({x:200,y:96});
  assert.ok(Math.abs(flow.current.y-control.current.y-.65)<1e-10);assert.ok(Math.abs(flow.ambientCurrent.y-control.ambientCurrent.y-.65)<1e-10);
  const store=new BountyStore();try{
    for(const index of [0,1,3,5]){const world=new BountyCampaign({store,index});world.join('p'+index,{profileId:'p'+index});world.campaignPhase='cinematic';assert.ok(world.campaignCommand('p'+index,{action:'skip-intro'}).ok);assert.equal(world.weather.weatherLabel,seaProfile(index).weatherLabel);assert.equal(world.environment.effects.palette.base,seaProfile(index).palette.base);}
  }finally{store.close();}
});

test('act weather ceilings survive progress, time completion and include cheap palette metadata',()=>{
  for(let index=0;index<6;index++){
    let energy=0;for(let i=0;i<=40;i++){const weather=arcadeWeather(i/40,index),next=weather.waves.reduce((n,w)=>n+w.amplitude,0);assert.ok(next>=energy-1e-8);energy=next;assert.ok(weather.waves.length<=6);assert.match(weather.palette.base,/^#[0-9a-f]{6}$/i);}
    assert.equal(arcadeWeather(1,index).weatherLabel,seaProfile(index).weatherLabel);
  }
  assert.equal(arcadeWeather(1,0).weatherLabel,'Rippled');assert.equal(arcadeWeather(1,3).weatherLabel,'Wavy');assert.equal(arcadeWeather(1,4).weatherLabel,'Storm');
  const coast=arcadeWeather(.5,4);assert.ok(coast.currentOffset.y>0);assert.equal(coast.currentOffset.x,0);
});

test('ice banks remain static while only capped floes produce moving snapshots',()=>{
  const map=generateBountyMap({index:3}),bodies=map.islands.map(terrainBody),banks=bodies.filter(o=>o.kind==='icebank');assert.ok(banks.length>0);
  const before=banks.map(o=>({x:o.x,y:o.y,heading:o.heading}));advanceTerrain(bodies,.1,map,()=>({x:1,y:1}));
  assert.deepEqual(banks.map(o=>({x:o.x,y:o.y,heading:o.heading})),before);assert.ok(banks.every(o=>o.fixed));
  assert.ok(terrainSnapshot(bodies).length<=8);assert.ok(terrainSnapshot(bodies).every(o=>bodies.find(b=>b.id===o.id).kind==='iceberg'));
});

test('overlapping formations absorb real impact energy without creating seam damage at rest',()=>{
  for(const kind of ['rock','coral','icebank']){
    const map=generateBountyMap({index:3}),cluster=map.clusters.find(c=>c.kind===kind),bodies=map.islands.filter(o=>o.clusterId===cluster.id).map(terrainBody);
    const world=new ShipWarsMatch({map,bots:false,oceanEffects:{waves:[],vortex:null,windScale:0,currentScale:0}}),ship=world.ships[0];
    Object.assign(ship,{x:Math.min(...bodies.map(o=>o.x-o.radius))-hullGeometry(ship).radius-1,y:bodies[0].y,heading:0,vx:10,vy:0,turnRate:0,throttle:0});
    const initial=kineticEnergy(ship);let lost=0;world.resolveShipCollision=()=>resolveTerrain([ship],bodies,(_s,_o,hit)=>{lost+=hit.energyLost;});
    for(let i=0;i<360;i++)world.integrateFleet(1/60,new Map());
    assert.ok(lost>0);assert.ok(lost<=initial+1e-6);assert.ok([ship.x,ship.y,ship.vx,ship.vy,ship.turnRate].every(Number.isFinite));
    Object.assign(ship,{vx:0,vy:0,turnRate:0});const settled=lost;world.resolveShipCollision();assert.equal(lost,settled);
  }
});
