import test from 'node:test';
import assert from 'node:assert/strict';
import {WorldStore} from '../store.mjs';
import {ItemCatalogue} from '../items.mjs';
import {RpgRules,RECIPE,canHarm} from '../rpg.mjs';
import {createClassicRules} from '../classic.mjs';

const fresh=(s,account='owner',name='Test Mariner')=>s.createCharacter(account,{name,sex:'male'});
test('items carried on the back supply combat bonuses only when they are ammunition',()=>{
 const store=new WorldStore(),rules=new RpgRules(store,{spells:[]}),c=fresh(store);
 try{
  const [shield]=store.addItem(c,2512);
  store.moveItem(c,shield.uid,'inventory','ammo');
  assert(!rules.equipped(c).some(d=>d.id===2512));
  const [arrow]=store.addItem(c,2544);
  store.moveItem(c,arrow.uid,'inventory','ammo');
  assert(rules.equipped(c).some(d=>d.id===2544));
 }finally{store.close();}
});
test('native item metadata preserves consumable actions; equipment rejects forged slots and cycles',()=>{
 const s=new WorldStore(':memory:',{catalogue:new ItemCatalogue([{id:2666,name:'meat',weight:1300,stack:100}])}),c=fresh(s);
 assert.equal(s.catalogue.get(2666).food,180);
 assert.throws(()=>s.moveItem(c,c.items.find(i=>i.type===2666).uid,'inventory','head'),/equip/i);
 const bag=c.items.find(i=>i.type===1988);assert.throws(()=>s.moveItem(c,bag.uid,bag.uid),/itself/);
 s.close();
});
test('Rook departure consumes real recipe once, requires personal quests and never requires a level',()=>{
 const s=new WorldStore(),r=new RpgRules(s,{spells:[],shop:{buy:{},sell:{}}}),c=fresh(s);
 for(const [type,count]of Object.entries(RECIPE))s.addItem(c,type,count);
 assert.throws(()=>r.buildBoat(c),/quest/i);
 c.quests.rapier={complete:true};c.quests.honey={complete:true};c.quests.chart={complete:true};
 const boat=r.buildBoat(c);assert.equal(c.level,1);assert.equal(boat.owner,c.id);assert.equal(boat.armed,false);
 assert.equal(s.amount(c,'world:timber'),0);assert.throws(()=>r.buildBoat(c),/already/);s.close();
});
test('trade transfers nested containers atomically and invalidates changed inventory or cancellation',()=>{
 const s=new WorldStore(),r=new RpgRules(s,{spells:[]}),a=fresh(s),b=fresh(s,'other','Other Mariner');
 const bag=a.items.find(i=>i.type===1988),trade=r.offerTrade('owner',a.id,'other',b.id,[bag.uid],[]);
 r.confirmTrade(trade.id,'owner',a.id);r.confirmTrade(trade.id,'other',b.id);
 const after=s.character('other',b.id);assert(after.items.some(i=>i.uid===bag.uid));assert(after.items.some(i=>i.parent===bag.uid));
 assert.equal(s.character('owner',a.id).items.some(i=>i.uid===bag.uid),false);
 assert.throws(()=>r.confirmTrade(trade.id,'owner',a.id),/closed/);
 const second=r.offerTrade('owner',a.id,'other',b.id,[],[]);r.cancelTrade(second.id,'owner',a.id);assert.throws(()=>r.confirmTrade(second.id,'other',b.id),/closed/);s.close();
});
test('PvP requires consent for everyone aboard and cannot be toggled during combat or in an unsafe place',()=>{
 const a={pvp:true,combatUntil:0},b={pvp:false,combatUntil:0};assert.equal(canHarm(a,b,{safe:false}),false);
 b.pvp=true;assert.equal(canHarm(a,b,{safe:false}),true);assert.equal(canHarm(a,b,{safe:true}),false);
 assert.equal(canHarm(a,b,{safe:false,passengers:[{pvp:false}]}),false);
 const s=new WorldStore(),r=new RpgRules(s,{spells:[]}),c=fresh(s);c.combatUntil=100;
 assert.throws(()=>r.togglePvp(c,true,{safe:true,now:50}),/combat/i);assert.throws(()=>r.togglePvp(c,true,{safe:false,now:110}),/safe/i);r.togglePvp(c,true,{safe:true,now:110});assert.equal(c.pvp,true);s.close();
});
test('death reuses Camp penalties; corpse and hull recovery cannot duplicate assets',async()=>{
 const classic=await createClassicRules(),s=new WorldStore(),r=new RpgRules(s,{spells:[]},{classic}),c=fresh(s);
 c.experience=500;c.level=3;c.maxHp=170;c.maxMana=20;c.capacity=430;
 const corpse=r.death(c,{x:1,y:2,z:1.205},100,()=>0);assert.equal(c.experience,450);assert.equal(c.level,3);assert(corpse.items.some(i=>i.type===1988));
 s.save('owner',c);r.loot('owner',c.id,corpse.id,corpse.items.find(i=>i.type===1988).uid,101);
 assert.throws(()=>r.loot('owner',c.id,corpse.id,corpse.items.find(i=>i.type===1988).uid,101),/already|found/);
 c.boat={id:'boat-one',owner:c.id,baseValue:200,starter:true,status:'sunk',fittings:[],cargo:[]};s.addItem(c,'world:timber',2);s.addItem(c,2120,1);
 r.recoverBoat(c,'rookgaard','materials');assert.equal(c.boat.status,'berthed');assert.throws(()=>r.recoverBoat(c,'rookgaard','materials'),/sunk/);
 s.close();classic.close();
});
test('each lost equipped backpack leaves its contents on the corpse and grants one equipped bag with a fresh torch',async()=>{
 const classic=await createClassicRules(),s=new WorldStore(),r=new RpgRules(s,{spells:[]},{classic});
 try{
  let c=fresh(s);
  for(const now of [100,200]){
   const oldBag=c.items.find(i=>i.slot==='backpack'),oldContents=c.items.filter(i=>i.parent===oldBag.uid);
   const corpse=s.atomic(()=>{const corpse=r.death(c,{x:1,y:2,z:1.205},now,()=>0);s.save('owner',c);return corpse;});
   c=s.character('owner',c.id);
   for(const item of [oldBag,...oldContents]){
    assert(corpse.items.some(i=>i.uid===item.uid&&i.parent===item.parent));
    assert(!c.items.some(i=>i.uid===item.uid));
   }
   const bag=c.items.find(i=>i.slot==='backpack');
   assert.equal(bag?.type,1987);
   assert.deepEqual(c.items.filter(i=>i.parent===bag.uid).map(i=>[i.type,i.count]),[[2050,1]]);
  }
  const torch=c.items.find(i=>i.type===2050);
  s.moveItem(c,torch.uid,'inventory','right');r.useLight(c,torch.uid,201);
  assert.equal(torch.type,2051);assert.equal(torch.burnUntil,801);
 }finally{s.close();classic.close();}
});
test('a protected backpack or an already empty backpack slot grants no respawn items',async()=>{
 const classic=await createClassicRules(),s=new WorldStore(),r=new RpgRules(s,{spells:[]},{classic}),c=fresh(s);
 try{
  const bag=c.items.find(i=>i.slot==='backpack'),[amulet]=s.addItem(c,2173);
  const originalTorches=c.items.filter(i=>i.type===2050).map(i=>i.uid);
  s.moveItem(c,amulet.uid,'inventory','necklace');
  r.death(c,{x:1,y:2,z:1},100,()=>0);
  assert.equal(c.items.find(i=>i.slot==='backpack')?.uid,bag.uid);
  s.moveItem(c,bag.uid,'depot');
  r.death(c,{x:1,y:2,z:1},200,()=>0);
  assert(!c.items.some(i=>i.slot==='backpack'||i.type===1987));
  assert.deepEqual(c.items.filter(i=>i.type===2050).map(i=>i.uid),originalTorches);
 }finally{s.close();classic.close();}
});
test('mandatory respawn equipment can be saved when an empty backpack drops at the item limit',async()=>{
 const classic=await createClassicRules(),s=new WorldStore(),r=new RpgRules(s,{spells:[]},{classic}),c=fresh(s);
 try{
  c.items=c.items.filter(i=>i.slot==='backpack');
  for(let i=1;i<1000;i++)c.items.push({uid:'depot-'+i,type:2120,count:1,parent:'depot'});
  s.save('owner',c);
  s.atomic(()=>{r.death(c,{x:1,y:2,z:1},100,()=>0);s.save('owner',c);});
  const saved=s.character('owner',c.id),bag=saved.items.find(i=>i.slot==='backpack');
  assert.equal(saved.items.length,1001);
  assert(saved.items.some(i=>i.type===2050&&i.parent===bag.uid));
  assert.throws(()=>s.change('owner',c.id,owner=>s.addItem(owner,2120)),/capacity/i);
 }finally{s.close();classic.close();}
});
test('personal quest items survive a dropped backpack and ordinary ground loot transfers once',async()=>{
 const classic=await createClassicRules(),s=new WorldStore(),r=new RpgRules(s,{spells:[]},{classic}),c=fresh(s),bag=c.items.find(i=>i.type===1988);
 s.addItem(c,'world:honey-flower',1,bag.uid);r.death(c,{x:1,y:1,z:1.205},100,()=>0);assert.equal(s.amount(c,'world:honey-flower'),1);assert.equal(c.items.find(i=>i.type==='world:honey-flower').parent,'inventory');
 const club=c.items.find(i=>i.type===2382);if(!club)s.addItem(c,2382);const dropped=r.drop(c,c.items.find(i=>i.type===2382).uid,{x:1,y:1,z:1.205},100);assert.equal(s.amount(c,2382),0);s.save('owner',c);r.loot('owner',c.id,dropped.id,dropped.items[0].uid,101);assert.equal(s.amount(s.character('owner',c.id),2382),1);assert.throws(()=>r.drop(c,c.items.find(i=>i.type==='world:honey-flower').uid,{x:1,y:1,z:1.205},101),/quest/i);s.close();classic.close();
});

