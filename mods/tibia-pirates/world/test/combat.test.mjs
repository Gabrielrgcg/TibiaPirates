import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {WorldStore} from '../store.mjs';
import {RpgRules} from '../rpg.mjs';
import {weaponMaximum,armorReduction,defenseValue,extractSpellFormula,spellBounds} from '../combat.mjs';
import {describeItem} from '../items.mjs';
import {addExperience,skillRequirement,WORLD_BALANCE} from '../balance.mjs';
import {itemCombatAttributes} from '../native-data.mjs';
import {tileDistance} from '../combat.mjs';
import {testWorld} from './helpers/world.mjs';

test('the last enchantment charge restores the base sword in the same hand',()=>{
 const s=new WorldStore();try{
  const c=s.createCharacter('enchanter',{name:'Ember Tester',sex:'male'}),r=new RpgRules(s,{},{random:()=>.5});
  s.catalogue.items.set('7744',{id:7744,name:'fiery spike sword',stack:1,weight:5000,slot:'hand',attack:20,skill:'sword',charges:1000,chargeTo:2383,usesCharge:true,elementAttack:{type:'fire',value:4}});
  const [item]=s.addItem(c,7744);s.moveItem(c,item.uid,'inventory','left');item.charges=1;
  const swing=r.attack(c,{},0);assert.equal(swing.secondary.type,'fire');
  assert.equal(item.type,2383);assert.equal(item.slot,'left');assert.equal(item.charges,undefined);
 }finally{s.close();}
});

test('sword damage events sum to a troll’s real HP and a killing swing records XP and a single corpse',t=>{
 const f=testWorld();t.after(()=>f.close());const {world,store,a}=f;
 world.place(a,{...world.point(a),x:world.point(a).x+12});
 const p=world.point(a),c=world.character(a.id);
 store.catalogue.items.set('2376',{id:2376,name:'sword',weight:3500,stack:1,slot:'hand',skill:'sword',attack:14,defense:12,extraDefense:1});
 for(const [type,slot] of [[2376,'left'],[2512,'right']]){
  const [i]=store.addItem(c,type);store.moveItem(c,i.uid,'inventory',slot);
 }
 const def={id:'troll',name:'Troll',description:'a troll',hp:50,experience:20,armor:6,defense:6,corpse:5960,loot:[]};
 world.species.set(def.id,def);
 const troll={id:'troll-fixture',type:'troll',hp:50,maxHp:50,x:p.x+1,y:p.y,z:p.z,spawn:{respawn:60}};
 world.monsters.set(troll.id,troll);
 let seed=860;world.random=world.rpg.random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2**32);
 let sum=0;
 for(let turn=0;turn<300&&troll.hp>0;turn++){
  world.time=turn*2;
  const before=troll.hp,hit=world.rpg.attack(c,def,world.time,1);
  world.hitMonster(a,troll,hit.damage,'physical',true,hit.skill);
  const event=world.events.findLast(e=>e.type==='rpg-hit');
  assert.equal(event.amount,before-troll.hp);sum+=event.amount;
 }
 assert.equal(sum,50);assert.equal(world.character(a.id).experience,20);
 assert.equal(store.objects('corpse').filter(o=>o.art===5960).length,1);
 assert(!world.monsters.has(troll.id));assert(c.skills.sword.tries>0||c.skills.sword.level>10);
});

test('diagonally adjacent tiles are one square apart for weapon and spell range',()=>{
 assert.equal(tileDistance({x:.1,y:.2},{x:1.9,y:1.8}),1);
 assert.equal(tileDistance({x:0,y:0},{x:-.1,y:-1.1}),2);
});

test('a lethal training hit restores the same target without a corpse, experience or respawn timer',t=>{
 const f=testWorld();t.after(()=>f.close());const {world,store,a}=f;
 world.place(a,{...world.point(a),x:world.point(a).x+12});
 const c=world.character(a.id),xp=c.experience;
 const dummy={...world.point(a),id:'yard:dummy',type:'training dummy',trainingDummy:true,hp:1000,maxHp:1000};
 world.species.set(dummy.type,{name:'Training Dummy',experience:100,loot:[]});
 world.monsters.set(dummy.id,dummy);a.attackTarget=dummy.id;
 const corpses=store.objects('corpse').length;
 world.hitMonster(a,dummy,50,'fire');assert.equal(dummy.hp,950);
 world.hitMonster(a,dummy,2000,'fire');assert.equal(dummy.hp,1000);
 assert.equal(world.events.findLast(e=>e.type==='rpg-hit').amount,950);
 world.hitMonster(a,dummy,1000,'fire');assert.equal(dummy.hp,1000);
 assert.equal(world.monsters.get(dummy.id),dummy);assert.equal(a.attackTarget,dummy.id);
 assert.equal(world.character(a.id).experience,xp);assert.equal(store.objects('corpse').length,corpses);
 assert.equal(world.respawns.has(dummy.id),false);
});

test('distance skill earns two tries for damage, one for a subsequent armor block and none for immunity',()=>{
 const store=new WorldStore();
 try{
  const rules=new RpgRules(store,{}),c=store.createCharacter('archer',{name:'Arrow Tester',sex:'male'});
  for(const outcome of ['armor',null,'armor','immunity'])rules.trainWeapon(c,'distance',outcome);
  assert.equal(c.skills.distance.tries,3);
 }finally{store.close();}
});

