import {test} from 'node:test';import assert from 'node:assert/strict';
import {ShipWarsMatch,shipObjects} from '../src/simulation.mjs';
import {sailTrimTarget} from '../src/crew-jobs.mjs';
test('sail manager physically visits every installed sail and respects folded sails and human ownership',()=>{
 const w=new ShipWarsMatch(),ship=w.ships[0],a=w.crew.find(c=>c.team==='azure'&&c.role==='rigger');
 w.environment.sample=()=>({wind:{x:5,y:0},current:{x:0,y:0}});ship.heading=0;
 const visited=new Set();
 for(let n=0;n<1200;n++){
  w.time+=1/30;const before={...a.local};w.crewStep(a,ship,1/30);
  assert.ok(Math.hypot(a.local.x-before.x,a.local.y-before.y)<.3,'no station teleport');
  const sail=ship.sails.find(s=>s.id===a.stationId);
  if(sail){visited.add(sail.id);sail.trim=sailTrimTarget(w,ship,sail);}
 }
 assert.equal(visited.size,ship.sails.length);
 w.releaseActor(a);for(const sail of ship.sails){sail.deployment=0;sail.trim=0;}
 for(let n=0;n<20;n++){w.time+=.1;w.crewStep(a,ship,.1);}assert.equal(a.stationId,null);
 const human=w.join('p',{team:'azure',role:'engineer'}),object=shipObjects(ship).find(o=>o.kind==='rigging');
 human.local={...object.stand};assert.equal(w.interact('p',object.id),true);ship.sails.find(s=>s.id===object.id).deployment=.75;
 for(let n=0;n<30;n++){w.time+=.1;w.crewStep(a,ship,.1);}assert.equal(human.stationId,object.id);assert.notEqual(a.stationId,object.id);
});
test('idle hired deckhands patrol without leaving the deck or spending supplies',()=>{
 const w=new ShipWarsMatch(),ship=w.ships[0],a=w.crew.find(c=>c.team==='azure'&&c.role==='engineer');a.crewJob='deckhand';
 w.ships[1].x=ship.x+200;const start={...a.local},supplies=ship.supplies;
 for(let n=0;n<600;n++){w.time+=1/30;w.crewStep(a,ship,1/30);}
 assert.ok(Math.hypot(a.local.x-start.x,a.local.y-start.y)>.1);assert.equal(ship.supplies,supplies);assert.ok(a.botTask);
});