test('cargo transfers preserve nested contents and reject personal quest items or overweight transfers',()=>{
 const s=new WorldStore(),r=new RpgRules(s,{spells:[]}),c=fresh(s),bag=c.items.find(i=>i.type===1988);c.boat={id:'owned',owner:c.id,cargo:[]};
 r.cargo(c,bag.uid,'store');assert(c.boat.cargo.some(i=>i.uid===bag.uid));assert(c.boat.cargo.some(i=>i.parent===bag.uid));assert.equal(c.items.some(i=>i.uid===bag.uid),false);
 r.cargo(c,bag.uid,'take');assert(c.items.some(i=>i.parent===bag.uid));assert.equal(c.boat.cargo.length,0);
 s.addItem(c,'world:chart',1,bag.uid);assert.throws(()=>r.cargo(c,bag.uid,'store'),/quest/i);assert.throws(()=>r.offerTrade('owner',c.id,'owner',c.id,[bag.uid],[]),/trade/i);s.close();
});
test('trade counteroffers invalidate confirmations and nested quest items cannot be offered',()=>{
 const s=new WorldStore(),r=new RpgRules(s,{spells:[]}),a=fresh(s),b=fresh(s,'other','Other Mariner'),bag=a.items.find(i=>i.type===1988),club=b.items.find(i=>i.type===2382);
 const t=r.offerTrade('owner',a.id,'other',b.id,[bag.uid],[],100);r.confirmTrade(t.id,'owner',a.id,101);r.updateTrade(t.id,'other',b.id,[club.uid],102);assert.deepEqual(s.object(t.id).confirmed,[]);
 r.confirmTrade(t.id,'owner',a.id,103);r.confirmTrade(t.id,'other',b.id,103);assert(s.character('owner',a.id).items.some(i=>i.uid===club.uid));
 const next=s.character('other',b.id);s.change('other',b.id,d=>s.addItem(d,'world:chart',1,bag.uid));assert.throws(()=>r.offerTrade('other',next.id,'owner',a.id,[bag.uid],[],104),/quest/i);s.close();
});

