import {finishSinkingAftermath} from './helpers/sinking-aftermath.mjs';
import {finishBossDefeat} from './helpers/boss-defeat.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {arcadeWeather,voyageRoute,routeProgress,actGrade} from '../src/arcade-rules.mjs';
import {bountyHull,SHIP_DESIGNS} from '../src/bounty-ships.mjs';
import {BountyCampaign} from '../src/bounty-campaign.mjs';
import {BountyStore} from '../src/bounty-store.mjs';
import {shipClass} from '../src/ship-classes.mjs';
import {sailAppearance,setSailDeployment} from '../src/sail-rigging.mjs';
import {MarineRenderer} from '../src/marine-renderer.mjs';
import {MythicMarineRenderer} from '../src/mythic-renderer.mjs';

test('the pixel map clears detailed marine rasters and skips creature rendering',()=>{
  for(const Renderer of [MarineRenderer,MythicMarineRenderer]){
    let prepared=false,markers=0;
    const view=Object.assign(Object.create(Renderer.prototype),{
      overview:true,waterInstances:new Map([['old',{}]]),
      viewCreatures:[{speciesId:'shark'}],viewArms:[],creatureExtents:new Map([['shark',1]]),collectWaterTerrain(){},
      waterBody(){assert.fail('navigation chart must not request detailed creature water rasters');},
      creatureWaterBody(){assert.fail('navigation chart must not request articulated creature water rasters');},
      waterBodies:{prepare(bodies,reflection,time,active){assert.deepEqual(bodies,[]);assert.equal(active.size,0);prepared=true;}},
      drawOverviewCreatures(){markers++;}
    });
    view.drawWaterEntities({state:{time:10},u:1});
    view.drawWorldEntities({state:{time:10},items:[],u:1});
    assert.equal(view.waterInstances.size,0);assert.equal(prepared,true);assert.equal(markers,0);
  }
});

test('the last sea begins truly calm and grows continuously to storm waves',()=>{
  assert.equal(arcadeWeather(0,5).waves.length,0);
  let amplitude=0,darkness=0;
  for(let i=0;i<=100;i++){
    const sea=arcadeWeather(i/100,5),energy=sea.waves.reduce((n,w)=>n+w.amplitude,0);
    assert.ok(energy>=amplitude-1e-8);assert.ok(sea.weather.darkness>=darkness-1e-8);
    amplitude=energy;darkness=sea.weather.darkness;
  }
  assert.equal(arcadeWeather(1,5).weatherLabel,'Storm');assert.ok(amplitude>2);
  assert.throws(()=>arcadeWeather(NaN));
});
test('all six ships have original hull outlines, distinct fittings and a larger flagship',()=>{
  const signatures=new Set();
  for(let i=0;i<6;i++){
    const hull=bountyHull(i);assert.equal(hull.classId,'custom');
    signatures.add(JSON.stringify(hull.structures));
    assert.ok(hull.fittings.some(f=>f.id==='helm'));assert.ok(hull.fittings.some(f=>f.id==='port-0'));
    assert.ok(SHIP_DESIGNS[i].description.length>20);
  }
  assert.equal(signatures.size,6);assert.equal(shipClass({classId:'custom',layout:bountyHull(5)}).length,15);
  const store=new BountyStore();try{assert.equal(new Set(Array.from({length:6},(_,index)=>new BountyCampaign({store,index}).ships[1].equipmentRevision)).size,6,'renderer assembly revisions must change between boss designs');}finally{store.close();}
});
test('route progress requires sequential checkpoints and covers the workshop sea',()=>{
  const route=voyageRoute(0);assert.ok(route.length>=4);assert.ok(route.at(-1).x-route[0].x>450);
  assert.equal(routeProgress(route,0,route[0]),0);
  assert.equal(routeProgress(route,route.length-1,route.at(-1)),1);
  assert.ok(actGrade({seconds:100,integrity:1})>actGrade({seconds:700,integrity:.2}));
});
test('server owns the whole voyage, boss cutscene, skip and weather reset',()=>{
  const store=new BountyStore(),w=new BountyCampaign({store});
  try{
    w.join('p',{profileId:'p'});assert.ok(w.campaignCommand('p',{action:'create',slot:1}).ok);assert.ok(w.campaignCommand('p',{action:'sail',seed:42,campaignId:w.profile.id,revision:w.profile.revision}).ok);
    assert.deepEqual(w.crew.filter(a=>a.team==='azure'&&a.bot),[],'new campaigns sail only with paid hires');
    assert.equal(w.map.seed,42);assert.equal(w.snapshot().campaign.weather.progress,0);
    assert.ok(w.campaignCommand('p',{action:'pause'}).ok);const time=w.time;w.step(.1);assert.equal(w.time,time);assert.ok(w.campaignCommand('p',{action:'resume'}).ok);
    assert.equal(w.campaignCommand('p',{action:'engage'}).ok,false);
    while(w.campaignPhase==='approach'){Object.assign(w.ships[0],w.waypoint);w.step(1/30);}
    assert.equal(w.campaignPhase,'cinematic');assert.equal(w.campaignCommand('p',{action:'engage'}).ok,false);
    assert.equal(store.load('p').gold,0);
    assert.ok(w.campaignCommand('p',{action:'skip-intro'}).ok);assert.equal(w.campaignPhase,'bounty');assert.equal(w.weather.weatherLabel,'Rippled');
    assert.ok(w.campaignCommand('p',{action:'engage'}).ok);
    for(const a of w.crew.filter(a=>a.team==='coral'))w.killActor(a,'test','azure');w.step(1/30);
    finishBossDefeat(w,'p');
    assert.equal(w.campaignPhase,'reward');assert.ok(w.receipt.grade>0);
    assert.ok(w.campaignCommand('p',{action:'sail',act:1,campaignId:w.profile.id,revision:w.profile.revision}).ok);assert.equal(w.snapshot().campaign.weather.progress,0);
    w.sinkShip(w.ships[0]);w.step(1/30);finishSinkingAftermath(w);assert.equal(w.campaignPhase,'defeat');
  }finally{store.close();}
});

