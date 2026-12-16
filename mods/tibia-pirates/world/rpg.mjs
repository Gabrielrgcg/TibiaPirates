import {STARTER_RECIPE as RECIPE} from './rules.mjs';
export {STARTER_RECIPE as RECIPE} from './rules.mjs';
import {randomUUID} from 'node:crypto';
import {addExperience,addSkill,addManaSpent,SKILL_NAMES,WORLD_BALANCE} from './balance.mjs';
import {EQUIPMENT_SLOTS} from './classic.mjs';
import {weaponMaximum,defenseValue,blockPhysical,normal,spellBounds,uniform,fightFactors,distanceHitChance} from './combat.mjs';

export function canHarm(a,b,{safe=false,passengers=[]}={}){return !safe&&a!==b&&a.pvp===true&&b.pvp===true&&passengers.every(p=>p.pvp===true);}
const subtree=(items,roots)=>{const ids=new Set(roots);for(let changed=true;changed;){changed=false;for(const i of items)if(ids.has(i.parent)&&!ids.has(i.uid)){ids.add(i.uid);changed=true;}}return items.filter(i=>ids.has(i.uid));};
const bounded=(n,max=100)=>{if(!Number.isSafeInteger(n)||n<1||n>max)throw Error('Choose a valid quantity.');return n;};

