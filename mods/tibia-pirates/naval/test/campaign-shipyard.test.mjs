import {test} from 'node:test';
import assert from 'node:assert/strict';
import {BountyStore} from '../src/bounty-store.mjs';
import {starterBoat,boatLayout,checkBoat,expandBoat,boatStats,editBoat} from '../src/campaign-shipyard.mjs';
import {encounterQuote} from '../src/bounty-rules.mjs';
import {BountyCampaign} from '../src/bounty-campaign.mjs';
import {harpoonMount} from '../src/harpoon-tether.mjs';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

test('starter is a ready 7x5 boat with two guns, one sail and no harpoons',()=>{
 const boat=starterBoat();assert.equal(checkBoat(boat).ready,true);
 assert.equal(boatLayout(boat).structures.filter(p=>p.kind==='deck').length,29);
 assert.equal(boat.items.filter(i=>i.kind==='cannon').length,2);
 assert.equal(boat.items.filter(i=>i.kind==='sail').length,1);
 assert.equal(boat.items.filter(i=>i.kind==='harpoon').length,0);
 assert.deepEqual(boatStats(boat),{maxHp:Math.round(1200*29/35),mass:110*(29/35),sailArea:4});
});
test('whole rows preserve fitting spacing, width grows symmetrically and stops at 29x11',()=>{
 let boat=starterBoat();const relative=boat.items[1].placement.x-boat.items[0].placement.x;
 let previous=0;
 for(let n=0;n<22;n++){const result=expandBoat(boat,'length');if(n===0)assert.equal(result.cost,529);assert.ok(result.cost>previous);previous=result.cost;boat=result.boat;assert.equal(checkBoat(boat).ready,true);}
 for(let n=0;n<3;n++){const result=expandBoat(boat,'width');assert.ok(result.cost>previous);previous=result.cost;boat=result.boat;assert.equal(checkBoat(boat).ready,true);}
 assert.equal(boat.items[1].placement.x-boat.items[0].placement.x,relative);
 assert.deepEqual(boatStats(boat),{maxHp:Math.round(1200*(289/35)),mass:110*(289/35),sailArea:4});
 assert.throws(()=>expandBoat(boat,'length'),/limit/i);assert.throws(()=>expandBoat(boat,'width'),/limit/i);
});
test('slots, atomic wallet edits, stale tabs, owned instances and repeat receipts',()=>{
 const store=new BountyStore();try{
  assert.deepEqual(store.listCampaigns('p'),[]);
  let save=store.createCampaign('p',1);const id=save.id;
  const edit=body=>{save=store.editCampaign('p',{campaignId:save.id,revision:save.revision,...body});return save;};
  assert.throws(()=>edit({action:'buy',kind:'cannon'}),/gold/i);
  assert.equal(store.loadCampaign('p',id).revision,save.revision);
  const receipt=store.clearCampaign('p',id,0,'standard','voyage-1');save=receipt.profile;
  assert.equal(receipt.paid,encounterQuote(0).gold);
  assert.equal(store.clearCampaign('p',id,0,'standard','voyage-1').paid,receipt.paid);
  assert.equal(store.loadCampaign('p',id).gold,1500+receipt.paid);
  assert.equal(store.clearCampaign('p',id,0,'standard','voyage-2').paid,Math.floor(receipt.paid*.25));
  save=store.loadCampaign('p',id);const stale=save.revision;
  edit({action:'buy',kind:'harpoon'});const item=save.boat.items.find(i=>i.kind==='harpoon');
  assert.throws(()=>store.editCampaign('p',{campaignId:id,revision:stale,action:'expand',axis:'length'}),/changed/i);
  assert.throws(()=>edit({action:'place',itemId:'forged',placement:{x:0,y:0,rotation:0}}),/owned/i);
  edit({action:'chain',itemId:item.id});assert.equal(save.boat.items.find(i=>i.id===item.id).chain,true);
  assert.throws(()=>edit({action:'chain',itemId:item.id}),/already/i);
  const other=store.createCampaign('p',2);assert.equal(other.gold,1500);
  assert.throws(()=>store.loadCampaign('intruder',id),/campaign/i);
  assert.throws(()=>store.createCampaign('p',1),/replace/i);
  const replaced=store.createCampaign('p',1,{replaceId:id});assert.notEqual(replaced.id,id);
  assert.throws(()=>store.loadCampaign('p',id),/campaign/i);
  assert.equal(store.listCampaigns('p').length,2);
 }finally{store.close();}
});
test('legacy migration keeps gold and medals but resets the boat, once',()=>{
 const store=new BountyStore();try{
  store.clear('old',0,'standard');const gold=store.load('old').gold;
  const [slot]=store.listCampaigns('old');const save=store.loadCampaign('old',slot.id);
  assert.equal(save.gold,gold);assert.equal(save.achievements.length,1);assert.equal(save.boat.length,7);
  assert.equal(store.listCampaigns('old')[0].id,slot.id);assert.equal(store.load('old').gold,gold);
 }finally{store.close();}
});
test('placement rejects overlap, unsupported footprints, forged products and precision',()=>{
 const boat=starterBoat();
 const move=placement=>editBoat(boat,{action:'place',itemId:'port-0',placement});
 assert.throws(()=>move({x:.5,y:0,rotation:90}),/overlap/i);
 assert.throws(()=>move({x:3.5,y:2.5,rotation:45}),/support/i);
 assert.throws(()=>move({x:1.2,y:0,rotation:0}),/quarter/i);
 assert.throws(()=>editBoat(boat,{action:'buy',kind:'__proto__'},'invalid'),/unknown/i);
 assert.equal(editBoat(boat,{action:'store',itemId:'rigging'}).boat.items.find(i=>i.id==='rigging').placement,null);
 const moved=move({x:0,y:-1.5,rotation:15});assert.equal(checkBoat(moved.boat).ready,true);
});
test('a disk reopen retains purchases, layouts and all three slots',()=>{
 const dir=mkdtempSync(join(tmpdir(),'pirates-campaign-'));let store;
 try{
  const path=join(dir,'campaign.sqlite');store=new BountyStore(path);let save=store.createCampaign('p',1);
  save=store.clearCampaign('p',save.id,0,'standard','persist').profile;
  save=store.editCampaign('p',{campaignId:save.id,revision:save.revision,action:'expand',axis:'width'});
  store.createCampaign('p',2);store.createCampaign('p',3);store.close();store=new BountyStore(path);
  assert.deepEqual(store.loadCampaign('p',save.id),save);assert.equal(store.listCampaigns('p').length,3);
 }finally{store?.close();rmSync(dir,{recursive:true,force:true});}
});
test('saved boat loads for sailing and free repair, with authority and revision gates',()=>{
 const store=new BountyStore(),w=new BountyCampaign({store});try{
  w.join('p',{profileId:'p'});assert.equal(w.campaignCommand('p',{action:'create',slot:1}).ok,true);
  const id=w.profile.id;let profile=store.clearCampaign('p',id,0,'standard','upgrade').profile;
  profile=store.editCampaign('p',{campaignId:id,revision:profile.revision,action:'expand',axis:'length'});
  profile=store.editCampaign('p',{campaignId:id,revision:profile.revision,action:'buy',kind:'sail'});
  profile=store.editCampaign('p',{campaignId:id,revision:profile.revision,action:'place',itemId:profile.boat.items.at(-1).id,placement:{x:1.5,y:0,rotation:0}});
  assert.equal(w.campaignCommand('p',{action:'sail',campaignId:id,revision:0}).ok,false);
  assert.equal(w.campaignCommand('p',{action:'load',campaignId:id}).ok,true);
  assert.equal(w.ships[0].maxHp,Math.round(1200*34/35));assert.equal(w.ships[0].sails.length,2);assert.equal(w.ships[0].sails.reduce((n,s)=>n+s.maxArea,0),8);
  const command={action:'sail',campaignId:id,revision:w.profile.revision};assert.equal(w.campaignCommand('p',command).ok,true);
  assert.equal(w.campaignCommand('p',{action:'buy',kind:'cannon',campaignId:id,revision:w.profile.revision}).ok,false);
  w.sinkShip(w.ships[0]);w.settle();for(let n=0;n<100;n++)w.step(.1);
  const gold=w.profile.gold;assert.equal(w.campaignPhase,'defeat');assert.equal(w.campaignCommand('p',{action:'harbor'}).ok,true);
  assert.equal(w.profile.gold,gold);assert.equal(w.ships[0].hp,w.ships[0].maxHp);assert.equal(w.profile.boat.length,8);
 }finally{store.close();}
});
test('campaign rope breaks from uncapped tension while chain holds and uses the same pull cap',()=>{
 const store=new BountyStore();try{
  for(const material of ['rope','chain']){
   const boat=starterBoat();boat.items.push({id:'test-harpoon',kind:'harpoon',model:'harpoon-small',chain:material==='chain',placement:{x:2.5,y:0,rotation:0}});
   assert.equal(checkBoat(boat).ready,true);const w=new BountyCampaign({store,profile:{boat,revision:0,unlocked:0}}),ship=w.ships[0],mount=harpoonMount(ship,'test-harpoon');
   const rock={id:'tension-rock',x:mount.x+20,y:mount.y,z:0,heading:0};w.map.islands=[rock];
   assert.equal(w.attachHarpoon({team:'azure',weaponId:'test-harpoon'},rock,{x:rock.x,y:rock.y,z:0},'terrain'),true);
   assert.equal(w.tethers[0].material,material);w.tethers[0].length=15;
   const load={x:0,y:0,torque:0};w.stepTethers(.1,new Map([[ship.id,load]]));
   assert.equal(w.tethers.length,material==='rope'?0:1);assert.equal(load.x,material==='rope'?0:90);
  }
 }finally{store.close();}
});
test('stored equipment still counts towards purchase limits and harder replays retain the best medal',()=>{
 const store=new BountyStore();try{
  let save=store.createCampaign('p',1);
  save=store.clearCampaign('p',save.id,0,'story','story-first').profile;
  const harder=store.clearCampaign('p',save.id,0,'nightmare','harder-replay');
  assert.equal(harder.paid,Math.max(Math.floor(encounterQuote(0,'nightmare').gold/4),encounterQuote(0,'nightmare').gold-encounterQuote(0,'story').gold));
  save=store.clearCampaign('p',save.id,0,'story','easier-replay').profile;
  assert.equal(save.achievements[0].difficulty,'nightmare');assert.equal(save.achievements.length,1);
  for(let i=1;i<6;i++)save=store.clearCampaign('p',save.id,i,'standard','funds-'+i).profile;
  for(const [kind,limit]of [['cannon',6],['harpoon',2],['sail',2]]){
   while(save.boat.items.filter(i=>i.kind===kind).length<limit)save=store.editCampaign('p',{campaignId:save.id,revision:save.revision,action:'buy',kind});
   const previous=structuredClone(save);
   assert.throws(()=>store.editCampaign('p',{campaignId:save.id,revision:save.revision,action:'buy',kind}),/limit/i);
   assert.deepEqual(store.loadCampaign('p',save.id),previous,'failed purchases cannot charge or mutate the save');
  }
 }finally{store.close();}
});