test('shops and bank value all three native currencies and return exact change atomically',()=>{
 const s=new WorldStore(),r=new RpgRules(s,{spells:[],shop:{buy:{2120:50},sell:{2382:2}}}),c=fresh(s);s.addItem(c,2152,1);r.buy(c,2120);assert.equal(s.gold(c),50);assert.equal(s.amount(c,2120),1);r.bank(c,'deposit',50);assert.equal(c.bank,50);assert.equal(s.gold(c),0);r.bank(c,'withdraw',50);assert.equal(s.gold(c),50);s.addItem(c,2160);r.bank(c,'deposit',10000);assert.equal(c.bank,10000);assert.equal(s.gold(c),50);s.close();
});

test('potions use native ranges, level requirements, exhaustion and empty flasks',()=>{
 const s=new WorldStore(':memory:',{catalogue:new ItemCatalogue([{id:7636,name:'empty flask',weight:180,stack:1}])}),r=new RpgRules(s,{spells:[]},{random:()=>0}),c=fresh(s);s.addItem(c,7618);c.hp=1;r.consume(c,c.items.find(i=>i.type===7618).uid,100);assert.equal(c.hp,126);assert.equal(s.amount(c,7636),1);s.addItem(c,7620);assert.throws(()=>r.consume(c,c.items.find(i=>i.type===7620).uid,100),/exhaust/);s.close();
});

