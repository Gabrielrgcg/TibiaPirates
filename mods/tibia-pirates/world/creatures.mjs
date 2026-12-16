import {actorFloor,pointFloor} from '../naval/src/actor-floors.mjs';
import {creatureCanStand} from './water.mjs';
import {randomUUID} from 'node:crypto';
import {normal} from './combat.mjs';
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const condition=(target,value)=>{target.conditions??=[];target.conditions=target.conditions.filter(c=>c.kind!==value.kind);target.conditions.push(value);};
export const creatureSpeed=(m,def,time)=>Math.max(.1,(def.speed+(m.conditions??[]).filter(c=>c.kind==='speed'&&c.until>time).reduce((sum,c)=>sum+c.amount,0))/100);
export function creatureDefenses(w,m,def){
 m.conditions??=[];m.defenses??={};m.summons??={};m.conditions=m.conditions.filter(c=>c.until>w.time);
 for(const [index,spell]of (def.defenses??[]).entries()){
  if((m.defenses[index]??0)>w.time)continue;m.defenses[index]=w.time+spell.interval;if(w.random()*100>=spell.chance)continue;
  if(spell.type==='healing'){const hp=m.hp;m.hp=Math.min(m.maxHp,hp+normal(spell.min,spell.max,w.random));if(m.hp>hp)w.emit?.('rpg-hit',{targetId:m.id,amount:m.hp-hp,element:'healing',x:m.x,y:m.y,z:m.z});}
  if(spell.type==='speed')condition(m,{kind:'speed',amount:spell.speed,until:w.time+spell.duration});
  if(spell.type==='invisible')m.invisibleUntil=w.time+spell.duration;
  if(spell.type==='outfit'){m.looktype=spell.looktype??w.species.get(spell.monster)?.looktype;m.outfitUntil=w.time+spell.duration;}
 }
 if(m.outfitUntil<=w.time){m.looktype=null;m.outfitUntil=null;}
 for(const [index,spell]of (def.summons??[]).entries()){
  if((m.summons[index]??0)>w.time)continue;m.summons[index]=w.time+spell.interval;
  const count=[...w.monsters.values()].filter(v=>v.summoned===m.id).length;if(count>=(def.maxSummons??2)||w.monsters.size>=512||w.random()*100>=spell.chance)continue;
  const child=w.species.get(spell.name);if(!child)continue;
  for(const [dx,dy]of [[1,0],[-1,0],[0,1],[0,-1]]){const p={x:m.x+dx,y:m.y+dy,z:m.z,floor:m.floor},support=w.land.support(p);if(support?.floor!==pointFloor(m)||!creatureCanStand(w,support)||!w.land.clearance({...p,z:support.z})||[...w.monsters.values()].some(v=>distance(v,p)<.7))continue;
   const id='summon:'+randomUUID();w.monsters.set(id,{id,type:spell.name,spawn:{...m.spawn,id},summoned:m.id,...p,z:support.z,floor:support.floor,hp:child.hp,maxHp:child.hp,conditions:[],attacks:{},defenses:{},target:m.target,lastActive:w.time,heading:0});break;
  }
 }
}
export function creatureTargets(w,m,spell,target){
 const p=w.point(target),dx=p.x-m.x,dy=p.y-m.y,len=Math.hypot(dx,dy)||1;
 return w.crew.filter(a=>{
  if(a.dead||a.water||w.protected(a))return false;const q=w.point(a);if(actorFloor(a,q)!==pointFloor(m)||Math.abs(q.z-m.z)>1.1)return false;
  if(w.land.ray({...m,z:m.z+.6},{...q,z:q.z+.6}))return false;
  if(spell.length){const along=((q.x-m.x)*dx+(q.y-m.y)*dy)/len,side=Math.abs((q.x-m.x)*dy-(q.y-m.y)*dx)/len;return along>=0&&along<=spell.length&&side<=.5+along*(spell.spread??0)/Math.max(1,spell.length);}
  return spell.radius?distance(q,p)<=spell.radius:a===target;
 });
}
export function creatureAttack(w,m,spell,targets){
 for(const a of targets){if(w.protected(a))continue;const c=w.character(a.id),amount=normal(spell.min??0,spell.max??0,w.random);
  const species=w.species?.get(m.type),name=(species?.name??m.name??m.type??'creature').toLowerCase(),source=species?.description??((/^[aeiou]/.test(name)?'an ':'a ')+name);
  if(spell.shootEffect)w.emit?.('rpg-projectile',{origin:{x:m.x,y:m.y,z:m.z},...w.point(a),shot:spell.shootEffect.toLowerCase()});
  if(spell.type==='manadrain'){const mana=Math.min(c.mana,amount);c.mana-=mana;if(mana)w.emit?.('rpg-hit',{actorId:a.id,source,amount:0,mana,element:'manadrain',...w.point(a)});c.combatUntil=w.epoch()+60;continue;}
  if(spell.type==='speed'){condition(c,{kind:spell.speed<0?'slow':'haste',amount:spell.speed,until:w.epoch()+spell.duration});continue;}
  if(spell.type==='outfit'){const type=spell.looktype??w.species.get(spell.monster)?.looktype;if(type)condition(c,{kind:'outfit',looktype:type,until:w.epoch()+spell.duration});continue;}
  if(spell.type==='invisible'){condition(c,{kind:'invisible',until:w.epoch()+spell.duration});continue;}
  if(spell.type==='drunk'||spell.type==='drunkness'){condition(c,{kind:'drunk',until:w.epoch()+spell.duration});continue;}
  if(spell.type==='strength'){condition(c,{kind:'strength',amount,until:w.epoch()+spell.duration});continue;}
  if(spell.type.endsWith('field')){createField(w,m,spell,w.point(a));continue;}
  if(spell.type==='poisoncondition'){condition(c,{kind:'poison',until:w.epoch()+Math.max(20,spell.duration),damage:Math.max(1,Math.ceil(amount/10))});continue;}
  w.hurt(a,amount,null,{physical:spell.type==='melee'||spell.type==='physical',checkShield:spell.type==='melee',element:spell.type==='melee'?'physical':spell.type==='poison'?'earth':spell.type,source});
 }
}
function createField(w,m,spell,p){
 const definition=w.atlas.data.fields?.[spell.type];if(!definition)return;const floor=pointFloor(m),id=floor+':'+Math.floor(p.x)+':'+Math.floor(p.y)+':'+Math.round(p.z*100);
 if(w.fields.size>=256&&!w.fields.has(id))return;w.fields.set(id,{id,floor,owner:m.id,x:Math.floor(p.x)+.5,y:Math.floor(p.y)+.5,z:p.z,type:spell.type,...definition,until:w.time+definition.duration,victims:{}});
}
export function creatureFields(w){
 for(const [id,f]of w.fields){if(f.until<=w.time){w.fields.delete(id);continue;}
  for(const a of w.crew){const p=w.point(a);if(a.dead||a.water||w.protected(a)||actorFloor(a,p)!==pointFloor(f)||Math.abs(p.z-f.z)>1||distance(p,f)>.7||(f.victims[a.id]??0)>w.time)continue;
   const first=f.victims[a.id]===undefined;f.victims[a.id]=w.time+f.interval;w.hurt(a,first?f.initial:f.damage,null,{physical:false,element:f.type==='poisonfield'?'earth':f.type.replace('field',''),field:true});
   if(f.type==='poisonfield')condition(w.character(a.id),{kind:'poison',until:w.epoch()+40,damage:5});
  }
 }
}
