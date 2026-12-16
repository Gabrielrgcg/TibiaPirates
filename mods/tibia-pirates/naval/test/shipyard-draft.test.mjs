import {test} from 'node:test';
import assert from 'node:assert/strict';
import {starterBoat,expandBoat,editBoat,checkBoat} from '../src/campaign-shipyard.mjs';
import {BountyStore} from '../src/bounty-store.mjs';
import {BountyCampaign} from '../src/bounty-campaign.mjs';
import {constructionHull} from '../src/ship-construction.mjs';
import {constructionPieceVisible} from '../src/construction-view.mjs';

function vessel(){let b=starterBoat();while(b.length<14)b=expandBoat(b,'length').boat;while(b.width<7)b=expandBoat(b,'width').boat;return editBoat(b,{action:'deck',mode:'raised'}).boat;}
test('an even-length raised deck hides lower fittings beneath its actual upper cells',()=>{
 const {structures,construction}=constructionHull(14,7,'raised'),ship={id:'azure',team:'azure',layout:{version:2,structures,construction}};
 const upper={team:'azure',local:{x:-5.5,y:0,z:4}},lower={kind:'boat-steering-wheel',x:-5.5,y:0,z:.85};
 assert.equal(constructionPieceVisible(lower,ship,upper),false);
 for(const p of structures.filter(p=>p.kind==='deck'&&p.deck===1))assert.equal(constructionPieceVisible(p,ship,upper),true);
 assert.equal(constructionPieceVisible({...lower,x:0},ship,upper),true,'the open central deck stays visible');
});
test('batch purchases use server prices and canonical owned ids, and failed saves roll back every edit',()=>{
 const store=new BountyStore();try{
  let save=store.createCampaign('draft',1);save=store.saveCampaign('draft',{...save,gold:10000});
  const command={action:'shipyard-save',campaignId:save.id,revision:save.revision};
  const buy={action:'buy',kind:'harpoon',draftId:'draft-1'};
  assert.throws(()=>store.editCampaign('draft',{...command,operations:[buy,{action:'store',itemId:'helm'}]}),/steering wheel/);
  assert.deepEqual(store.loadCampaign('draft',save.id),save);
  for(const operations of [[{...buy,price:0}],[buy,buy],Array(41).fill({action:'store',itemId:'port-0'}),[{action:'shipyard-save',operations:[]}],[{action:'place',itemId:'forged',placement:{x:0,y:0,rotation:0}}]]){
   assert.throws(()=>store.editCampaign('draft',{...command,operations}));assert.deepEqual(store.loadCampaign('draft',save.id),save);
  }
  const saved=store.editCampaign('draft',{...command,operations:[buy,{action:'chain',itemId:'draft-1'}]});
  const item=saved.boat.items.find(i=>i.kind==='harpoon');assert.match(item.id,/^eq-/);assert.equal(item.chain,true);assert.equal(saved.gold,6500);assert.equal(saved.revision,save.revision+1);
 }finally{store.close();}
});
test('campaign commands enforce the saved-wheel rule at the authenticated boundary',()=>{
 const store=new BountyStore(),w=new BountyCampaign({store});try{
  w.join('player',{profileId:'player'});assert.equal(w.campaignCommand('player',{action:'create',slot:1}).ok,true);
  const command={action:'shipyard-save',campaignId:w.profile.id,revision:w.profile.revision,operations:[{action:'store',itemId:'helm'}]};
  assert.equal(w.campaignCommand('stranger',command).ok,false);
  assert.match(w.campaignCommand('player',command).error,/steering wheel/i);
  assert.equal(w.campaignCommand('player',{...command,operations:[]}).ok,true);
  assert.equal(w.campaignCommand('player',{...command,operations:[],gold:1e9}).ok,false);
 }finally{store.close();}
});
test('starter steering and sail can be stored and placed on either deck in an editing draft',()=>{
 let b=vessel();const helm={...b.items.find(i=>i.id==='helm').placement},sail={...b.items.find(i=>i.id==='rigging').placement};
 b=editBoat(b,{action:'store',itemId:'helm'}).boat;b=editBoat(b,{action:'store',itemId:'rigging'}).boat;
 assert.equal(b.items.find(i=>i.id==='helm').placement,null);assert.equal(b.items.find(i=>i.id==='rigging').placement,null);
 b=editBoat(b,{action:'place',itemId:'rigging',placement:{...sail,deck:0}}).boat;
 b=editBoat(b,{action:'place',itemId:'helm',placement:{...helm,deck:1}}).boat;
 assert.equal(checkBoat(b).ready,true);assert.equal(b.items.find(i=>i.id==='helm').placement.deck,1);
 b=editBoat(b,{action:'place',itemId:'helm',placement:{...helm,deck:0}}).boat;assert.equal(checkBoat(b).ready,true);
});
test('shipyard save is atomic, rejects a missing wheel and commits valid relocation without charging twice',()=>{
 const store=new BountyStore();try{
  let save=store.createCampaign('draft',1);save=store.saveCampaign('draft',{...save,gold:10000000,boat:vessel()});
  const command={action:'shipyard-save',campaignId:save.id,revision:save.revision};
  assert.throws(()=>store.editCampaign('draft',{...command,operations:[{action:'store',itemId:'helm'}]}),/steering wheel/i);
  assert.deepEqual(store.loadCampaign('draft',save.id),save);
  const helm={...save.boat.items.find(i=>i.id==='helm').placement};
  const moved=store.editCampaign('draft',{...command,operations:[{action:'store',itemId:'helm'},{action:'place',itemId:'helm',placement:{...helm,deck:1}}]});
  assert.equal(moved.boat.items.find(i=>i.id==='helm').placement.deck,1);assert.equal(moved.gold,save.gold);assert.equal(moved.revision,save.revision+1);
  assert.throws(()=>store.editCampaign('draft',{...command,operations:[]}),/changed/i);
  assert.throws(()=>store.editCampaign('intruder',{...command,operations:[]}),/not found/i);
 }finally{store.close();}
});
