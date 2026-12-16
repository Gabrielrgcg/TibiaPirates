import test from 'node:test';
import assert from 'node:assert/strict';
import {ShipWarsMatch, shipObjects, createCaravelBlueprint} from '../src/simulation.mjs';
import {componentByRole} from '../src/component-damage.mjs';
import {interactionTarget,interactionHighlight} from '../src/interaction.mjs';
import {repairSites} from '../src/repair-targets.mjs';
import {defaultLayout} from '../src/ship-classes.mjs';
import {validateLayout} from '../src/fitting-rules.mjs';
const fixture=()=>{const world=new ShipWarsMatch({bots:false,oceanEffects:{waves:[],vortex:null}}),ship=world.ships[0],actor=world.join('p',{team:ship.team});world.crew=[actor];return {world,ship,actor};};
const hold=(w,a,s,seconds,extra={})=>{for(let t=0;t<seconds-1e-8;t+=.05){w.input('p',{itemSlot:3,hammer:!a.hammer||w.time>=a.hammer.startedAt+.65-1e-8,lookYaw:a.facing-Math.PI/2,...extra});w.crewStep(a,s,Math.min(.05,seconds-t));w.time+=.05;}};
test('repair chests disappear from presets, physical geometry and legacy layouts',()=>{
 const {ship}=fixture();assert.ok(!shipObjects(ship).some(o=>o.kind==='repair'));assert.ok(!createCaravelBlueprint(ship).some(p=>p.kind==='repair-chest'));
 const layout=defaultLayout();layout.fittings.push({id:'repair',model:'repair-chest',x:-3,y:1.65,rotation:0});const result=validateLayout(layout,undefined,{preview:true});assert.equal(result.ok,true,result.error);assert.ok(!result.layout.fittings.some(f=>f.model==='repair-chest'));
});
test('slot 3 repairs contacted wreckage with persistent progress and exact supply cost',()=>{
 const {world,ship,actor}=fixture(),c=componentByRole(ship,'port-0','cannon');c.hp=0;c.destroyed=true;ship.damageRevision++;actor.local={x:c.x,y:c.y+.65};
 actor.facing=-Math.PI/2;const target=repairSites(ship).find(t=>t.componentId===c.id);assert.ok(target);assert.equal(interactionTarget(actor,ship,world,shipObjects(ship),target.id),null);
 const supplies=ship.supplies;hold(world,actor,ship,1);assert.ok(Math.abs(c.hp-30)<1e-8);assert.equal(c.destroyed,true);assert.ok(Math.abs(ship.supplies-(supplies-30/9))<1e-8);
 world.input('p',{itemSlot:1});world.crewStep(actor,ship,.1);assert.equal(actor.hammer,null);assert.ok(Math.abs(c.hp-30)<1e-8);
 hold(world,actor,ship,5);assert.equal(c.hp,c.maxHp);assert.equal(c.destroyed,false);assert.ok(actor.hammer,'an explicit click can finish its swing after repair completes');
});
test('hammer repairs while moving, but stale input, bot claims and knockdown stop its work',()=>{
 const {world,ship,actor}=fixture(),c=componentByRole(ship,'port-0','cannon');c.hp=0;c.destroyed=true;ship.damageRevision++;actor.local={x:c.x,y:c.y+.65};actor.facing=-Math.PI/2;
 hold(world,actor,ship,.1);const hp=c.hp;hold(world,actor,ship,.05,{moveX:.1});assert.ok(c.hp>hp);assert.ok(actor.hammer);
 actor.local={x:c.x,y:c.y+.65};const stale=c.hp;world.time+=1;world.crewStep(actor,ship,.05);assert.equal(actor.hammer,null);assert.equal(c.hp,stale);
 const other={...actor,id:'q',playerId:null,bot:true,repair:{targetId:'repair:'+c.id},input:{}};world.crew.push(other);hold(world,actor,ship,.1);assert.equal(c.hp,stale,'bot repair claims remain respected');
 actor.knockdown={};world.stepHammer(actor,ship,{hammer:true},.1);assert.equal(actor.hammer,null);assert.equal(c.hp,stale);
});

