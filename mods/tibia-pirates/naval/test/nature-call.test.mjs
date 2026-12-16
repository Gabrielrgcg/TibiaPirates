import test from 'node:test';
import assert from 'node:assert/strict';
import {ShipWarsMatch, sanitizeInput} from '../src/simulation.mjs';
import {HEROES} from '../src/heroes.mjs';
import {GHOST_CREW} from '../src/ghost-crew.mjs';
import {NatureCall, NATURE_CALL, NATURE_CALL_FORMS, castNatureCall} from '../src/nature-call.mjs';
import {speciesById} from '../src/marine-species.mjs';
import {depthProfile} from '../src/marine-depth.mjs';
import {createLoad} from '../src/rigid-body.mjs';
import {seabedLevel} from '../src/ship-hardware.mjs';
import {BountyCampaign} from '../src/bounty-campaign.mjs';
import {BountyStore} from '../src/bounty-store.mjs';

const setup = () => {
  const world = new ShipWarsMatch({bots:false, duration:1000});
  const actor = world.join('caller', {team:'azure',cardUnlocks:['sea-kraken'],heroLoadout:{cardId:'sea-kraken',itemId:'net'}});
  return {world, actor};
};
const summons = world => world.creatures.filter(c => c.summon);

test('Nature Call forms are fixed species cards with unchanged timing',()=>{assert.deepEqual(NATURE_CALL_FORMS.map(f=>f.id),['sea-megalodon','sea-moby-dick','sea-kraken','sea-leviathan']);assert.equal(NATURE_CALL.cooldown,360);assert.equal(NATURE_CALL.duration,15);});

test('every hero and ghost crew can use the same server-owned summon function', () => {
  for (const definition of [...HEROES, ...GHOST_CREW]) {
    const {world,actor} = setup();
    Object.assign(actor, {heroId:definition.id, enemyType:definition.id});
    assert.equal(castNatureCall(world,actor),true,definition.id);
    assert.ok(summons(world).length > 0);
    assert.equal(castNatureCall(world,actor),false);
    assert.equal(world.snapshot().crew.find(a => a.id === actor.id).natureCall.readyAt,360);
  }
});

test('a quick R press survives key-up and client values cannot choose the monster or cooldown', () => {
  const {world,actor} = setup();
  world.input('caller',{natureCall:true,speciesId:'sea-leviathan',cooldown:0,duration:999,team:'coral'});
  world.input('caller',{});
  world.step(.01);
  const first = summons(world).map(c => c.id);
  assert.ok(first.length > 0);
  assert.ok(summons(world).every(c => c.summon.team === actor.team));
  world.input('caller',{natureCall:true}); world.step(.01);
  assert.deepEqual(summons(world).map(c => c.id),first);
  assert.equal(world.snapshot().crew.find(a => a.id === actor.id).natureCall.readyAt,360.01);
});

test('public snapshots never expose summon owner credentials or mutable server state', () => {
  const {world,actor}=setup();castNatureCall(world,actor);
  const state=world.snapshot(),call=state.creatures.find(c=>c.summon).summon;
  assert.equal(call.ownerKey,undefined);
  assert.ok(!JSON.stringify(state).includes('player:caller'));
  call.team='coral';assert.equal(summons(world)[0].summon.team,'azure');
});

test('summons rise from deep water, assist for 15 seconds, dive and are removed', () => {
  for (const speciesId of ['sea-megalodon','sea-kraken','sea-leviathan']) {
    const {world,actor} = setup();
    world.natureCall = new NatureCall(world);actor.heroLoadout.cardId=speciesId;
    assert.equal(castNatureCall(world,actor),true);
    const creatures = summons(world);
    assert.equal(creatures.length,1);
    for (const c of creatures) {
      assert.equal(c.summon.phase,'rising');
      assert.ok(c.z + depthProfile(speciesById(c.speciesId)).top < 0);
      assert.ok(c.z > seabedLevel(c,world.map.seed));
    }
    world.time=NATURE_CALL.rise; world.natureCall.step();
    for (const c of creatures) assert.equal(c.summon.phase,'active');
    world.time=NATURE_CALL.rise+15-.001; world.natureCall.step();
    assert.ok(creatures.every(c => c.summon.phase === 'active'));
    world.time=NATURE_CALL.rise+15; world.natureCall.step();
    assert.ok(creatures.every(c => c.summon.phase === 'diving' && c.attackAt === null));
    world.time+=NATURE_CALL.dive; world.natureCall.step();
    assert.equal(summons(world).length,0);
    assert.equal(world.marine.creatures,world.creatures);
    assert.equal(world.snapshot().creatures.length,6);
  }
});

test('summons use existing species damage on enemies only and never feed on crew', () => {
  const {world,actor}=setup();
  world.natureCall=new NatureCall(world,{random:() => .7});
  castNatureCall(world,actor);
  const c=summons(world)[0],own=world.ships[0],enemy=world.ships[1],species=speciesById(c.speciesId);
  world.time=NATURE_CALL.rise; world.natureCall.step();
  c.x=enemy.x;c.y=enemy.y;
  const hp=enemy.hp,alliedHp=own.hp;
  const forces=()=>world.natureCall.forces(c,.01,createLoad());
  forces(); assert.equal(c.targetId,enemy.id);
  world.time=c.attackAt;forces();
  assert.equal(enemy.hp,hp-species.attack.damage);
  assert.equal(own.hp,alliedHp);
  assert.equal(c.feeding,undefined);
  assert.equal(c.summon.team,'azure');
  world.time=NATURE_CALL.rise+15;world.natureCall.step();
  c.attackAt=world.time;forces();assert.equal(enemy.hp,hp-species.attack.damage);
});