test('boss hull and crew cannot be pre-damaged before the encounter',()=>{
  const store=new BountyStore(),w=new BountyCampaign({store});
  try{
    const boss=w.ships[1],actor=w.crew.find(a=>a.team==='coral'),hp=boss.hp,crewHp=actor.hp;
    w.campaignPhase='approach';w.damage(boss,9999,'azure');w.damageActor(actor,9999,'azure');
    assert.equal(boss.hp,hp);assert.equal(actor.hp,crewHp);
    w.campaignPhase='combat';w.damage(boss,10,'azure');assert.equal(boss.hp,hp-10);
    const final=new BountyCampaign({store,index:5}),third=final.ships[1].sails.find(s=>s.id==='rigging-c');
    assert.ok(third);setSailDeployment(third,0);assert.equal(typeof sailAppearance(final.ships[1],third.id).kind,'string');
  }finally{store.close();}
});

test('supporting crew cannot auto-win with summons, but the player and villains retain Nature Call',()=>{
  const store=new BountyStore(),w=new BountyCampaign({store});
  try{
    w.join('p',{profileId:'p'});w.campaignPhase='combat';w.time=60;
    Object.assign(w.ships[0],{x:610,y:96});Object.assign(w.ships[1],{x:650,y:108});w.natureCall.random=()=>0;for(const a of w.crew)a.heroLoadout={cardId:'sea-kraken',itemId:'hammer'};
    w.combatStarted=w.time;w.natureCall.step(1/30);assert.equal(w.creatures.filter(c=>c.summon).length,0,'an encounter begins with a readable opening before boss summons');w.time+=4;
    w.natureCall.step(1/30);
    assert.equal(w.creatures.filter(c=>c.summon?.team==='azure').length,0);
    assert.ok(w.creatures.some(c=>c.summon?.team==='coral'));
    w.input('p',{natureCall:true});w.natureCall.step(1/30);
    assert.ok(w.creatures.some(c=>c.summon?.team==='azure'&&c.summon.ownerId===w.crew.find(a=>!a.bot).id));
  }finally{store.close();}
});

test('the supporting helmsman closes range and presents the player cannon broadside',()=>{
  const store=new BountyStore(),w=new BountyCampaign({store});
  try{
    w.join('p',{profileId:'p'});w.campaignPhase='combat';
    const ship=w.ships[0],boss=w.ships[1],helm=w.crew.find(a=>a.team==='azure'&&a.role==='helm'),player=w.crew.find(a=>!a.bot);
    helm.stationId='helm';player.stationId='port-0';
    Object.assign(ship,{x:100,y:96,heading:0});Object.assign(boss,{x:160,y:96});
    let controls=new Map();w.integrateFleet(1/30,controls);assert.equal(ship.throttle,.9,'close promptly from beyond cannon range');
    Object.assign(ship,{x:100,y:96,heading:0});Object.assign(boss,{x:140,y:96});
    controls=new Map();w.integrateFleet(1/30,controls);assert.ok(controls.get(ship.id).turn>.9,'show the port broadside before the standard AI would stall at pursuit range');
    player.stationId='starboard-0';controls=new Map();w.integrateFleet(1/30,controls);assert.ok(controls.get(ship.id).turn<-.9,'the pilot follows the player gun side');
    helm.bot=false;controls=new Map([[ship.id,{turn:.123,brake:false}]]);w.integrateFleet(1/30,controls);assert.equal(controls.get(ship.id).turn,.123,'a human helm keeps control');
  }finally{store.close();}
});
