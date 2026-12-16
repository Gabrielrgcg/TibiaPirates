import test from 'node:test';import assert from 'node:assert/strict';import {testWorld} from './helpers/world.mjs';
test('selection does not attack, attacks can stop independently, and chat does not cancel a route',t=>{
 const f=testWorld();t.after(()=>f.close());const {world,a}=f,p=world.point(a);world.place(a,{...p,x:p.x+15});const q=world.point(a),m={id:'rat',type:'rat',spawn:{},...q,x:q.x+2,hp:20,maxHp:20};world.monsters.set(m.id,m);
 world.command(a.id,{action:'select',targetId:m.id});assert.equal(a.selectedTarget,m.id);assert.equal(a.attackTarget,null);
 world.command(a.id,{action:'attack',targetId:m.id});assert.equal(a.attackTarget,m.id);world.command(a.id,{action:'attack',targetId:null});assert.equal(a.attackTarget,null);assert.equal(a.selectedTarget,m.id);
 a.landDestination={...q,x:q.x+5};world.command(a.id,{action:'chat',text:'hello'});assert.equal(a.landDestination.x,q.x+5);
 world.command(a.id,{action:'chase',enabled:true});assert.equal(a.chase,true);world.input(a.id,{moveX:1},1);assert.equal(a.chasing,false);
});
test('approach acts once on arrival, cancels on movement and refuses another floor',t=>{
 const f=testWorld();t.after(()=>f.close());const {world,a}=f,p=world.point(a),o={id:'near-marker',kind:'chart',name:'Marker',point:{...p,x:p.x+5}};world.content.objects.push(o);
 world.command(a.id,{action:'approach',targetId:o.id,intent:'interact',receipt:'approach-one'});assert(a.pendingAction);assert.equal(world.character(a.id).quests.chart,undefined);
 world.input(a.id,{moveY:1},1);assert.equal(a.pendingAction,null);
 world.command(a.id,{action:'approach',targetId:o.id,intent:'interact',receipt:'approach-two'});world.heroRuntime.sync(a,{...o.point,x:o.point.x-.5});world.interactions.step(a,1/30);assert.equal(a.pendingAction,null);assert.equal(world.character(a.id).quests.chart[o.id],true);
 o.point.z-=2;assert.throws(()=>world.command(a.id,{action:'approach',targetId:o.id,intent:'interact',receipt:'wrong-floor'}),/floor|visible/);
});
test('invalid Use With targets consume neither tools nor rune charges',t=>{
 const f=testWorld();t.after(()=>f.close());const {world,a,store}=f;world.update(a,c=>store.addItem(c,2120));const rope=world.character(a.id).items.find(i=>i.type===2120),before=structuredClone(world.character(a.id).items);
 assert.throws(()=>world.command(a.id,{action:'use-with',uid:rope.uid,target:{kind:'object',id:'missing'},receipt:'bad-rope'}),/target|rope|visible/i);assert.deepEqual(world.character(a.id).items,before);
});
test('authoritative approach walks to a reachable neighbour and never executes a blocked-door route',t=>{
 const f=testWorld();t.after(()=>f.close());const {world,a}=f,p=world.point(a),marker={id:'walk-marker',kind:'chart',name:'Marker',point:{...p,x:p.x+4}};world.content.objects.push(marker);
 world.command(a.id,{action:'approach',intent:'interact',targetId:marker.id,receipt:'walk-to-marker'});
 for(let n=0;n<180&&a.pendingAction;n++){if(n%5===0)world.input(a.id,{},n+1);world.step(1/30);}
 assert.equal(a.pendingAction,null);assert.equal(world.character(a.id).quests.chart[marker.id],true);assert(world.point(a).x>p.x+.5);
 const blocked={...marker,id:'blocked-marker',point:{...world.point(a),x:world.point(a).x+5}};world.content.objects.push(blocked);const path=[];path.waitingDoor='closed-door';t.mock.method(world.land,'requestRoute',()=>({done:true,path}));
 world.command(a.id,{action:'approach',intent:'interact',targetId:blocked.id,receipt:'blocked-marker'});world.interactions.step(a,1/30);assert.equal(a.pendingAction,null);assert.match(a.actionResult.message,/blocked|door/);assert.equal(world.character(a.id).quests.chart[blocked.id],undefined);
});
test('disconnect releases pursuit and pending use while keeping the exposed character and inventory',t=>{
 const f=testWorld();t.after(()=>f.close());const {world,a}=f;world.update(a,c=>{c.combatUntil=160;});a.selectedTarget='rat';a.attackTarget='rat';a.chase=a.chasing=true;a.pendingAction={targetId:'marker'};world.disconnect(a.id);assert.equal(a.pendingAction,null);assert.equal(a.chasing,false);assert.equal(a.attackTarget,null);assert.equal(world.characters.has(a.id),true);assert.equal(world.join('owner',a.id,{resume:true}).id,a.id);
});
test('MMO actor snapshots identify the occupied vessel without exposing private cargo',t=>{const f=testWorld();t.after(()=>f.close());f.a.activeShipId='vessel-fixture';const s=f.world.snapshot(f.a.id),a=s.crew.find(a=>a.id===f.a.id);assert.equal(a.activeShipId,'vessel-fixture');assert.equal(a.cargo,undefined);});
test('simultaneous approaches share a bounded candidate-planning budget and deferred actors progress',t=>{
 const f=testWorld();t.after(()=>f.close());const {world,a}=f,p=world.point(a),target={id:'budget-marker',kind:'chart',point:{...p,x:p.x+4}};world.content.objects.push(target);const actors=Array.from({length:3},(_,n)=>({...a,id:n===0?a.id:'budget-'+n,pendingAction:{targetId:target.id,intent:'interact',receipt:'budget-'+n,at:world.time},intentPlan:null}));for(const actor of actors)world.interactions.step(actor,1/30);assert(actors[0].intentPlan);assert(actors[1].intentPlan);assert.equal(actors[2].intentPlan,null);actors[0].intentPlan=null;world.interactions.step(actors[0],1/30);world.time+=1/30;world.interactions.step(actors[0],1/30);assert.equal(actors[0].intentPlan,null,'Repeated replanning cannot jump ahead of a deferred actor');world.interactions.step(actors[2],1/30);assert(actors[2].intentPlan);target.point={...p,x:p.x+1};world.interactions.step(actors[0],1/30);assert.equal(world.character(a.id).quests.chart[target.id],true);assert.equal(world.interactions.planningQueue.has(a.id),false,'Arrival removes deferred planning work');
});
