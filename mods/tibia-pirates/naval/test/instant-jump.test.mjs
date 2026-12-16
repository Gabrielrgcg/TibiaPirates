import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ShipWarsMatch} from '../src/simulation.mjs';
import {FishingExpedition} from '../../fishing/src/simulation.mjs';

for(const Match of [ShipWarsMatch,FishingExpedition]){
 test(`${Match.name}: jump launches on press, holds at 1.2m, and requires a new press after landing`,()=>{
  const w=new Match({bots:false,oceanEffects:{waves:[],vortex:null}}),a=w.join('jumper',{team:'azure'});
  if(w.phase!=='live')w.start();
  a.local={x:0,y:1};
  const tick=input=>{w.input('jumper',input);w.time+=1/30;w.crewStep(a,w.ships[0],1/30);};
  const before=w.heroRuntime.point(a);
  tick({jump:true});
  assert.ok(a.flight,'press must launch before release');
  assert.equal(a.jump.height,1.2);assert.ok(a.flight.z>before.z);
  const id=a.jump.id;
  for(let i=0;i<90;i++)tick({jump:true});
  assert.equal(a.flight,null);assert.equal(a.jump.id,id,'held Space must not repeat after landing');
  assert.equal(a.jump.height,1.2);assert.ok(!a.dead&&!a.water);
  tick({jump:false});assert.equal(a.flight,null,'release must not launch');
  tick({jump:true});assert.ok(a.flight);assert.notEqual(a.jump.id,id);assert.equal(a.jump.height,1.2);
 });
}

test('collapsed tap input is edge-triggered and cannot consume Second Wind twice',()=>{
 const w=new ShipWarsMatch({bots:false}),a=w.join('jumper',{team:'azure'});
 a.local={x:0,y:1};a.abilities.extraJump=true;a.abilities.buffs.push({type:'second-wind',until:10});
 const tick=input=>{w.input('jumper',input);w.time+=1/30;w.crewStep(a,w.ships[0],1/30);};
 tick({jump:true,jumpTap:true});assert.ok(a.flight);assert.equal(a.abilities.extraJump,true);
 tick({jump:false});tick({jumpTap:true});assert.equal(a.abilities.extraJump,false);
 const id=a.jump.id;
 for(let i=0;i<90;i++)tick({jumpTap:true});
 assert.equal(a.flight,null);assert.equal(a.jump.id,id,'a held tap flag is not a new press');
});