test('repair claims stay outside E targeting while extraction identifies its operator',()=>{
 const {world,ship,actor}=fixture(),c=componentByRole(ship,'port-0','cannon');
 c.hp=0;c.destroyed=true;ship.damageRevision++;actor.local={x:c.x,y:c.y+.65};
 const repair=repairSites(ship).find(t=>t.componentId===c.id);
 const helper={...actor,id:'helper',playerId:null,name:'Shipwright',bot:true,repair:{targetId:repair.id},stationId:null};
 world.crew.push(helper);
 let target=interactionTarget(actor,ship,world,shipObjects(ship),repair.id);assert.equal(target,null);assert.equal(helper.repair.targetId,repair.id);
 helper.repair=null;
 const site={id:'embedded-harpoon',team:'coral',targetId:ship.id,anchor:{...actor.local,z:repair.z}};
 world.tethers=[site];helper.extraction={targetId:site.id};
 target=interactionTarget(actor,ship,world,shipObjects(ship),site.id);
 assert.equal(target.kind,'extraction');assert.equal(target.busy,true);assert.equal(target.occupant,helper);
 helper.dead=true;target=interactionTarget(actor,ship,world,shipObjects(ship),site.id);
 assert.equal(target.busy,false);assert.equal(target.occupant,undefined);
});
test('deck holes repair individually from an intact edge and invalidate topology',()=>{
 const {world,ship,actor}=fixture();ship.deckHoles=[{x:0,y:0,z:.85,progress:0},{x:2,y:0,z:.85,progress:0}];ship.deckRevision++;ship.damageRevision++;actor.local={x:.7,y:0};const rev=ship.deckRevision;
 actor.facing=Math.PI;const target=repairSites(ship).find(t=>t.repairKind==='deck');assert.ok(target);assert.equal(interactionTarget(actor,ship,world,shipObjects(ship),target.id),null);hold(world,actor,ship,3);
 assert.equal(ship.deckHoles.length,1);assert.equal(ship.deckHoles[0].x,2);assert.equal(ship.deckRevision,rev+1);assert.ok(Math.abs(ship.supplies-90)<1e-8);
 hold(world,actor,ship,1);assert.equal(ship.deckHoles[0].progress,0);
});
test('interaction targeting is stable, respects height and locks current station actions',()=>{
 const {world,ship,actor}=fixture();const o=shipObjects(ship).find(o=>o.id==='harpoon-port');actor.local={...o.stand};assert.equal(world.interact('p',o.id),true);
 assert.equal(interactionTarget(actor,ship,world,shipObjects(ship)).id,o.id);ship.harpoons[0].loaded=false;assert.match(interactionTarget(actor,ship,world,shipObjects(ship)).action,/Reload/);
 actor.stationId=null;actor.z=9;assert.equal(interactionTarget(actor,ship,world,shipObjects(ship)),null);
});
test('broken parents and supporting deck must be repaired before their children',()=>{
 const {ship}=fixture(),mast=componentByRole(ship,'rigging','mast'),sail=componentByRole(ship,'rigging','sail');mast.hp=0;mast.destroyed=true;sail.hp=0;sail.destroyed=true;
 assert.ok(repairSites(ship).some(s=>s.componentId===mast.id));assert.ok(!repairSites(ship).some(s=>s.componentId===sail.id));ship.deckHoles=[{x:mast.x,y:mast.y,z:.85,progress:0}];ship.deckRevision++;assert.ok(!repairSites(ship).some(s=>s.componentId===mast.id));
});

test('universal highlights have finite geometry for stations, wreckage, holes and harpoons',()=>{
 const {ship,actor,world}=fixture(),c=componentByRole(ship,'port-0','cannon');c.hp=0;c.destroyed=true;ship.damageRevision++;
 const targets=[...shipObjects(ship),...repairSites(ship),{id:'deck',kind:'repair-target',repairKind:'deck',x:0,y:0,z:.85,stand:{x:0,y:0}},{id:'rope',kind:'extraction',x:0,y:0,z:.85,stand:{x:0,y:0}}];
 for(const target of targets)for(const line of interactionHighlight(target))for(const p of line)assert.ok([p.x,p.y,p.z].every(Number.isFinite),target.id);
});