test('native wands spend mana and train magic while keeping their elemental damage',()=>{const s=new WorldStore(':memory:',{catalogue:new ItemCatalogue([{id:2190,name:'wand of vortex',weight:1900,stack:1,slot:'hand',range:3,wand:{level:7,mana:2,min:8,max:18,type:'energy'}}])}),r=new RpgRules(s,{spells:[]},{random:()=>.5}),c=fresh(s);c.items=c.items.filter(i=>i.slot!=='right'&&i.slot!=='left');const [wand]=s.addItem(c,2190);s.moveItem(c,wand.uid,'inventory','right');c.level=7;c.mana=10;const hit=r.attack(c,{},100);assert.equal(hit.element,'energy');assert(hit.damage>=8&&hit.damage<=18);assert.equal(c.mana,8);assert.equal(c.manaSpent,2);assert.equal(r.attack(c,{},100),null);s.close();});

test('equipping a replacement swaps the displaced item back into the source container atomically',()=>{const s=new WorldStore(),c=fresh(s),bag=c.items.find(i=>i.type===1988),old=c.items.find(i=>i.slot==='left'),[rapier]=s.addItem(c,2384,1,bag.uid);s.moveItem(c,rapier.uid,'inventory','left');assert.equal(rapier.slot,'left');assert.equal(old.parent,bag.uid);assert.equal(old.slot,undefined);const before=structuredClone(c.items);assert.throws(()=>s.moveItem(c,c.items.find(i=>i.type===2666).uid,'inventory','left'),/slot/i);assert.deepEqual(c.items,before);s.close();});

test('a native shield in a hand slot supplies defense and legitimate shielding training',()=>{const s=new WorldStore(':memory:',{catalogue:new ItemCatalogue([{id:2512,name:'wooden shield',stack:1,weight:4000,slot:'hand',shield:true,defense:14}])}),r=new RpgRules(s,{spells:[]},{random:()=>0}),c=fresh(s),[shield]=s.addItem(c,2512);s.moveItem(c,shield.uid,'inventory','right');r.defend(c,10,100);assert.equal(c.skills.shielding.tries,0);r.trainWeapon(c,'fist',null);r.defend(c,2,101);assert.equal(c.skills.shielding.tries,1);s.close();});


