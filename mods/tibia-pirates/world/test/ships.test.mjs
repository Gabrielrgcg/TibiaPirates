import {shipObjects} from '../../naval/src/naval-core.mjs';
import test from 'node:test';import assert from 'node:assert/strict';import {WorldStore} from '../store.mjs';import {RpgRules,RECIPE} from '../rpg.mjs';import {PersistentWorld} from '../simulation.mjs';import {lanternFixture} from '../../naval/test/helpers/lantern.mjs';import {sourceToWorld} from '../../naval/src/lantern/map.mjs';
function setup(){const atlas=lanternFixture();atlas.source=s=>sourceToWorld(s,atlas.layout);atlas.data={spells:[],monsters:[],spawns:[],shop:{buy:{},sell:{}}};const store=new WorldStore(),world=new PersistentWorld({store,atlas});return {store,world,atlas};}
function vessel(store,account,name){const c=store.createCharacter(account,{name,sex:'male'}),rules=new RpgRules(store,{spells:[]});return store.change(account,c.id,d=>{for(const [type,n]of Object.entries(RECIPE))store.addItem(d,type,n);for(const q of ['rapier','honey','chart'])d.quests[q]={complete:true};rules.buildBoat(d);});}
test('personal vessels have independent identities and survive a world restart without duplicate hulls',()=>{
 const {store,world,atlas}=setup(),a=vessel(store,'one','First Mariner'),b=vessel(store,'two','Second Mariner');assert.notEqual(a.boat.id,b.boat.id);assert.notEqual(a.boat.id,a.id);world.join('one',a.id);world.join('two',b.id);assert.equal(world.ships.length,2);assert(world.ships.every(s=>!['azure','coral'].includes(s.team)));world.close();
 const next=new PersistentWorld({store,atlas});next.join('one',a.id);assert.equal(next.ships.length,1);assert.equal(next.ships[0].id,a.boat.id);assert.equal(store.objects('ship').length,2);next.close();store.close();
});
test('sinking creates one unsecured cargo object, retains fittings, and recovery consumes once',()=>{
 const {store,world}=setup(),c=vessel(store,'one','First Mariner');store.change('one',c.id,d=>{d.bank=100;d.boat.fittings=[{id:'cannon',value:2500}];d.boat.cargo=[{uid:'cargo-one',type:2666,count:1,parent:'inventory'}];});world.join('one',c.id);const ship=world.ships[0];world.sinkShip(ship);world.sinkShip(ship);assert.equal(store.objects('corpse').filter(o=>o.id==='salvage:'+ship.id+':0').length,1);assert.equal(store.object(ship.id).fittings.length,1);assert.equal(store.object(ship.id).cargo.length,0);assert.equal(store.object(ship.id).status,'sunk');world.close();store.close();
});
test('ship consent includes passengers and unarmed ships cannot request cannon fire',()=>{
 const {store,world}=setup(),c=vessel(store,'one','First Mariner'),a=world.join('one',c.id);assert.throws(()=>world.command(a.id,{action:'cannon-fire',weaponId:'forged',aim:{x:1,y:1,z:0}}),/cannon|station/i);const ship=world.ships[0];assert.equal(world.canDamageShip(a,ship),false);world.close();store.close();
});

test('new personal hulls receive distinct clear berths and persist sails and weapon reload state',()=>{
 const {store,world,atlas}=setup(),a=vessel(store,'one','First Mariner'),b=vessel(store,'two','Second Mariner');world.join('one',a.id);world.join('two',b.id);const [one,two]=world.ships;assert(Math.hypot(one.x-two.x,one.y-two.y)>8);one.sails[0].deployment=.4;world.fleet.capture(one);world.close();const next=new PersistentWorld({store,atlas});next.join('one',a.id);assert.equal(next.ships[0].sails[0].deployment,.4);next.close();store.close();
});

test('dormant vessel activation queries nearby sectors rather than scanning every saved hull',()=>{const {store,world}=setup(),c=vessel(store,'one','First Mariner');world.join('one',c.id);world.fleet.records.values=()=>{throw Error('Whole-world hull scan');};assert.doesNotThrow(()=>world.fleet.activate());world.close();store.close();});

test('fresh harbor vessels start with folded sails and a mooring instead of drifting out of reach',()=>{const {store,world}=setup(),c=vessel(store,'one','First Mariner');world.join('one',c.id);const ship=world.ships[0];assert(ship.sails.every(s=>s.deployment===0));assert(world.anchors.states.some(a=>a.shipId===ship.id));world.close();store.close();});


