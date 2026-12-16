import test from 'node:test';
import assert from 'node:assert/strict';
import {ShipWarsMatch} from '../src/simulation.mjs';
import {BountyCampaign} from '../src/bounty-campaign.mjs';
import {BountyStore} from '../src/bounty-store.mjs';
import {FishingExpedition} from '../../fishing/src/simulation.mjs';
const advance=(world,seconds)=>{for(let i=0;i<Math.round(seconds*100);i++)world.step(.01);};
test('Arcade loss stays on the sea for ten seconds, advances sinking and feeding, and never pays',t=>{
 const store=new BountyStore();t.after(()=>store.close());const w=new BountyCampaign({store});w.join('p',{profileId:'p'});w.campaignPhase='combat';
 w.sinkShip(w.ships[0]);w.settle();assert.equal(w.campaignPhase,'ship-defeat');
 const body=w.crew.find(a=>a.team==='azure'),shark=w.creatures.find(c=>c.predator);
 Object.assign(shark,{x:body.water.x,y:body.water.y,z:0});const time=w.time;
 advance(w,9.9);assert.equal(w.campaignPhase,'ship-defeat');assert.ok(w.time>time);assert.equal(w.ships[0].sinking,9);assert.ok(w.events.some(e=>e.type==='predator-body-bite')||w.bloodClouds.length>0);
 assert.equal(w.campaignCommand('p',{action:'sail'}).ok,false);advance(w,.1);assert.equal(w.campaignPhase,'defeat');assert.equal(store.load('p').gold,0);
});
test('final naval sinking delays match completion and blocks input until all ten seconds pass',()=>{
 const w=new ShipWarsMatch({bots:false});const a=w.join('p');w.score.azure=2;w.damage(w.ships[1],99999,'azure');
 assert.equal(w.phase,'aftermath');assert.equal(w.events.some(e=>e.type==='victory'),false);advance(w,9.9);assert.equal(w.phase,'aftermath');advance(w,.1);assert.equal(w.phase,'finished');assert.equal(w.winner,'azure');
 const count=w.events.filter(e=>e.type==='victory').length;advance(w,1);assert.equal(w.events.filter(e=>e.type==='victory').length,count);assert.ok(a);
});
test('Deepwater sinking leaves results and catch payout pending until ten seconds have elapsed',()=>{
 const w=new FishingExpedition({bots:false});w.join('p');w.start();w.cargo.push({value:100});w.damageShip(99999);
 assert.equal(w.phase,'aftermath');assert.equal(w.result,null);advance(w,9.9);assert.equal(w.phase,'aftermath');advance(w,.1);assert.equal(w.phase,'finished');assert.equal(w.result.reason,'sunk');assert.equal(w.result.value,0);
});
