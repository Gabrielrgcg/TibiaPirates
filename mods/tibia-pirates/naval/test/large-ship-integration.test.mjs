import {test} from 'node:test';
import assert from 'node:assert/strict';
import {starterBoat,expandBoat,editBoat,checkBoat,boatLayout} from '../src/campaign-shipyard.mjs';
import {ShipWarsMatch,localToWorld,shipObjects,createCaravelBlueprint} from '../src/simulation.mjs';
import {BountyCampaign} from '../src/bounty-campaign.mjs';
import {BountyStore} from '../src/bounty-store.mjs';
import {componentHits,pieceDamageId} from '../src/component-damage.mjs';
import {deckProjectileHit} from '../src/projectile-contact.mjs';
import {stepFlooding,breakDeck} from '../src/deck-damage.mjs';
import {deckContains} from '../src/deck-geometry.mjs';
import {constructionPieceVisible,constructionCrewVisible} from '../src/construction-view.mjs';
import {SnapshotEncoder,SnapshotDecoder} from '../src/snapshot-codec.mjs';
import constructionModels from '../assets/ship-construction/models.json' with {type:'json'};

function boat(length=19,width=7){let b=starterBoat();while(b.length<length)b=expandBoat(b,'length').boat;while(b.width<width)b=expandBoat(b,'width').boat;return editBoat(b,{action:'deck',mode:'two-deck'}).boat;}
function world(b=boat()){
 const checked=checkBoat(b);assert.ok(checked.ready,checked.reason??checked.error);
 const w=new ShipWarsMatch({bots:false,oceanEffects:{waves:[],vortex:null},shipLoadouts:{azure:{layout:checked.layout}}});
 const ship=w.ships[0];Object.assign(ship,{x:100,y:100,heading:0});return {w,ship};
}
test('all 33 native models are registered and large ships initialize their damage components',()=>{
 assert.equal(Object.keys(constructionModels).length,33);
 const {w,ship}=world();assert.ok(ship.components.some(c=>c.model==='construction-rudder-large'));
 assert.ok(createCaravelBlueprint(ship).some(p=>p.kind==='construction-deck-stairs'));
 assert.ok(w.snapshot().ships[0].layout.construction);
});
test('cannon balls pass through real gunport openings and the empty space beneath an upper slab',()=>{
 const {w,ship}=world(),wall=ship.layout.structures.find(p=>p.kind==='construction-hull-gunport-open'&&p.y<0);
 const a=localToWorld(ship,{x:wall.x,y:wall.y-1}),b=localToWorld(ship,{x:wall.x,y:wall.y+1});a.z=b.z=.85+24/32;
 assert.equal(componentHits(w,ship,a,b,0).filter(h=>h.component.objectId===pieceDamageId(wall)).length,0);
 a.z=b.z=3;assert.ok(componentHits(w,ship,a,b,0).some(h=>h.component.objectId===pieceDamageId(wall)));
 const from={...localToWorld(ship,{x:-2,y:1}),z:2},to={...localToWorld(ship,{x:2,y:1}),z:2};
 assert.equal(deckProjectileHit(ship,from,to,0),null);
});
test('a breached upper floor drops crew to the intact lower deck instead of killing them overboard',()=>{
 const {w,ship}=world(),actor=w.join('deck-player',{team:'azure',role:'port'});actor.local={x:0,y:1,z:4};
 breakDeck(w,ship,{...localToWorld(ship,actor.local),z:7},'coral');
 assert.equal(actor.dead,false);assert.equal(actor.water,null);assert.equal(actor.local.z,.85);assert.ok(actor.lift>0);
 assert.equal(deckContains({x:0,y:1,z:.85},ship),true);assert.equal(deckContains({x:0,y:1,z:4},ship),false);
});
test('cutaway presentation follows the occupied floor and does not expose enemy crews through roofs',()=>{
 const {ship}=world(),lower={team:ship.team,local:{x:0,y:1,z:.85}},upper={team:ship.team,local:{x:0,y:1,z:4}},roof=ship.layout.structures.find(p=>p.kind==='deck'&&p.deck===1);
 assert.equal(constructionPieceVisible(roof,ship,lower),false);assert.equal(constructionPieceVisible(roof,ship,upper),true);
 assert.equal(constructionCrewVisible(lower,ship,{team:'coral',local:{z:.85}}),false);assert.equal(constructionCrewVisible(lower,ship,lower),true);
});
test('deck and rig purchases persist atomically; stale or underfunded edits cannot charge the wallet',()=>{
 const store=new BountyStore();try{
  let profile=store.createCampaign('captain',1),base=boat();delete base.deckMode;
  profile=store.saveCampaign('captain',{...profile,gold:1e12,boat:base});
  const command={campaignId:profile.id,revision:profile.revision,action:'deck',mode:'two-deck'},edited=store.editCampaign('captain',command);
  assert.equal(edited.boat.deckMode,'two-deck');assert.ok(edited.gold<profile.gold);assert.deepEqual(edited.boat.items,profile.boat.items);
  assert.throws(()=>store.editCampaign('captain',command),/changed/i);
  const rig=store.editCampaign('captain',{campaignId:edited.id,revision:edited.revision,action:'model',itemId:'rigging',model:'construction-square-large-open'});
  const campaign=new BountyCampaign({store,profile:rig});assert.equal(campaign.ships[0].sails[0].maxArea,36);
  const poor=store.saveCampaign('captain',{...rig,gold:0});assert.throws(()=>store.editCampaign('captain',{campaignId:poor.id,revision:poor.revision,action:'expand',axis:'length'}),/gold/i);
  assert.deepEqual(store.loadCampaign('captain',poor.id).boat,poor.boat);
 }finally{store.close();}
});
test('maximum two-deck ships stream compact layouts and reconstruct both floors through snapshot deltas',()=>{
 const {w}=world(boat(29,11)),snapshot=w.snapshot(),encoder=new SnapshotEncoder(),decoder=new SnapshotDecoder();
 const packet=encoder.encode(snapshot);assert.ok(packet.data.length<24*1024,`Snapshot is ${packet.data.length} bytes`);
 const decoded=decoder.receive(packet.event,JSON.parse(packet.data));assert.ok(decoded.ships[0].layout.structures.some(p=>p.kind==='deck'&&p.deck===1));
 assert.deepEqual(decoded.ships[0].components,snapshot.ships[0].components);
 const component=w.ships[0].components[0];component.hp=0;component.destroyed=true;
 w.time+=.1;const next=encoder.encode(w.snapshot()),again=decoder.receive(next.event,JSON.parse(next.data));assert.equal(again.time,w.time);assert.ok(again.ships[0].layout.structures.length>300);
 assert.equal(again.ships[0].components[0].hp,0);assert.equal(again.ships[0].components[0].destroyed,true);assert.ok(decoded.ships[0].components[0].hp>0);
});