test('replacement anchors consume world rope and iron once while rejecting remote operation',()=>{
 const {store,world}=setup(),c=vessel(store,'one','First Mariner'),a=world.join('one',c.id),ship=world.ships[0],object=shipObjects(ship).find(o=>o.kind==='anchor');
 assert.equal(world.anchorCommand(a.id,'replace').ok,false);world.fleet.attach(a,ship,object.stand);a.stationId=object.id;const ref={shipId:ship.id,partId:object.id};world.anchors.cut(ref);assert.equal(world.anchorCommand(a.id,'replace').ok,false);
 world.update(a,d=>{store.addItem(d,2120,1);store.addItem(d,'world:fitting',1);});assert.equal(world.anchorCommand(a.id,'replace').ok,true);assert.equal(store.amount(world.character(a.id),2120),0);assert.equal(store.amount(world.character(a.id),'world:fitting'),0);assert.equal(world.anchorCommand(a.id,'replace').ok,false);assert.equal(ship.supplies,0);world.close();store.close();
});


test('PvP damage is refused when either vessel carries a peaceful passenger',()=>{
 const {store,world}=setup(),one=vessel(store,'one','First Mariner'),two=vessel(store,'two','Second Mariner'),guest=vessel(store,'guest','Guest Mariner');for(const c of [one,two])store.change(c.id===one.id?'one':'two',c.id,d=>{d.pvp=true;d.boat.pvp=true;});const a=world.join('one',one.id),b=world.join('two',two.id),n=world.join('guest',guest.id);world.safe=()=>false;world.safePoint=()=>false;const s=world.ships.find(s=>s.owner===a.id),t=world.ships.find(s=>s.owner===b.id);world.fleet.attach(a,s,{x:0,y:0});world.fleet.attach(b,t,{x:0,y:0});assert(world.fleet.canDamage(a,t));const hp=world.character(b.id).hp;
 n.activeShipId=s.id;n.team=s.team;n.terrainSupport=null;assert.equal(world.fleet.canDamage(a,t),false);assert.equal(world.hurt(b,50,a),0);assert.equal(world.character(b.id).hp,hp);n.activeShipId=t.id;n.team=t.team;assert.equal(world.fleet.canDamage(a,t),false);assert.equal(world.hurt(b,50,a),0);assert.equal(world.character(b.id).hp,hp);world.close();store.close();
});

