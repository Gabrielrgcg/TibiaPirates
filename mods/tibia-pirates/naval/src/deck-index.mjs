import {hullStructure} from './hull-structure.mjs';
import {shipClass,layoutDeckIndex} from './ship-classes.mjs';

const presets=new Map();
/** Stable authored order also breaks ties in standing-point searches. */
export function deckCells(ship){
 if(ship?.layout?.version!==2){
  const c=shipClass(ship),key=`${c.id}:${c.length}:${c.beam}:${c.family}`;
  if(!presets.has(key)){if(presets.size>=32)presets.delete(presets.keys().next().value);presets.set(key,hullStructure(ship).filter(p=>p.kind==='deck'));}
  return presets.get(key);
 }
 return layoutDeckIndex(ship).cells;
}
