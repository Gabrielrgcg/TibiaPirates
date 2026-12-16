import test from 'node:test';
import assert from 'node:assert/strict';
import {ShipWarsMatch,shipObjects} from '../src/simulation.mjs';
import {constructionHull} from '../src/ship-construction.mjs';
import {planDeckPath} from '../src/navigation.mjs';
import {botPlanningState,botPlanningStats,advanceBotPlanning} from '../src/bot-planning.mjs';
import {navigationStats} from '../src/planning-metrics.mjs';

function fixture(){const hull=constructionHull(29,11,'two-deck'),w=new ShipWarsMatch({bots:false,shipLoadouts:{azure:{layout:{version:2,...hull,fittings:[]}}}}),s=w.ships[0],a=w.crew.find(a=>a.team===s.team);a.bot=true;a.local={x:0,y:1,z:.85};return {w,s,a,goal:{x:7,y:1,z:4}};}
test('cold graph construction and search yield to a fixed quota; pending is not unreachable',()=>{
 const {w,s,a,goal}=fixture();w.botPlanningQuota=32;w.setDestination(a,goal);
 assert.equal(botPlanningState(a),'pending');assert.ok(a.destination);assert.equal(a.path.length,0);
 let ticks=0;
 while(botPlanningState(a)==='pending'&&ticks++<2000){w.time+=1/30;advanceBotPlanning(w);w.followPath(a,s,0);}
 assert.ok(ticks>1);assert.equal(botPlanningState(a),'idle');assert.ok(a.path.some(p=>p.rampId));
 assert.deepEqual(a.path,planDeckPath({x:0,y:1,z:.85},goal,shipObjects(s),s));
 assert.ok(botPlanningStats(w).maxUnitsPerTick<=32);
});
test('pending routes cancel on release, death and navigation changes; human paths stay synchronous',()=>{
 const {w,s,a,goal}=fixture();w.botPlanningQuota=1;w.setDestination(a,goal);assert.equal(botPlanningState(a),'pending');
 w.releaseActor(a);assert.equal(botPlanningState(a),'idle');
 a.dead=false;w.setDestination(a,goal);a.dead=true;w.time+=1/30;advanceBotPlanning(w);assert.notEqual(botPlanningState(a),'pending');
 a.dead=false;w.setDestination(a,goal);s.deckRevision++;w.time+=1/30;advanceBotPlanning(w);assert.notEqual(botPlanningState(a),'pending');
 a.bot=false;a.dead=false;w.setDestination(a,goal);assert.ok(a.path.length);assert.equal(botPlanningState(a),'idle');
});
test('two queued bots share one cold graph and the same global allowance',()=>{
 const {w,s,a,goal}=fixture(),b=w.crew.find(c=>c.team===a.team&&c!==a);w.botPlanningQuota=32;
 b.bot=true;b.local={x:1,y:1,z:.85};w.setDestination(a,goal);w.setDestination(b,{...goal,x:6});
 let ticks=0;
 while((botPlanningState(a)==='pending'||botPlanningState(b)==='pending')&&ticks++<2000){
  w.time+=1/30;advanceBotPlanning(w);w.followPath(a,s,0);w.followPath(b,s,0);
 }
 assert.ok(a.path.length&&b.path.length);assert.equal(navigationStats(shipObjects(s)).graphBuilds,1);
 assert.ok(botPlanningStats(w).maxUnitsPerTick<=32);
});