for(const mode of ['expedition','competition'])test(mode+' initializes direct repair targets for its actual equipment and hull',async()=>{
 const {FishingExpedition}=await import('../../fishing/src/simulation.mjs'),{FishingCompetition}=await import('../../fishing/src/competition.mjs');
 const w=mode==='competition'?new FishingCompetition({crewSize:2}):new FishingExpedition({bots:false}),a=w.join('p',{team:'azure'});w.start();const s=w.ships[0];
 const c=componentByRole(s,s.harpoons[0].id,'harpoon');assert.ok(c);c.hp=0;c.destroyed=true;s.damageRevision++;a.local={x:c.x,y:c.y+.6};
 a.facing=s.heading-Math.PI/2;assert.ok(repairSites(s).some(t=>t.componentId===c.id));hold(w,a,s,1);assert.ok(c.hp>0);w.input('p',{});w.crewStep(a,s,0);s.hp-=100;
 assert.ok(repairSites(s).some(t=>t.repairKind==='hull'));
});

test('remote forged targets cannot repair and snapshots copy hammer state and repair progress',()=>{
 const {world,ship,actor}=fixture(),c=componentByRole(ship,'port-0','cannon');c.hp=0;c.destroyed=true;ship.damageRevision++;
 hold(world,actor,ship,.2,{targetId:'repair:'+c.id});assert.equal(c.hp,0);assert.ok(!actor.repair);
 actor.local={x:c.x,y:c.y+.65};actor.facing=-Math.PI/2;hold(world,actor,ship,.2);const snapshot=world.snapshot(),saved=snapshot.crew.find(a=>a.id===actor.id).hammer;
 assert.ok(saved);assert.ok(snapshot.ships[0].repairSites.some(t=>t.componentId===c.id&&t.progress===c.hp/c.maxHp));saved.startedAt=999;assert.notEqual(actor.hammer.startedAt,999);
 world.input('p',{});world.crewStep(actor,ship,0);actor.local={x:0,y:0};const hp=c.hp;hold(world,actor,ship,.2);assert.equal(c.hp,hp);assert.ok(!actor.repair);
});
test('engineers walk to wreckage and repairs are independent of timestep',()=>{
 const {world,ship,actor}=fixture(),c=componentByRole(ship,'port-0','cannon');c.hp=0;c.destroyed=true;ship.damageRevision++;actor.local={x:0,y:1};actor.bot=true;actor.role='engineer';world.bots=true;
 for(let n=0;n<150&&c.hp<10;n++){world.crewStep(actor,ship,.05);world.time+=.05;}assert.ok(c.hp>=10);assert.ok(actor.repair);assert.equal(actor.stationId,null);
 const run=dt=>{const {world,ship,actor}=fixture(),c=componentByRole(ship,'port-0','cannon');c.hp=0;c.destroyed=true;ship.damageRevision++;actor.local={x:c.x,y:c.y+.65};actor.facing=-Math.PI/2;for(let t=0;t<1-1e-8;t+=dt){world.input('p',{itemSlot:3,hammer:true});world.crewStep(actor,ship,dt);world.time+=dt;}return {hp:c.hp,supplies:ship.supplies};};
 const a=run(.1),b=run(.02);assert.ok(Math.abs(a.hp-b.hp)<1e-8);assert.ok(Math.abs(a.supplies-b.supplies)<1e-8);
});

test('disconnect releases hammer work immediately so another defender can work',()=>{
 const {world,ship,actor}=fixture(),c=componentByRole(ship,'port-0','cannon');c.hp=0;c.destroyed=true;ship.damageRevision++;actor.local={x:c.x,y:c.y+.65};actor.facing=-Math.PI/2;hold(world,actor,ship,.2);assert.ok(actor.hammer);
 world.leave('p');assert.equal(actor.repair,null);assert.equal(actor.hammer,null);
});
