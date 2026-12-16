import {readFile} from 'node:fs/promises';
import {parseItemsXml} from '../../../../tools/otbm-slice/src/itemsxml.ts';
import {itemCombatAttributes,parseWeapons,xmlTree} from '../native-data.mjs';
import {combatSpells,addRuneStats} from './combat-spells.mjs';

export async function upgradeCombatCatalogue(catalogue){
 const data=new URL('../../../../third_party/tfs/data/',import.meta.url);
 const read=(path,encoding='utf8')=>readFile(new URL(path,data),encoding);
 const [xml,weaponsXml,index]=await Promise.all([read('items/items.xml','latin1'),read('weapons/weapons.xml'),read('monster/monsters.xml')]);
 const definitions=parseItemsXml(xml),weapons=parseWeapons(weaponsXml);
 const items=catalogue.items.map(item=>{
  const source=definitions.get(item.id);
  return source?{...item,...itemCombatAttributes(source),...weapons.get(item.id)}:item;
 });
 const paths=new Map(xmlTree(index).children.map(n=>[n.attrs.name.toLowerCase(),n.attrs.file]));
 // Spawn XML indexes some creatures by an older name (Beholder -> Bonelord).
 const kinds=new Set(catalogue.spawns.map(s=>s.type));
 for(const m of catalogue.monsters)for(const summon of m.summons??[])kinds.add(summon.name);
 const metadata=new Map();
 await Promise.all([...kinds].map(async id=>{
  const path=paths.get(id);if(!path)return;
  const {attrs}=xmlTree(await read('monster/'+path));
  const record={id,race:attrs.race,description:attrs.nameDescription};
  metadata.set(id,record);metadata.set(attrs.name.toLowerCase(),record);
 }));
 const monsters=catalogue.monsters.map(m=>{
  if(m.id==='squidgy slime')return {...m,race:metadata.get('slime')?.race,description:'a squidgy slime'};
  return {...m,...metadata.get(m.id)};
 });
 const spells=combatSpells(data);
 return {...catalogue,combatRevision:1,items:addRuneStats(items,spells),monsters,spells};
}
