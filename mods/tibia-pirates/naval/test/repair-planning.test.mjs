import test from 'node:test';
import assert from 'node:assert/strict';
import {ShipWarsMatch,shipObjects} from '../src/simulation.mjs';
import {stepCrewJob} from '../src/crew-jobs.mjs';
import {constructionHull} from '../src/ship-construction.mjs';
import {planDeckPath} from '../src/navigation.mjs';
import {navigationStats} from '../src/planning-metrics.mjs';
import {crewClaims,withCrewClaims} from '../src/crew-claims.mjs';
import {StableFrontier} from '../src/stable-frontier.mjs';
import {heroById} from '../src/heroes.mjs';

test('helm and sail jobs skip repair queries entirely',()=>{
 const w=new ShipWarsMatch({bots:false}),s=w.ships[0];
 Object.defineProperty(s,'repairSites',{get(){throw Error('ineligible repair query');}});
 for(const role of ['helm','rigger']){
  const a=w.crew.find(a=>a.team===s.team&&a.role===role);
  stepCrewJob(w,a,s,.03,shipObjects(s));
 }
});
test('claims follow sequential selection, release, death and roster replacement',()=>{
 const w={time:0,crew:[]},a={id:'a',team:'t'},b={id:'b',team:'t'};w.crew=[a,b];
 withCrewClaims(w,a,()=>{a.repair={targetId:'first'};});
 withCrewClaims(w,b,()=>{assert.equal(crewClaims(w).has(a.team,'first',b,['repair']),true);});
 withCrewClaims(w,a,()=>{a.repair=null;a.botTask={targetId:'second'};});
 withCrewClaims(w,b,()=>{assert.equal(crewClaims(w).has(a.team,'first',b,['repair']),false);assert.equal(crewClaims(w).has(a.team,'second',b,['task']),true);});
 a.dead=true;withCrewClaims(w,b,()=>assert.equal(crewClaims(w).has(a.team,'second',b,['task']),false));
 w.crew=[b];withCrewClaims(w,b,()=>assert.equal(crewClaims(w).has(a.team,'second',b,['task']),false));
});
test('two repair bots claim sequentially and spend the exact live repair supply in one tick',()=>{
 const w=new ShipWarsMatch({bots:false}),s=w.ships[0],a=w.crew.find(a=>a.team===s.team),b=w.crew.find(c=>c.team===s.team&&c!==a);
 w.crew=[a,b];s.components=[0,1].map(n=>({id:`test-${n}:cannon`,objectId:`test-${n}`,role:'cannon',x:n,y:0,z:.85,hp:0,maxHp:100,destroyed:true}));s.damageRevision++;
 a.local={x:0,y:0};b.local={x:1,y:0};a.z=b.z=.85;a.bot=b.bot=true;a.moving=b.moving=false;a.stationId=b.stationId=null;
 const supplies=s.supplies;
 const act=actor=>withCrewClaims(w,actor,()=>{w.repairBotStep(actor,s,.1);actor.botTask={kind:'Repairing',targetId:actor.repair?.targetId??actor.repairApproachId};});
 act(a);act(b);assert.equal(a.repair.targetId,'repair:test-0:cannon');assert.equal(b.repair.targetId,'repair:test-1:cannon');
 const repaired=.1*30*(heroById(a.heroId).repairSpeed+heroById(b.heroId).repairSpeed);
 assert.ok(Math.abs(s.components.reduce((n,c)=>n+c.hp,0)-repaired)<1e-9);
 assert.ok(Math.abs(s.supplies-(supplies-repaired/9))<1e-9);
});
test('construction failures are cached with exact endpoints, floor, ramp and navigation revision',()=>{
 const hull=constructionHull(15,7,'two-deck'),s={classId:'custom',layout:{version:2,...hull},deckRevision:0,components:[]},objects=[];
 const a={x:0,y:1,z:.85},b={x:40,y:1,z:4};
 assert.deepEqual(planDeckPath(a,b,objects,s),[]);
 const first=navigationStats(objects);
 for(let n=0;n<10;n++)assert.deepEqual(planDeckPath(a,b,objects,s),[]);
 assert.equal(navigationStats(objects).searches,first.searches);
 assert.equal(navigationStats(objects).failureHits-first.failureHits,10);
 planDeckPath({...a,x:.01},b,objects,s);assert.ok(navigationStats(objects).searches>first.searches);
 const before=navigationStats(objects).searches;s.deckRevision++;planDeckPath(a,b,objects,s);
 assert.ok(navigationStats(objects).searches>before);
 const changed=navigationStats(objects).searches;planDeckPath({...a,rampId:'stairs-main'},b,objects,s);
 assert.ok(navigationStats(objects).searches>changed);
 const floor=navigationStats(objects).searches;planDeckPath({...a,z:4},b,objects,s);
 assert.ok(navigationStats(objects).searches>floor);
});
test('frontier preserves open-Set ties when an older node gets a cheaper route',()=>{
 const heap=new StableFrontier();heap.push('older',5,5);heap.push('newer',3,3);heap.push('older',3,3);
 assert.equal(heap.pop().key,'older');assert.equal(heap.pop().key,'newer');
});
test('a failed bot destination skips goal scans and retries after exact start or topology changes',()=>{
 const hull=constructionHull(15,7,'two-deck'),w=new ShipWarsMatch({bots:false,shipLoadouts:{azure:{layout:{version:2,...hull,fittings:[]}}}}),s=w.ships[0],a=w.crew.find(a=>a.team===s.team);
 w.botPlanningQuota=0;a.bot=true;a.local={x:40,y:0,z:.85};const objects=shipObjects(s),goal={x:1,y:1,z:4};
 w.setDestination(a,goal);assert.equal(a.destination,null);const before=navigationStats(objects).searches;
 for(let n=0;n<10;n++)w.setDestination(a,goal);
 assert.equal(navigationStats(objects).searches,before);
 a.local.x+=.01;w.setDestination(a,goal);assert.ok(navigationStats(objects).searches>before);
 s.deckHoles=[{x:0,y:1,z:4,progress:0}];s.deckRevision++;
 w.setDestination(a,goal);assert.equal(a.destination,null);
 a.local={x:0,y:1,z:.85};w.setDestination(a,goal);assert.ok(a.path.length,'restored valid start can find stairs');
});
