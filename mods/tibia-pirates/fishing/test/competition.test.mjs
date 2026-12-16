import {finishSinkingAftermath} from '../../naval/test/helpers/sinking-aftermath.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { FishingCompetition } from '../src/competition.mjs';
import { localToWorld,shipObjects } from '../../naval/src/naval-core.mjs';

test('five teams of five share a sea and have no AI replacements', () => {
  const game = new FishingCompetition({ crewSize:5, teams:['azure','coral','fleet-3','fleet-4','fleet-5'] });
  assert.equal(game.ships.length,5); assert.equal(game.crew.length,25); assert.equal(game.bots,false);
  for (const [index,team] of game.teams.entries()) for(let i=0;i<5;i++) assert.ok(game.join(`${index}-${i}`,{team}));
  game.start();game.step(1/30);assert.equal(game.snapshot().standings.length,5);
});
test('first hook reserves a creature and a released line removes its reservation', () => {
  const game=new FishingCompetition({crewSize:1});game.join('a',{team:'azure'});game.join('b',{team:'coral'});game.start();
  const c=game.creatures[0],ship=game.ships[0];c.x=ship.x+5;c.y=ship.y;
  assert.ok(game.hookCreature(c,'harpoon-bow',{x:c.x,y:c.y},'azure'));
  assert.equal(game.hookCreature(c,'harpoon-bow',{x:c.x,y:c.y},'coral'),false);
  game.cables=[];game.releaseReservations();assert.equal(c.claimedBy,null);
});
test('sinking loses only that team’s catch; exact ties share placement', () => {
  const game=new FishingCompetition({crewSize:1});game.start();
  game.cargoByTeam.azure=[{value:900}];game.damageShip(99999,game.ships[0]);
  assert.equal(game.phase,'live');assert.equal(game.cargoByTeam.azure.length,0);
  game.damageShip(99999,game.ships[1]);finishSinkingAftermath(game);assert.equal(game.phase,'finished');
  assert.deepEqual(game.result.standings.map(s=>s.placement),[1,1]);
});
test('different crews can secure catches through identically named launchers without sharing cargo',()=>{
  const game=new FishingCompetition({crewSize:1});game.join('a',{team:'azure'});game.join('b',{team:'coral'});game.start();
  for(const [n,id] of ['a','b'].entries()){
    const ship=game.ships[n],actor=game.crew.find(a=>a.playerId===id),object=shipObjects(ship).find(o=>o.id==='harpoon-bow'),c=game.creatures[n];
    actor.local={...object.stand};game.interact(id,object.id);assert.equal(actor.stationId,object.id);
    const point=localToWorld(ship,{x:object.x,y:object.y-1});c.x=point.x;c.y=point.y;c.vx=c.vy=0;c.stamina=0;
    assert.ok(game.hookCreature(c,object.id,point,ship.team));game.random=()=>0;assert.ok(game.captureWithNet(actor,c));
  }
  game.secureStep(2);assert.equal(game.cargoByTeam.azure.length,1);assert.equal(game.cargoByTeam.coral.length,1);
  assert.ok(game.standings().every(row=>row.value>0));
  game.damageShip(99999,game.ships[0]);assert.equal(game.catches('azure').length,0);assert.equal(game.catches('coral').length,1);
});
