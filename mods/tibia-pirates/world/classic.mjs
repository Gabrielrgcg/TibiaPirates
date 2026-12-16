import {readFile} from 'node:fs/promises';
import {LuaFactory} from 'wasmoon';
import {SKILL_NAMES,WORLD_BALANCE} from './balance.mjs';

export const EQUIPMENT_SLOTS=['head','necklace','backpack','armor','right','left','legs','feet','ring','ammo'];
/** Execute Camp's tested penalty module; the MMO changes only where the lost items go. */
export async function createClassicRules(){
 const lua=await new LuaFactory().createEngine();let random=Math.random;
 lua.global.set('worldRoll',()=>1+Math.floor(random()*10000));
 for(const name of ['json','fixed','penalty']){const source=await readFile(new URL('../../../server/data-overlay/lib/tibiaweb/'+name+'.lua',import.meta.url),'utf8');await lua.doString(`package.preload['tibiaweb.${name}']=function()\n${source}\nend`);}
 await lua.doString(`local json=require('tibiaweb.json');local penalty=require('tibiaweb.penalty')
 function worldPenalty(raw)
  local p=json.decode(raw)
  for _,key in ipairs({'skills','skillMultipliers','equipment'}) do local t={};for k,v in pairs(p[key]) do t[tonumber(k)]=v end;p[key]=t end
  local result=penalty.compute(p,{int=function() return worldRoll() end},{blessingsEnabled=true})
  local skills={};for k,v in pairs(result.skillLoss) do skills[tostring(k)]=v end;result.skillLoss=skills
  result.slotRolls=nil
  return json.encode(result)
 end`);
 const invoke=lua.global.get('worldPenalty');
 return {penalty(c,catalogue,rng=Math.random){random=rng;const skills={},skillMultipliers={},equipment={};
  SKILL_NAMES.forEach((name,i)=>{skills[i]=c.skills[name];skillMultipliers[i]=WORLD_BALANCE.skillMultipliers[name];});
  for(const i of c.items.filter(i=>i.slot)){const slot=EQUIPMENT_SLOTS.indexOf(i.slot)+1;if(slot)equipment[slot]={itemId:i.type,isContainer:Boolean(catalogue.get(i.type).container)};}
  return JSON.parse(invoke(JSON.stringify({level:c.level,experience:c.experience,vocationId:0,promoted:false,blessings:c.blessings,magLevel:c.magicLevel,manaSpent:c.manaSpent,manaMultiplier:WORLD_BALANCE.magicMultiplier,skills,skillMultipliers,equipment})));
 },close(){lua.global.close();}};
}
