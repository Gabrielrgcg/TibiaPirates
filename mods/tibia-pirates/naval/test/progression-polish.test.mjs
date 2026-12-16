import {test} from 'node:test';
import assert from 'node:assert/strict';
import {BountyStore} from '../src/bounty-store.mjs';

test('boss entitlements survive replay, replacement and cross-save access with a durable outbox',async()=>{
 const s=new BountyStore();try{
  const a=s.createCampaign('captain',1);assert.equal(a.gold,1500);assert.deepEqual(a.crew,[]);
  assert.deepEqual(s.heroUnlocks('captain'),[]);
  const r=s.clearCampaign('captain',a.id,0,'standard','first');
  assert.equal(r.unlockedHero,'nix');assert.deepEqual(s.heroUnlocks('captain'),['nix']);
  assert.equal(s.clearCampaign('captain',a.id,0,'standard','replay').unlockedHero,null);
  s.createCampaign('captain',1,{replaceId:a.id});assert.deepEqual(s.heroUnlocks('captain'),['nix']);
  assert.deepEqual(s.heroUnlocks('other'),[]);
  let attempts=0;await s.publishUnlocks(async()=>{attempts++;throw Error('offline');});
  assert.equal(s.pendingUnlocks().length,1);
  await s.publishUnlocks(async row=>{attempts++;assert.equal(row.heroId,'nix');});
  assert.equal(s.pendingUnlocks().length,0);assert.equal(attempts,2);
 }finally{s.close();}
});
test('permanent crew purchases are atomic, bounded and revision checked',()=>{
 const s=new BountyStore();try{
  let p=s.createCampaign('p',1);
  const edit=cmd=>p=s.editCrew('p',{campaignId:p.id,revision:p.revision,...cmd});
  edit({action:'hire',heroId:'corsair'});assert.equal(p.gold,1000);
  assert.throws(()=>edit({action:'hire',heroId:'corsair'}),/already/i);
  edit({action:'assign',heroId:'corsair',job:'helm'});
  edit({action:'hire',heroId:'marauder'});
  assert.throws(()=>edit({action:'assign',heroId:'marauder',job:'helm'}),/assigned/i);
  edit({action:'assign',heroId:'marauder',job:'sails'});
  edit({action:'hire',heroId:'quartermaster'});assert.equal(p.gold,0);
  assert.throws(()=>edit({action:'hire',heroId:'buccaneer'}),/gold/i);
  assert.throws(()=>s.editCrew('p',{campaignId:p.id,revision:0,action:'assign',heroId:'corsair',job:'repair'}),/changed/i);
  assert.equal(s.loadCampaign('p',p.id).crew.length,3);
 }finally{s.close();}
});
test('legacy achievements backfill unlocks and legacy bots without granting starting gold',()=>{
 const s=new BountyStore();try{
  s.clear('old',0,'standard');const gold=s.load('old').gold;
  const p=s.listCampaigns('old')[0];assert.equal(p.gold,gold);assert.equal(p.crew.length,3);
  assert.deepEqual(s.heroUnlocks('old'),['nix']);
 }finally{s.close();}
});