test('the starter battery stays aligned with gunports after full hull growth',()=>{
 const {w,ship}=world(boat(29,11));for(const cannon of ship.cannons){
  const a={...localToWorld(ship,cannon),z:1.6},b={...localToWorld(ship,{x:cannon.x,y:Math.sign(cannon.y)*7}),z:1.6};
  assert.equal(componentHits(w,ship,a,b,.08).filter(h=>h.component.role==='hull').length,0);
 }
});
test('roof breaches do not flood the vessel while a lower breach does',()=>{
 const {w,ship}=world();ship.deckHoles=[{x:0,y:1,z:4,progress:0,team:'coral'}];const before=ship.hp;stepFlooding(w,ship,1);assert.equal(ship.hp,before);
 ship.deckHoles.push({x:0,y:1,z:.85,progress:0,team:'coral'});stepFlooding(w,ship,1);assert.equal(ship.hp,before-2);
});
test('floor-targeted movement takes the stairs and cannot teleport through the upper slab',()=>{
 const {w,ship}=world(),actor=w.join('walker',{team:'azure',role:'port'});actor.local={x:0,y:1,z:.85};
 w.input('walker',{walkToX:1,walkToY:1,walkToDeck:1});assert.equal(actor.destination?.z,4);assert.ok(actor.path.some(p=>p.rampId));
 assert.equal(actor.local.z,.85);
});
test('an upper-deck operator stays at the helm across authoritative ticks',()=>{
 const b=boat(),helm=b.items.find(i=>i.id==='helm');helm.placement.deck=1;
 assert.throws(()=>editBoat(b,{action:'place',itemId:'rudder',placement:{...b.items.find(i=>i.id==='rudder').placement,deck:1}}),/waterline/i);
 const {w,ship}=world(b),actor=w.join('helmsman',{team:'azure'}),station=shipObjects(ship).find(o=>o.id==='helm');actor.local={...station.stand};
 assert.equal(w.interact('helmsman','helm'),true);w.crewStep(actor,ship,.03);assert.equal(actor.stationId,'helm');
});