test('invalid actors and no live enemy cannot consume a cooldown', () => {
  for (const state of [{dead:true},{water:{}},{krakenMotion:{}},{krakenGrab:{}}]) {
    const {world,actor}=setup();Object.assign(actor,state);
    assert.equal(castNatureCall(world,actor),false);assert.equal(summons(world).length,0);
  }
  const {world,actor}=setup();world.ships[1].phase='sinking';
  assert.equal(castNatureCall(world,actor),false);
  world.ships[1].phase='sailing';assert.equal(castNatureCall(world,actor),true);
});

test('replacing a crew seat cannot accumulate summon packs beyond the crew limit', () => {
  const {world,actor}=setup();castNatureCall(world,actor);
  world.leave('caller');const replacement=world.join('replacement',{team:'azure',cardUnlocks:['sea-kraken'],heroLoadout:{cardId:'sea-kraken',itemId:'net'}});
  assert.equal(replacement.id,actor.id);
  assert.equal(castNatureCall(world,replacement),false);
  world.natureCall.step();world.time+=NATURE_CALL.dive;world.natureCall.step();
  assert.equal(castNatureCall(world,replacement),true);
});

test('death, hero selection, fleet switching and reconnect do not reset the 360 second cooldown', () => {
  const {world,actor}=setup();castNatureCall(world,actor);
  world.damageActor(actor,10000,'coral');world.respawnActor(actor);
  assert.equal(castNatureCall(world,actor),false);
  world.selectHero('caller','marauder');assert.equal(castNatureCall(world,actor),false);
  const switched=world.switchSeat('caller',{team:'coral'});
  assert.equal(castNatureCall(world,switched),false);
  world.leave('caller');const rejoined=world.join('caller',{cardUnlocks:['sea-kraken'],heroLoadout:{cardId:'sea-kraken',itemId:'net'}});
  assert.equal(castNatureCall(world,rejoined),false);
  world.time=360;world.natureCall.step();assert.equal(castNatureCall(world,rejoined),true);
});

test('summons retreat when the owner leaves or their target sinks; finish removes them', () => {
  for (const action of ['leave','sink','finish','kill']) {
    const {world,actor}=setup();castNatureCall(world,actor);
    const c=summons(world)[0];
    if(action === 'leave')world.leave('caller');
    if(action === 'sink')world.ships[1].phase='sinking';
    if(action === 'finish')world.phase='finished';
    if(action === 'kill')world.marine.hit(c,10000);
    world.natureCall.step();
    if(action === 'finish')assert.equal(summons(world).length,0);
    else if(action === 'kill')assert.ok(!world.creatures.includes(c));
    else {assert.equal(c.summon.phase,'diving');world.time+=NATURE_CALL.dive;world.natureCall.step();assert.equal(summons(world).length,0);}
  }
});

test('ghost AI casts in combat and respects the cooldown without human input', () => {
  const world=new ShipWarsMatch({bots:true});
  world.join('human',{team:'azure'});
  world.ships[1].x=world.ships[0].x+35;world.ships[1].y=world.ships[0].y;
  for(const a of world.crew.filter(a=>a.bot))a.heroLoadout={cardId:'sea-kraken',itemId:'hammer'};
  world.time=30;world.natureCall.step();
  assert.ok(summons(world).some(c => c.summon.team === 'coral'));
  const count=summons(world).length;world.natureCall.step();assert.equal(summons(world).length,count);
});

test('normal physics gives each summon form enemy damage and cleans every summon without harming allies', () => {
  for (const speciesId of ['sea-megalodon','sea-kraken','sea-leviathan']) {
    const {world,actor}=setup();
    world.natureCall=new NatureCall(world);actor.heroLoadout.cardId=speciesId;
    for(const ship of world.ships) {ship.throttle=0;for(const sail of ship.sails)sail.deployment=0;}
    for(const c of world.creatures)c.predator=false;
    world.environment.sample=() => ({height:0,wind:{x:0,y:0},current:{x:0,y:0}});
    assert.ok(castNatureCall(world,actor));
    assert.ok(world.events.some(e=>e.type==='nature-call'));
    const [own,enemy]=world.ships,hp=enemy.hp;
    for(let i=0;i<20*30;i++)world.step(1/30);
    assert.ok(enemy.hp<hp,'form '+speciesId+' attacks through normal physics');
    assert.equal(own.hp,own.maxHp);
    assert.equal(summons(world).length,0);
  }
});

test('campaign ultimates are unavailable before engagement and reset ownership follows a fresh act', t => {
  const store=new BountyStore();
  t.after(()=>store.db.close());
  const world=new BountyCampaign({store});
  world.join('hunter',{profileId:'hunter'});assert.ok(world.campaignCommand('hunter',{action:'create',slot:1}).ok);
  const actor=world.crew.find(a=>a.playerId==='hunter');actor.heroLoadout={cardId:'sea-kraken',itemId:'hammer'};actor.cardUnlocks=['sea-kraken'];
  assert.equal(castNatureCall(world,actor),false);
  world.input('hunter',{natureCall:true});
  world.campaignPhase='combat';world.natureCall.step();assert.equal(summons(world).length,0);
  assert.equal(castNatureCall(world,actor),true);
  world.campaignPhase='defeat';world.natureCall.step();assert.equal(summons(world).length,0);
  assert.ok(world.campaignCommand('hunter',{action:'sail',act:0,campaignId:world.profile.id,revision:world.profile.revision}).ok);
  assert.equal(world.natureCall.world,world);
});
