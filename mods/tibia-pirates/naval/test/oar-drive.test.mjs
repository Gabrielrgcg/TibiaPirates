import test from 'node:test';
import assert from 'node:assert/strict';
import {ShipWarsMatch,shipObjects,TUNING} from '../src/simulation.mjs';
import {stepOars,ROWING} from '../src/oars.mjs';
import {createLoad,addForceAtPoint} from '../src/rigid-body.mjs';
const fixture=(pair=false)=>{const w=new ShipWarsMatch({bots:false,oceanEffects:{waves:[],vortex:null}}),s=w.ships[0],objects=shipObjects(s),stations=objects.filter(o=>o.kind==='oar'),a=w.join('p',{team:s.team});a.local={...stations[0].stand};s.heading=0;s.throttle=0;s.sails.forEach(s=>s.deployment=0);if(pair){const b=w.join('q',{team:s.team});b.local={...stations[1].stand};}w.crew=w.crew.filter(a=>!a.bot);return {w,s,objects,stations,a};};
const step=(f,id='p',input={})=>{f.w.input(id,input);f.w.crewStep(f.w.crew.find(a=>a.playerId===id),f.s,1/30);stepOars(f.s,f.objects,f.w.crew,f.w.time,1/30);f.w.time+=1/30;};
test('holding E on the highlighted oar immediately mounts and rows; release detaches',()=>{
 const f=fixture();assert.equal(f.a.stationId,null);step(f,'p',{useHeld:true,targetId:f.stations[0].id});assert.equal(f.a.stationId,f.stations[0].id);assert.ok(f.s.oars[0].active);assert.ok(f.s.oars[0].force>0);assert.equal(f.w.snapshot().crew.find(a=>a.id===f.a.id).oarHeldId,undefined,'held-action bookkeeping is private');
 step(f,'p',{useHeld:false});assert.equal(f.a.stationId,null);assert.equal(f.s.oars[0].force,0);
});
test('held E never toggles an oar off, and movement/stale input/busy or remote handles cannot row',()=>{
 const f=fixture(true),id=f.stations[0].id;for(let i=0;i<3;i++)step(f,'p',{useHeld:true,interact:true,targetId:id});assert.equal(f.a.stationId,id);
 const other=f.w.crew.find(a=>a.playerId==='q');other.local={...f.a.local};step(f,'q',{useHeld:true,targetId:id});assert.equal(other.stationId,null);
 step(f,'p',{useHeld:true,targetId:id,moveX:.2});assert.equal(f.a.stationId,null);assert.equal(f.s.oars[0].force,0);
 f.a.local={...f.stations[0].stand};step(f,'p',{useHeld:true,targetId:id});f.w.time+=1;f.w.crewStep(f.a,f.s,1/30);stepOars(f.s,f.objects,f.w.crew,f.w.time,1/30);assert.equal(f.a.stationId,null);assert.equal(f.s.oars[0].force,0);
 f.a.local={x:0,y:0};step(f,'p',{useHeld:true,targetId:id,row:true,force:1e9});assert.equal(f.s.oars[0].force,0);
});
test('one oar delivers full motor impulse over a complete stroke at different tick sizes',()=>{
 for(const pieces of [20,40,80,160]){const f=fixture(),dt=1/ROWING.frequency/pieces;f.a.stationId=f.stations[0].id;let impulse=0;
 for(let i=0;i<pieces;i++){f.a.input={row:true};f.a.inputTime=f.w.time;stepOars(f.s,f.objects,f.w.crew,f.w.time,dt);impulse+=f.s.oars[0].force*dt;f.w.time+=dt;}
 assert.ok(Math.abs(impulse-TUNING.thrust/ROWING.frequency)<1e-7,JSON.stringify({pieces,impulse}));}
});
test('late second rower synchronizes strokes; balanced side impulses cancel yaw and sum forward',()=>{
 const f=fixture(true),b=f.w.crew.find(a=>a.playerId==='q');f.a.stationId=f.stations[0].id;b.stationId=f.stations[1].id;b.heroId='cutthroat';f.s.centerOfMass={x:.2,y:.3};
 f.a.input={row:true};f.a.inputTime=0;stepOars(f.s,f.objects,f.w.crew,0,.1);b.input={row:true};b.inputTime=.1;f.a.inputTime=.1;stepOars(f.s,f.objects,f.w.crew,.1,.1);
 assert.equal(f.s.oars[0].phase,f.s.oars[1].phase);const load=createLoad();for(const oar of f.s.oars){const station=f.stations.find(s=>s.id===oar.id);addForceAtPoint(load,f.s,{x:oar.force,y:0},{x:f.s.x+station.x,y:f.s.y+station.y});}
 assert.ok(load.x>0);assert.ok(Math.abs(load.torque)<1e-8,JSON.stringify(load));
});

test('real fleet integration turns opposite ways for single sides and goes straight with both',()=>{
 for(const sides of [[0],[1],[0,1]])for(const heading of [0,.7]){
  const f=fixture(sides.length===2);f.s.heading=heading;f.w.environment.sample=()=>({wind:{x:0,y:0},current:{x:0,y:0}});const start={x:f.s.x,y:f.s.y};
  for(let tick=0;tick<12;tick++){for(let i=0;i<sides.length;i++){const a=f.w.crew[i],oar=f.stations[sides[i]];a.local={...oar.interactionPoint};f.w.input(a.playerId,{useHeld:true,targetId:oar.id});}f.w.step(1/30);}
  assert.ok((f.s.x-start.x)*Math.cos(heading)+(f.s.y-start.y)*Math.sin(heading)>.01);
  if(sides.length===2){assert.ok(Math.abs(f.s.turnRate)<1e-8);assert.ok(Math.abs(f.s.heading-heading)<1e-8);}else assert.ok(f.s.turnRate*(sides[0]===0?1:-1)>0);
 }
});

test('paired rowing preserves both hero power bonuses while cancelling unequal lever arms',()=>{
 const f=fixture(true),b=f.w.crew.find(a=>a.playerId==='q'),dt=1/ROWING.frequency/80;f.a.stationId=f.stations[0].id;b.stationId=f.stations[1].id;b.heroId='cutthroat';f.s.centerOfMass={x:0,y:.3};let impulse=0;
 for(let i=0;i<80;i++){for(const a of [f.a,b]){a.input={row:true};a.inputTime=f.w.time;}stepOars(f.s,f.objects,f.w.crew,f.w.time,dt);const load=createLoad();for(const o of f.s.oars){const station=f.stations.find(s=>s.id===o.id);addForceAtPoint(load,f.s,{x:o.force,y:0},{x:f.s.x+station.x,y:f.s.y+station.y});}assert.ok(Math.abs(load.torque)<1e-8);impulse+=load.x*dt;f.w.time+=dt;}
 assert.ok(Math.abs(impulse-TUNING.thrust*2.3/ROWING.frequency)<1e-7);
});