test('runes consume the selected carried charges without requiring a learned instant spell',()=>{
 const s=new WorldStore(),r=new RpgRules(s,{spells:[{id:'fireball-rune',name:'Fireball Rune',kind:'fireball',item:2302,charges:3,level:27,magicLevel:4,mana:0,soul:0,cooldown:2,formula:{min:'10',max:'10'}}]});s.catalogue.items.set('2302',{id:2302,name:'fireball rune',weight:70,stack:1});const c=fresh(s);c.level=27;c.magicLevel=4;s.addItem(c,2302,2);const [one,two]=c.items.filter(i=>i.type===2302);
 r.cast(c,'fireball-rune',100,two.uid);assert.equal(two.charges,2);assert.equal(one.charges,undefined);assert.deepEqual(c.spells,[]);assert.throws(()=>r.cast(c,'fireball-rune',103,c.items[0].uid),/rune/i);s.moveItem(c,two.uid,'depot');assert.throws(()=>r.cast(c,'fireball-rune',103,two.uid),/rune|depot/i);s.close();
});

test('a new character can equip and light the starter backpack torch, preserve its fuel and use it up',()=>{
 const s=new WorldStore(':memory:',{catalogue:new ItemCatalogue([
 {id:2050,name:'torch',weight:500,stack:1,toggle:2051},{id:2051,name:'lit torch',weight:500,stack:1,toggle:2050,duration:600,decayTo:2053,light:true},
 {id:2053,name:'lit torch',weight:450,stack:1,duration:300,decayTo:2055,light:true},{id:2055,name:'lit torch',weight:400,stack:1,duration:300,decayTo:2056,light:true},{id:2056,name:'burnt torch',weight:350,stack:1,duration:300,decayTo:0}] )}),r=new RpgRules(s,{spells:[]}),c=s.character('owner',fresh(s).id);
 const bag=c.items.find(i=>i.slot==='backpack'),torches=c.items.filter(i=>i.type===2050);
 assert.equal(torches.length,1);const [torch]=torches;assert.equal(torch.parent,bag.uid);assert.equal(torch.count,1);assert.equal(torch.burnUntil,undefined);
 s.moveItem(c,torch.uid,'inventory','right');
 r.useLight(c,torch.uid,100);assert.equal(torch.type,2051);r.useLight(c,torch.uid,200);assert.equal(torch.type,2050);assert.equal(torch.fuel,500);r.useLight(c,torch.uid,300);assert.equal(torch.burnUntil,800);r.decayItems(c,801);assert.equal(torch.type,2053);assert.equal(torch.burnUntil,1100);r.decayItems(c,1701);assert(!c.items.includes(torch));s.close();
});


test('personal shipyard deliveries let a level-one character build in stages without duplicating materials',()=>{
 const s=new WorldStore(),r=new RpgRules(s,{spells:[]}),c=fresh(s);s.addItem(c,'world:timber',4);r.deliverBoat(c,'world:timber',4);assert.equal(s.amount(c,'world:timber'),0);assert.equal(c.construction.materials['world:timber'],4);assert.throws(()=>r.deliverBoat(c,2148,1),/recipe/);assert.throws(()=>r.deliverBoat(c,'world:timber',7),/need|delivered|enough/);
 for(const [type,count]of Object.entries(RECIPE)){s.addItem(c,type,count-(c.construction.materials[type]??0));r.deliverBoat(c,type,count-(c.construction.materials[type]??0));}for(const q of ['rapier','honey','chart'])c.quests[q]={complete:true};r.buildBoat(c);assert.equal(c.level,1);assert.equal(c.construction,null);assert.equal(s.amount(c,'world:timber'),0);assert.throws(()=>r.deliverBoat(c,'world:timber',1),/vessel/);s.close();
});


test('a character cannot reserve multiple simultaneous player trades',()=>{const s=new WorldStore(),r=new RpgRules(s,{spells:[]}),a=fresh(s),b=fresh(s,'two','Second Mariner'),c=fresh(s,'three','Third Mariner'),t=r.offerTrade('owner',a.id,'two',b.id,[],[],100);assert.throws(()=>r.offerTrade('three',c.id,'two',b.id,[],[],101),/current trade/);r.cancelTrade(t.id,'owner',a.id);assert.doesNotThrow(()=>r.offerTrade('three',c.id,'two',b.id,[],[],102));s.close();});
