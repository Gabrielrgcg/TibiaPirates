import test from 'node:test';
import assert from 'node:assert/strict';
import {SPECIES} from '../src/catalog.mjs';
import {applySwimmingForces,swimmingCourse} from '../src/swimming.mjs';
import {createLoad,integrateLoad} from '../../naval/src/rigid-body.mjs';
const delta=a=>Math.atan2(Math.sin(a),Math.cos(a));
const body=s=>({...s,x:300,y:250,vx:0,vy:0,heading:0,turnRate:0,inertia:s.mass*s.length*s.length/12,courseHeading:0,nextCourseAt:100,swimSeed:.37,swimPhase:0});
function step(c,s,desired,dt=1/120){const load=createLoad();applySwimmingForces(c,s,desired,{x:0,y:0},1,false,false,load,dt);integrateLoad(c,load,dt);c.x+=c.vx*dt;c.y+=c.vy*dt;c.heading=delta(c.heading+c.turnRate*dt);return load;}

test('all species expose individual turn limits, acceleration and swimming cadence',()=>{
  for(const s of SPECIES){assert.ok(s.maxTurnRate>0);assert.ok(s.turnAcceleration>0);assert.ok(s.tailBeatHz>0);assert.ok(s.lateralResistance>s.resistance);}
  assert.ok(SPECIES.find(s=>s.id==='sea-bottlenose-dolphin').maxTurnRate>SPECIES.find(s=>s.id==='sea-manta-ray').maxTurnRate*3);
  assert.ok(SPECIES.find(s=>s.id==='sea-blue-whale').maxTurnRate<SPECIES.find(s=>s.id==='sea-bluefin-tuna').maxTurnRate);
});

test('swimmers turn nose first with bounded species steering and little lateral slip',()=>{
  for(const s of SPECIES){const c=body(s);for(let n=0;n<360;n++)step(c,s,0);
    let largestSlip=0;
    for(let n=0;n<1800;n++){step(c,s,Math.PI/2);assert.ok(Math.abs(c.turnRate)<=s.maxTurnRate+1e-8,s.id);if(Math.hypot(c.vx,c.vy)>.4)largestSlip=Math.max(largestSlip,Math.abs(delta(Math.atan2(c.vy,c.vx)-c.heading)));}
    assert.ok(largestSlip<.25,s.id+' lateral slip '+largestSlip);assert.ok(Math.abs(delta(c.heading-Math.PI/2))<.2,s.id);assert.ok(c.swimPhase>0);
  }
});

test('roaming uses a stable course rather than accumulating endless rotation',()=>{
  const s=SPECIES.find(s=>s.id==='sea-bluefin-tuna'),c=body(s),map={width:768,height:512};
  for(let n=0;n<1200;n++){const desired=swimmingCourse(c,s,n/120,map,{x:280,y:256},false);step(c,s,desired);}
  assert.ok(c.x>310);assert.ok(Math.abs(c.heading)<.3);assert.ok(Math.abs(c.y-250)<3);
});

test('fatigue weakens propulsion while external cable velocity remains physical',()=>{
  const s=SPECIES[1],healthy=body(s),tired=body(s),a=createLoad(),b=createLoad();
  applySwimmingForces(healthy,s,0,{x:0,y:0},1,true,true,a,1/120);applySwimmingForces(tired,s,0,{x:0,y:0},0,true,true,b,1/120);assert.ok(a.x>b.x*3);
  const pulled=body(s);pulled.vx=s.maxSpeed*3;pulled.vy=6;const load=createLoad();applySwimmingForces(pulled,s,0,{x:0,y:0},1,true,false,load,1/120);
  assert.equal(pulled.vx,s.maxSpeed*3);assert.equal(pulled.vy,6);integrateLoad(pulled,load,1/120);assert.ok(pulled.vx>s.maxSpeed);assert.ok(pulled.vy>0);
});