/** Inventory and progression operations run inside the world ledger's transactions. */
export class RpgRules{
 constructor(store,data,{classic,random=Math.random}={}){this.store=store;this.data=data;this.classic=classic;this.random=random;this.spells=new Map((data.spells??[]).map(s=>[s.id,s]));}
 deliverBoat(c,type,count){if(c.boat)throw Error('You already own a vessel.');bounded(count);const required=RECIPE[type];if(!required)throw Error('This item is not in the starter recipe.');const delivered=c.construction?.materials?.[type]??0;if(delivered+count>required)throw Error('Enough of this material has already been delivered.');this.store.removeItem(c,type,count);c.construction??={version:1,materials:{}};c.construction.materials[type]=delivered+count;}
 buildBoat(c){
  if(c.boat)throw Error('You already own a vessel.');
  if(!['rapier','honey','chart'].every(q=>c.quests[q]?.complete))throw Error('Complete the Rapier, Honey Flower and chart quests first.');
  for(const [type,n]of Object.entries(RECIPE))if(this.store.amount(c,type)+(c.construction?.materials?.[type]??0)<n)throw Error('Mara needs '+n+' '+this.store.catalogue.get(type).name+'.');
  for(const [type,n]of Object.entries(RECIPE)){const remaining=n-(c.construction?.materials?.[type]??0);if(remaining)this.store.removeItem(c,type,remaining);}c.construction=null;
  return c.boat={id:randomUUID(),owner:c.id,name:c.name+"'s boat",starter:true,armed:false,status:'berthed',harbor:'rookgaard',baseValue:100,fittings:[],crew:[],cargo:[],hp:590,pvp:c.pvp,position:null,trial:{}};
 }
 recoverBoat(c,harbor,payment){
  const b=c.boat;if(!b||b.status!=='sunk')throw Error('Only a sunk owned vessel can be recovered.');
  const value=b.baseValue+b.fittings.reduce((n,f)=>n+f.value,0),cost=Math.max(10,Math.ceil(value*.1));
  if(payment==='materials'&&b.starter){this.store.removeItem(c,'world:timber',2);this.store.removeItem(c,2120,1);}else this.store.spend(c,cost);
  Object.assign(b,{status:'berthed',harbor,hp:Math.ceil((b.maxHp??600)*.25),position:null,cargo:[],components:[],recovery:(b.recovery??0)+1});return cost;
 }
 cargo(c,uid,operation){
  const b=c.boat;if(!b||b.owner!==c.id||b.status==='sunk')throw Error('Use your own afloat vessel.');if(!['store','take'].includes(operation))throw Error('Unknown cargo operation.');
  const from=operation==='store'?c.items:b.cargo,to=operation==='store'?b.cargo:c.items,root=from.find(i=>i.uid===uid);if(!root)throw Error('Cargo item not found.');
  const moved=subtree(from,[uid]);if(moved.some(i=>this.store.catalogue.get(i.type).quest)||operation==='store'&&this.store.inDepot(c,root))throw Error('Personal quest or depot items cannot enter unsecured cargo.');
  const next=to.concat(moved.map(i=>{const copy={...i};delete copy.slot;if(i===root)copy.parent='inventory';return copy;}));
  this.store.assertInventory({...c,items:next,capacity:operation==='store'?2000:c.capacity,bank:0});
  if(operation==='store'){c.items=from.filter(i=>!moved.includes(i));b.cargo=next;}else{b.cargo=from.filter(i=>!moved.includes(i));c.items=next;}c.inventoryRevision++;
 }
 togglePvp(c,enabled,{safe,now}){if(typeof enabled!=='boolean')throw Error('Invalid PvP choice.');if(c.combatUntil>now)throw Error('Remain clear of combat for 60 seconds.');if(!safe)throw Error('Change PvP consent in a safe town area.');c.pvp=enabled;}
 buy(c,type,count=1){bounded(count);const price=this.data.shop?.buy[type];if(!price)throw Error('This merchant does not sell that item.');this.store.spend(c,price*count);this.store.addItem(c,type,count);}
 sell(c,type,count=1){bounded(count);const price=this.data.shop?.sell[type];if(!price)throw Error('This merchant does not buy that item.');this.store.removeItem(c,type,count);this.store.addGold(c,price*count);}
 bank(c,operation,count){bounded(count,1000000);if(operation==='deposit'){this.store.removeGold(c,count);c.bank+=count;}else if(operation==='withdraw'){if(c.bank<count)throw Error('Not enough bank gold.');c.bank-=count;this.store.addGold(c,count);}else throw Error('Unknown bank operation.');}
 learn(c,id){const spell=this.spells.get(id);if(!spell)throw Error('Unknown spell.');if(c.spells.includes(id))throw Error('You already know this spell.');if(c.level<spell.level)throw Error('Reach level '+spell.level+' first.');this.store.spend(c,spell.price);c.spells.push(id);return spell;}
 consume(c,uid,now=Date.now()/1000){const item=this.store.item(c,uid),def=this.store.catalogue.get(item.type);if(this.store.inDepot(c,item))throw Error('Take the item out of your depot first.');
  if(def.potion){const p=def.potion;if(c.level<p.level)throw Error('Reach level '+p.level+' to use this potion.');if((c.potionUntil??0)>now)throw Error('You are exhausted.');for(const [key,max,range]of [['hp','maxHp',p.health],['mana','maxMana',p.mana]])if(range)c[key]=Math.min(c[max],c[key]+uniform(range[0],range[1],this.random));this.takeUid(c,item.uid);this.store.addItem(c,p.flask);c.potionUntil=now+1;return def.name;}
  if(def.food){if(c.food+def.food>WORLD_BALANCE.foodSeconds)throw Error('You are full.');c.food+=def.food;}
  else if(def.heal)c.hp=Math.min(c.maxHp,c.hp+def.heal);else if(def.mana)c.mana=Math.min(c.maxMana,c.mana+def.mana);else throw Error('This item needs a target.');
  this.takeUid(c,item.uid);return def.name;
 }
 useLight(c,uid,now){this.decayItems(c,now);const item=this.store.item(c,uid),def=this.store.catalogue.get(item.type);if(!def.toggle||this.store.inDepot(c,item))throw Error('Use a carried light source.');
  if(def.light){item.fuel=Math.max(0,item.burnUntil-now);delete item.burnUntil;}else{const next=this.store.catalogue.get(def.toggle);item.burnUntil=now+(item.fuel??next.duration);delete item.fuel;}item.type=def.toggle;c.inventoryRevision++;
 }
 decayItems(c,now){for(const item of [...c.items]){for(let n=0;n<8&&item.burnUntil<=now;n++){const def=this.store.catalogue.get(item.type);if(def.decayTo===undefined)break;if(!def.decayTo){this.takeUid(c,item.uid);break;}item.type=def.decayTo;item.burnUntil+=this.store.catalogue.get(item.type).duration??300;c.inventoryRevision++;}}}
 takeUid(c,uid,count=1){const i=this.store.item(c,uid);if(i.count<count)throw Error('Not enough items.');if(c.items.some(child=>child.parent===uid))throw Error('Empty the container first.');i.count-=count;if(!i.count)c.items.splice(c.items.indexOf(i),1);c.inventoryRevision++;}
 cast(c,id,now,runeUid){const s=this.spells.get(id);if(!s||!s.item&&!c.spells.includes(id))throw Error('You have not learned that spell.');
  const magicLevel=Math.max(0,c.magicLevel+this.equipped(c).reduce((sum,item)=>sum+(item.magicLevelBonus??0),0));
  if(c.level<s.level||magicLevel<s.magicLevel)throw Error('You need more experience or magic skill.');
  if((c.spellUntil??0)>now||(c.spellCooldowns?.[id]??0)>now)throw Error('You are exhausted.');if(c.mana<s.mana||c.soul<s.soul)throw Error('Not enough mana or soul.');
  if(s.item){const rune=c.items.find(i=>i.type===s.item&&(!runeUid||i.uid===runeUid)&&!this.store.inDepot(c,i));if(!rune)throw Error('You need the rune.');rune.charges=(rune.charges??s.charges)-1;if(!rune.charges)this.takeUid(c,rune.uid);else c.inventoryRevision++;}
  c.mana-=s.mana;c.soul-=s.soul;addManaSpent(c,s.mana);c.spellUntil=now+1;c.spellCooldowns??={};c.spellCooldowns[id]=now+s.cooldown;
  const bounds=s.formula?spellBounds(s.formula,{level:c.level,magicLevel}):[0,0],power=normal(Math.round(bounds[0]),Math.round(bounds[1]),this.random);
  if(s.kind==='heal'){c.hp=Math.min(c.maxHp,c.hp+power);c.conditions=c.conditions.filter(v=>v.kind!=='slow');}
  if(s.kind==='antidote')c.conditions=c.conditions.filter(v=>v.kind!=='poison');
  if(s.kind==='food'){const foods=[2666,2671,2681,2674,2689,2690,2696];for(let n=0,count=uniform(1,2,this.random);n<count;n++)this.store.addItem(c,foods[uniform(0,foods.length-1,this.random)]);}
  if(s.kind==='haste')c.conditions=c.conditions.filter(v=>v.kind!=='slow');
  if(['light','haste','shield'].includes(s.kind)){c.conditions=c.conditions.filter(v=>v.kind!==s.kind);c.conditions.push({kind:s.kind,until:now+(s.kind==='light'?370:s.kind==='haste'?33:200)});}
  return {...s,power};
 }
 useEquipmentCharge(c,item,def){
  const charges=item.charges??def.charges;
  if(!charges)return;
  if(charges>1)item.charges=charges-1;
  else if(def.chargeTo>0){item.type=def.chargeTo;delete item.charges;}
  else{this.takeUid(c,item.uid);return;}
  c.inventoryRevision++;
 }
 setFightMode(c,mode){if(typeof mode!=='string')throw Error('Choose a fight mode.');fightFactors(mode);c.fightMode=mode;}
 activeEquipment(c){return c.items.filter(i=>i.slot&&(i.slot!=='ammo'||this.store.catalogue.get(i.type).slot==='ammo'));}
 equipped(c){return this.activeEquipment(c).map(i=>this.store.catalogue.get(i.type));}
 skill(c,name,gear){return Math.max(0,c.skills[name].level+gear.reduce((total,d)=>total+(d.skillBonuses?.[name]??0),0));}
 weapon(c){const hand=c.items.filter(i=>['left','right'].includes(i.slot)).map(i=>this.store.catalogue.get(i.type)),weapon=hand.find(i=>i.skill||i.wand);return weapon??{attack:7,defense:7,skill:'fist',range:1.5};}
 attack(c,target,now,tiles=1){
  if((c.attackUntil??0)>now)return null;const weapon=this.weapon(c);
  const seconds=weapon.attackSpeed?weapon.attackSpeed/1000:WORLD_BALANCE.attackSeconds;
  if(c.level<(weapon.level??0)&&!weapon.wieldUnproperly)return null;
  if(weapon.wand){const v=weapon.wand;if(c.level<v.level||c.mana<v.mana)return null;c.mana-=v.mana;addManaSpent(c,v.mana);c.attackUntil=now+seconds;return {damage:normal(v.min,v.max,this.random),range:weapon.range??3,shot:weapon.shot,element:v.type};}
  const gear=this.equipped(c),skill=this.skill(c,weapon.skill,gear);
  let attack=weapon.attack??7,projectile=weapon;
  if(weapon.ammo){const ammo=c.items.find(i=>i.slot==='ammo'),def=ammo&&this.store.catalogue.get(ammo.type);if(!def||!(ammo.type===weapon.ammo||def.ammoFamily&&def.ammoFamily===weapon.ammoFamily))return null;if(c.level<(def.level??0)&&!def.wieldUnproperly)return null;projectile=def;attack+=def.attack??0;this.takeUid(c,ammo.uid);}
  c.attackUntil=now+seconds;
  const ranged=weapon.skill==='distance',miss=ranged&&uniform(1,100,this.random)>distanceHitChance(skill,tiles,projectile,weapon.ammo?weapon:null);
  const maximum=weaponMaximum(c.level,skill,attack,fightFactors(c.fightMode)[0]);
  const minimum=ranged&&!projectile.weaponScript?Math.ceil(c.level*(target?.skills?.shielding ? .1 : .2)):0;
  let damage=miss?0:normal(Math.min(minimum,maximum),Math.max(minimum,maximum),this.random);
  if(c.level<Math.max(weapon.level??0,projectile.level??0))damage=Math.trunc(damage/2);
  if(weapon.breakChance&&this.random()<weapon.breakChance){const item=c.items.find(i=>['left','right'].includes(i.slot)&&this.store.catalogue.get(i.type)===weapon);if(item)this.takeUid(c,item.uid);}
  let secondary;
  if(!miss&&projectile.elementAttack){const {type,value}=projectile.elementAttack,cap=weaponMaximum(c.level,skill,value+(weapon.ammo?weapon.attack??0:0),fightFactors(c.fightMode)[0]);secondary={type,amount:normal(Math.min(minimum,cap),Math.max(minimum,cap),this.random)};if(c.level<Math.max(weapon.level??0,projectile.level??0))secondary.amount=Math.trunc(secondary.amount/2);}
  if(weapon.usesCharge){const item=c.items.find(i=>['left','right'].includes(i.slot)&&i.type===weapon.id);if(item)this.useEquipmentCharge(c,item,weapon);}
  return {damage,miss,secondary,burst:projectile.weaponScript==='burst_arrow.lua',checkShield:!ranged,shot:projectile.shot??weapon.shot,range:weapon.range??1.5,skill:weapon.skill};
 }
 trainWeapon(c,skill,block){
  if(!block){c.bloodHits=30;c.shieldHits=30;if(skill)addSkill(c,skill,skill==='distance'?2:1);}
  else if((block==='defense'||block==='armor')&&c.bloodHits>0){c.bloodHits--;if(skill)addSkill(c,skill);}
 }
 defend(c,damage,now,options){return this.resolveHit(c,damage,now,options).amount;}
 resolveHit(c,damage,now,{physical=true,element='physical',checkShield=true,pvp=false,field=false}={}){
  const gear=this.equipped(c),armor=c.items.filter(i=>['head','necklace','armor','legs','feet','ring'].includes(i.slot)).reduce((n,i)=>n+(this.store.catalogue.get(i.type).armor??0),0),shield=gear.filter(i=>i.shield||i.slot==='shield').reduce((n,i)=>Math.max(n,i.defense??0),0);
  const weapon=this.weapon(c),value=(shield||(weapon.defense??0))+(weapon.extraDefense??0),skill=shield||weapon.skill?this.skill(c,shield?'shielding':weapon.skill,gear):0;
  const factor=(c.attackUntil??0)>now?fightFactors(c.fightMode)[1]:1;
  const defense=skill===0?(c.fightMode==='defensive'?2:1):defenseValue(skill,value,factor);
  const blocked=physical?blockPhysical(c,damage,{armor,defense,checkShield,now,random:this.random}):{damage:Math.max(0,Math.floor(damage)),defended:false,block:null};
  if(blocked.hasBlock&&blocked.block&&c.shieldHits>0){c.shieldHits--;if(shield)addSkill(c,'shielding');}
  let hit=blocked.damage,mana=0;
  if(hit>0)for(const item of this.activeEquipment(c)){
   const def=this.store.catalogue.get(item.type);
   for(const percent of [def.protections?.[element],field&&def.fieldProtections?.[element]]){
    if(!percent)continue;hit-=Math.round(hit*percent/100);
    this.useEquipmentCharge(c,item,def);
    if(item.type!==def.id||item.count===0)break;
   }
  }
  if(hit<=0&&blocked.damage>0&&!blocked.block)blocked.block='armor';
  hit=Math.max(0,pvp?Math.trunc(hit/2):hit);
  if(c.conditions.some(v=>v.kind==='shield'&&v.until>now)){mana=Math.min(c.mana,hit);c.mana-=mana;hit-=mana;}
  const amount=Math.min(c.hp,hit);c.hp-=amount;c.combatUntil=now+60;
  return {amount,mana,block:blocked.block};
 }
 kill(c,monster,now=Date.now()/1000){addExperience(c,monster.experience);if(monster.experience>=c.level)c.soulUntil=now+240;c.quests.hunts??={};c.quests.hunts[monster.id]=(c.quests.hunts[monster.id]??0)+1;}
 rewardTree(c,rewards,parent='inventory',depth=0){if(depth>16)throw Error('Quest container nesting exceeds its limit.');for(const reward of rewards){const items=this.store.addItem(c,reward.type,reward.count??1,parent);if(reward.actionId&&Number.isSafeInteger(reward.actionId))for(const item of items)item.actionId=reward.actionId;if(reward.children?.length)this.rewardTree(c,reward.children,items[0].uid,depth+1);}}
 lootRows(rows,parent='inventory'){const items=[];for(const row of rows??[])if(this.random()*100000<row.chance){const def=this.store.catalogue.get(row.type),count=1+Math.floor(this.random()*row.max);for(let left=count;left>0;){const n=Math.min(left,def.stack),i={uid:randomUUID(),type:def.id,count:n,parent};items.push(i);left-=n;if(row.children?.length)items.push(...this.lootRows(row.children,i.uid));}}return items;}
 death(c,position,now,rng=this.random){
  if(!this.classic)throw Error('Classic penalty rules are unavailable.');const plan=this.classic.penalty(c,this.store.catalogue,rng),lost=new Set(plan.lostSlots.map(slot=>c.items.find(i=>i.slot===EQUIPMENT_SLOTS[slot-1])?.uid).filter(Boolean));
  const items=subtree(c.items,[...lost]).filter(i=>!this.store.catalogue.get(i.type).quest).map(i=>({...i,...(lost.has(i.uid)?{parent:'inventory'}:{})}));for(const i of items)delete i.slot;
  const droppedIds=new Set(items.map(i=>i.uid)),backpack=c.items.find(i=>i.slot==='backpack');
  c.items=c.items.filter(i=>!droppedIds.has(i.uid));
  for(const i of c.items)if(!['inventory','depot'].includes(i.parent)&&!c.items.some(parent=>parent.uid===i.parent))i.parent='inventory';
  const consumed=items.filter(i=>plan.amuletOfLoss&&i.type===2173);const corpse={id:'corpse:'+randomUUID(),owner:c.id,kind:'corpse',art:c.sex==='female'?3065:3058,position:{...position},expires:now+WORLD_BALANCE.corpseSeconds,protectedUntil:now+120,items:items.filter(i=>!consumed.includes(i)),name:c.name};
  this.store.putObject('corpse',corpse);
  if(backpack&&droppedIds.has(backpack.uid)){
   const bag={uid:randomUUID(),type:1987,count:1,parent:'inventory',slot:'backpack'};
   c.items.push(bag,{uid:randomUUID(),type:2050,count:1,parent:bag.uid});
  }
  const levels=c.level-plan.newLevel;c.level=plan.newLevel;c.experience=plan.newExperience;c.maxHp-=levels*WORLD_BALANCE.gains.hp;c.maxMana-=levels*WORLD_BALANCE.gains.mana;c.capacity-=levels*WORLD_BALANCE.gains.capacity;
  c.magicLevel=plan.manaLoss.newMagLevel;c.manaSpent=plan.manaLoss.newManaSpent;for(const [i,name]of SKILL_NAMES.entries()){const p=plan.skillLoss[i];c.skills[name]={level:p.newLevel,tries:p.newTries};}
  c.hp=c.maxHp;c.mana=c.maxMana;c.blessings=0;c.conditions=[];c.food=0;c.position=null;c.inventoryRevision++;c.deaths=(c.deaths??0)+1;return corpse;
 }
 drop(c,uid,position,now){const item=this.store.item(c,uid),items=subtree(c.items,[uid]);if(this.store.inDepot(c,item)||items.some(i=>this.store.catalogue.get(i.type).quest))throw Error('Personal quest items cannot be dropped.');c.items=c.items.filter(i=>!items.includes(i));for(const i of items){delete i.slot;if(i.uid===uid)i.parent='inventory';}c.inventoryRevision++;const object={id:'ground:'+randomUUID(),kind:'ground',position:{...position},expires:now+1200,protectedUntil:now+30,owner:c.id,name:this.store.catalogue.get(item.type).name,items};this.store.putObject('corpse',object);return object;}
 loot(account,id,objectId,uid,now){return this.store.atomic(()=>{const c=this.store.character(account,id),object=this.store.object(objectId);if(!object||object.expires<=now)throw Error('This loot is no longer here.');if(object.protectedUntil>now&&object.owner!==id)throw Error('This corpse is protected for its owner.');
  const root=object.items.find(i=>i.uid===uid);if(!root)throw Error('Item already taken or not found.');const moved=subtree(object.items,[uid]);for(const i of moved)c.items.push({...i,...(i.uid===uid?{parent:'inventory'}:{})});object.items=object.items.filter(i=>!moved.includes(i));c.inventoryRevision++;this.store.assertInventory(c);this.store.save(account,c);this.store.putObject('corpse',object);return c;
 });}
 offerTrade(account,id,otherAccount,otherId,give,receive,now=Date.now()/1000){
  if(id===otherId||give.length>20||receive.length>20||new Set(give).size!==give.length||new Set(receive).size!==receive.length)throw Error('Invalid trade.');
  return this.store.atomic(()=>{if(this.store.activeTrades(id,now).length||this.store.activeTrades(otherId,now).length)throw Error('Finish or cancel the current trade first.');const a=this.store.character(account,id),b=this.store.character(otherAccount,otherId);for(const [c,ids]of [[a,give],[b,receive]])this.validateOffer(c,ids);
   const t={id:'trade:'+randomUUID(),kind:'trade',parties:[{account,id,revision:a.inventoryRevision,items:give},{account:otherAccount,id:otherId,revision:b.inventoryRevision,items:receive}],confirmed:[],status:'open',expires:now+120};this.store.putObject('trade',t);return t;
  });
 }
 validateOffer(c,ids){if(!Array.isArray(ids)||ids.length>20||new Set(ids).size!==ids.length)throw Error('Invalid trade offer.');for(const uid of ids){const item=this.store.item(c,uid);if(this.store.inDepot(c,item)||subtree(c.items,[uid]).some(i=>this.store.catalogue.get(i.type).quest))throw Error('Quest and depot items cannot be traded.');if(ids.includes(item.parent))throw Error('Offer a container or its contents separately.');}}
 updateTrade(tradeId,account,id,items,now=Date.now()/1000){return this.store.atomic(()=>{const t=this.store.object(tradeId);if(!t||t.status!=='open'||t.expires<now)throw Error('This trade is closed.');const party=t.parties.find(p=>p.account===account&&p.id===id);if(!party)throw Error('This trade is not yours.');const c=this.store.character(account,id);this.validateOffer(c,items);party.items=items;party.revision=c.inventoryRevision;t.confirmed=[];t.expires=now+120;this.store.putObject('trade',t);return t;});}
 confirmTrade(tradeId,account,id,now=Date.now()/1000){return this.store.atomic(()=>{const t=this.store.object(tradeId);if(!t||t.status!=='open'||t.expires<now)throw Error('This trade is closed.');if(!t.parties.some(p=>p.account===account&&p.id===id))throw Error('This trade is not yours.');
  const chars=t.parties.map(p=>this.store.character(p.account,p.id));if(chars.some((c,i)=>c.inventoryRevision!==t.parties[i].revision))throw Error('Inventory changed; make a new trade.');
  if(!t.confirmed.includes(id))t.confirmed.push(id);
  if(t.confirmed.length===2){const moved=chars.map((c,i)=>subtree(c.items,t.parties[i].items));
   for(let i=0;i<2;i++){const c=chars[i];c.items=c.items.filter(v=>!moved[i].includes(v));for(const item of moved[1-i]){const root=t.parties[1-i].items.includes(item.uid),copy={...item};if(root){copy.parent='inventory';delete copy.slot;}c.items.push(copy);}c.inventoryRevision++;}
   chars.forEach(c=>this.store.assertInventory(c));chars.forEach((c,i)=>this.store.save(t.parties[i].account,c));t.status='complete';
  }this.store.putObject('trade',t);return t;
 });}
 cancelTrade(tradeId,account,id){return this.store.atomic(()=>{const t=this.store.object(tradeId);if(!t||!t.parties.some(p=>p.account===account&&p.id===id))throw Error('Trade not found.');t.status='cancelled';this.store.putObject('trade',t);});}
}
