import {readFileSync} from 'node:fs';
import {parseSpells} from '../native-data.mjs';
import {extractSpellFormula,isDamageSpell} from '../combat.mjs';

export function combatSpells(data){
 const read=path=>readFileSync(new URL(path,data),'utf8');
 const spells=parseSpells(read('spells/spells.xml'));
 for(const spell of spells){
  const script=read('spells/scripts/'+spell.script);
  spell.formula=extractSpellFormula(script);
  if((isDamageSpell(spell)||spell.kind==='heal')&&!spell.formula)throw Error('Missing native spell formula for '+spell.name);
  const shot=/COMBAT_PARAM_DISTANCEEFFECT,\s*CONST_ANI_(\w+)/.exec(script);
  if(shot)spell.shot=shot[1].toLowerCase();
  const impact=/COMBAT_PARAM_EFFECT,\s*CONST_ME_(\w+)/.exec(script);
  if(impact)spell.effect=impact[1].toLowerCase().replaceAll('_','');
 }
 return spells;
}

export function addRuneStats(items,spells){
 const runes=new Map(spells.filter(s=>s.item).map(s=>[s.item,s]));
 return items.map(item=>{
  const rune=runes.get(item.id);
  return rune?{...item,useWith:true,runeCharges:rune.charges,level:rune.level,magicLevel:rune.magicLevel}:item;
 });
}