test('elemental weapons expose their split damage and PvP halves a mitigated hit before mana shield',()=>{
 const stats=itemCombatAttributes({attributes:{elementfire:'12',magiclevelpoints:'2'}});
 assert.deepEqual(stats.elementAttack,{type:'fire',value:12});
 assert.equal(stats.magicLevelBonus,2);
 const s=new WorldStore();try{
  const c=s.createCharacter('duelist',{name:'Duel Tester',sex:'male'});
  c.mana=3;c.conditions=[{kind:'shield',until:120}];
  const rules=new RpgRules(s,{},{random:()=>.5});
  assert.deepEqual(rules.resolveHit(c,11,100,{physical:false,element:'fire',pvp:true}),{amount:2,mana:3,block:null});
 }finally{s.close();}
});

test('classless characters keep earned totals and use the pinned None vocation at their next advance',()=>{
 const c={level:1,experience:0,hp:134,maxHp:150,mana:0,maxMana:0,capacity:400};
 addExperience(c,100);
 assert.deepEqual([c.level,c.hp,c.maxHp,c.mana,c.maxMana,c.capacity],[2,139,155,5,5,410]);
 assert.deepEqual(['sword','fist','shielding','distance'].map(skill=>skillRequirement(skill,12)),[100,75,150,60]);
 assert.equal(WORLD_BALANCE.magicMultiplier,4);
});

test('equipped sword and shield use the selected fight mode and the same stats as Look',()=>{
 const store=new WorldStore(),c=store.createCharacter('qa',{name:'Troll Fighter',sex:'male'});
 try{
  const rules=new RpgRules(store,{},{random:()=>.5});
  const sword={id:2384,name:'rapier',article:'a',weight:1500,stack:1,attack:35,defense:8,extraDefense:2,skill:'sword',slot:'hand'};
  store.catalogue.items.set('2384',sword);
  c.items=c.items.filter(i=>!['right','left'].includes(i.slot));
  for(const [type,slot] of [[2384,'left'],[2512,'right']]){const [i]=store.addItem(c,type);store.moveItem(c,i.uid,'inventory',slot);}
  c.level=30;c.skills.sword.level=50;
  const damages=[];
  for(const mode of ['offensive','balanced','defensive']){
   rules.setFightMode(c,mode);c.attackUntil=0;damages.push(rules.attack(c,{},100).damage);
  }
  assert.ok(damages[0]>damages[1]&&damages[1]>damages[2]);
  assert.throws(()=>rules.setFightMode(c,'unknown'));
  assert.match(describeItem(sword,{count:1}),/Atk:35, Def:8 \+2/);
 }finally{store.close();}
});

test('classless physical combat uses the pinned TFS weapon, defense and armor formulas',()=>{
 assert.equal(weaponMaximum(1,10,7),8);
 assert.equal(weaponMaximum(30,50,35),168);
 assert.equal(defenseValue(10,14,.5),4);
 assert.equal(armorReduction(3,()=>0),1);
 assert.equal(armorReduction(10,()=>0),5);
 assert.equal(armorReduction(10,()=>.999),9);
});
test('formula parser validates portable arithmetic and rejects non-numeric expressions',()=>{
 const spec=extractSpellFormula('local min = level / 5 + magicLevel * 2\nlocal max = level + magicLevel * 4');
 assert.deepEqual(spellBounds(spec,{level:10,magicLevel:2}),[6,18]);
 assert.throws(()=>extractSpellFormula('local min = os.execute("x")\nlocal max = 2'),/formula/i);
});
test('supported healing and elemental formulas are read from pinned spell callbacks',{skip:!existsSync(new URL('../../../../third_party/tfs/data/spells/scripts/',import.meta.url))},()=>{
 for(const [script,level,magic,expected]of [['healing/light_healing',10,2,[12.8,16.6]],['healing/intense_healing',20,4,[36.8,65.6]],['attack/fireball_rune',30,5,[27,38]]]){
  const formula=extractSpellFormula(readFileSync(new URL('../../../../third_party/tfs/data/spells/scripts/'+script+'.lua',import.meta.url),'utf8'));
  assert.deepEqual(spellBounds(formula,{level,magicLevel:magic}),expected);
 }
 assert.throws(()=>extractSpellFormula('local min = os.execute("x")\nlocal max = 2'),/formula/i);
});
test('five-charge runes consume one charge per valid cast and shielding training is bounded',()=>{
 const s=new WorldStore(),c=s.createCharacter('owner',{name:'Test Mariner',sex:'male'});
 s.catalogue.items.set('2302',{id:2302,name:'fireball rune',stack:1,weight:100});s.addItem(c,2302);
 const rune=c.items.find(i=>i.type===2302),spell={id:'fireball-rune',name:'Fireball',kind:'fireball',level:1,magicLevel:0,mana:0,soul:0,cooldown:2,item:2302,charges:5,formula:{min:'1',max:'1'}};
 c.spells.push(spell.id);const r=new RpgRules(s,{spells:[spell]},{random:()=>.5});
 r.cast(c,spell.id,0);assert.equal(s.amount(c,2302),1);assert.equal(rune.charges,4);
 assert.throws(()=>r.cast(c,spell.id,1),/exhausted/);assert.equal(rune.charges,4);
 for(let n=1;n<5;n++)r.cast(c,spell.id,n*2);assert.equal(s.amount(c,2302),0);
 s.addItem(c,2512);s.moveItem(c,c.items.find(i=>i.type===2512).uid,'inventory','right');
 r.trainWeapon(c,'fist',null);
 for(let n=0;n<10;n++){c.hp=150;r.defend(c,2,100);}
 assert.equal(c.skills.shielding.tries,2);r.defend(c,2,101);assert.equal(c.skills.shielding.tries,3);s.close();
});