test('cannon splash respects structural occlusion and cannot jump to another floor',()=>{
 const {store,world}=setup(),c=vessel(store,'one','First Mariner'),a=world.join('one',c.id);const point=world.point(a),projectile={team:a.team,attackerId:a.id,damage:90};let hits=0;world.hurt=()=>{hits++;};world.land.ray=()=>({t:.5});world.fleet.explode(projectile,{...point,z:point.z+.6},{});assert.equal(hits,0);world.land.ray=()=>null;world.fleet.explode(projectile,{...point,z:point.z+2.35},{});assert.equal(hits,0);world.fleet.explode(projectile,{...point,z:point.z+.6},{});assert(hits>0);world.close();store.close();
});
import {localToWorld} from '../../naval/src/naval-core.mjs';import {seaHeight} from '../../naval/src/weapon-ballistics.mjs';import {deckElevation} from '../../naval/src/deck-geometry.mjs';
test('boarding and station reach use deck-local height on a raised ocean',t=>{
 const {store,world}=setup();t.after(()=>{world.close();store.close();});
 const c=vessel(store,'owner','Tide Mariner'),a=world.join('owner',c.id),ship=world.ships[0];
 world.environment.effects={...world.environment.effects,seaLevel:.775};
 const station=shipObjects(ship).find(o=>o.kind==='anchor'),local=station.stand,height=deckElevation(local,ship);
 world.fleet.attach(a,ship,local);
 assert(Math.abs(a.worldPosition.z-seaHeight(world,ship)-height)<1e-8);
 assert(Math.abs(a.z-height)<1e-8);
 assert.doesNotThrow(()=>world.board(a,ship.id));
});
test('a surface swimmer can climb a reachable hull only with boarding permission and clear footing',t=>{
 const {store,world}=setup();t.after(()=>{world.close();store.close();});
 const c=vessel(store,'owner','Hull Mariner'),a=world.join('owner',c.id),s=world.ships[0];
 t.mock.method(world.land,'support',()=>null);
 const clearance=t.mock.method(world.land,'clearance',()=>true);
 const ray=t.mock.method(world.land,'ray',()=>null);
 const swim=(y,floor=7)=>{
  const p=localToWorld(s,{x:0,y}),z=seaHeight(world,s);
  world.enterWater(a,{...p,z},{level:z,surfaceZ:z,floor});assert.ok(a.water?.swimming);
 };
 const board=()=>world.command(a.id,{action:'board',shipId:s.id});
 swim(5);assert.throws(board);assert.ok(a.water);
 swim(2.85,8);assert.throws(board);assert.ok(a.water);
 swim(2.85);const record=world.fleet.boat(s);record.pvp=true;assert.throws(board);assert.equal(world.fleet.boardingShipId(a),undefined);record.pvp=false;
 const owner=record.owner;record.owner='someone-else';assert.throws(board);assert.equal(world.fleet.boardingShipId(a),undefined);record.owner=owner;
 ray.mock.mockImplementation(()=>({t:.5}));assert.throws(board);ray.mock.mockImplementation(()=>null);
 clearance.mock.mockImplementation(()=>false);assert.throws(board);clearance.mock.mockImplementation(()=>true);
 assert.equal(world.snapshot(a.id).self.boardingShipId,s.id);
 assert.equal(board().ok,true);assert.equal(a.activeShipId,s.id);assert.equal(a.water,null);
 assert.equal(record.trial.boarded,true);assert.equal(world.snapshot(a.id).self.boardingShipId,undefined);
 swim(-2.85);record.owner='inviting-captain';record.crew.push(a.id);
 assert.equal(world.snapshot(a.id).self.boardingShipId,s.id);
 const x=s.x;s.x+=10;assert.throws(board);assert.ok(a.water);s.x=x;
 assert.equal(board().ok,true);assert.ok(a.local.y<0);record.owner=owner;record.crew.pop();
});
test('vessel drops use deck-local intents under motion, reject fittings and remove empty ground records',t=>{
 const {store,world}=setup();t.after(()=>{world.close();store.close();});const c=vessel(store,'deck-owner','Deck Mariner'),a=world.join('deck-owner',c.id),ship=world.ships[0],helm=shipObjects(ship).find(o=>o.kind==='helm');world.fleet.attach(a,ship,helm.stand);world.update(a,d=>store.addItem(d,2148,2));let destination;
 for(const dx of [-1,-.5,0,.5,1])for(const dy of [-1,-.5,.5,1]){const local={x:a.local.x+dx,y:a.local.y+dy,z:a.local.z},point={...localToWorld(ship,local),z:seaHeight(world,ship)+local.z};try{world.items.dropPoint(a,{shipId:ship.id,point,local});destination={kind:'ground',shipId:ship.id,point,local};break;}catch{}}assert(destination,'A reachable clear deck surface exists');
 const badLocal={x:helm.x,y:helm.y,z:deckElevation(helm,ship)},badPoint={...localToWorld(ship,badLocal),z:seaHeight(world,ship)+badLocal.z};assert.throws(()=>world.items.dropPoint(a,{kind:'ground',shipId:ship.id,point:badPoint,local:badLocal}),/clear|deck/);
 ship.x+=3;world.fleet.attach(a,ship,a.local);const before=world.character(a.id),coin=before.items.find(i=>i.type===2148),result=world.command(a.id,{action:'transfer-item',uid:coin.uid,count:1,from:{kind:'inventory'},to:destination,sourceRevision:before.inventoryRevision,destinationRevision:0,receipt:'moving-deck-drop'}),object=store.object(result.objectId);assert.equal(object.support.shipId,ship.id);assert(Math.abs(object.position.x-destination.point.x-3)<.001);assert.equal(object.support.local.z,deckElevation(object.support.local,ship));
 world.command(a.id,{action:'transfer-item',uid:object.items[0].uid,count:1,from:{kind:'world',objectId:object.id},to:{kind:'inventory'},sourceRevision:object.revision,destinationRevision:world.character(a.id).inventoryRevision,receipt:'take-deck-drop'});assert.equal(store.object(object.id),null);assert.equal(store.gold(world.character(a.id)),2);
});

test('a starter boat can sail beyond the bay with a harbor lesson still pending',t=>{
 const {store,world,atlas}=setup();
 t.after(()=>{world.close();store.close();});
 const c=vessel(store,'voyager','Voyaging Mariner'),actor=world.join('voyager',c.id),ship=world.ships[0];
 const record=world.fleet.boat(ship);
 Object.assign(record.trial,{boarded:true,helm:true,sails:true,anchor:true,buoy:true,returned:true});
 world.fleet.attach(actor,ship,{x:0,y:0});
 actor.stationId='helm';actor.inputTime=world.time;
 const berth=atlas.cities.find(city=>city.id==='rookgaard').berth;
 Object.assign(ship,{x:berth.x+66,y:berth.y,vx:2,vy:0,throttle:1});
 world.fleet.update(.05);
 assert.equal(ship.x,berth.x+66);
 assert.equal(ship.vx,2);
 assert.equal(ship.throttle,1);
 assert.equal(record.departureReady,false);
 assert.ok(!record.trial.repair);
});
