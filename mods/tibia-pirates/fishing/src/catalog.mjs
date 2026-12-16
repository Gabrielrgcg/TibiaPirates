import {SPECIES,speciesById} from '../../naval/src/marine-species.mjs';
export {SPECIES,speciesById};
export const DEFAULT_FISHING_HERO_LOADOUT=Object.freeze({cardId:null,itemId:'net'});
export const GEAR = Object.freeze([
  {id:'galleon',name:'Galleon',price:3000,description:'10 hold spaces · 3 towing cleats'},
  {id:'reinforced-rope',name:'Reinforced rope',price:400,description:'1,050 maximum tension'},
  {id:'reinforced-chain',name:'Reinforced chain',price:900,description:'2,600 maximum tension'},
  {id:'strong-winch',name:'Geared winch',price:600,description:'2,000 pulling force'},
  {id:'net-reinforced',name:'Reinforced nets',price:400,description:'1,200 capture power · ten throws per voyage'},
  {id:'net-superior',name:'Superior nets',price:900,description:'3,000 capture power · ten throws per voyage'},
]);
export const DEFAULT_LOADOUT = Object.freeze({classId:'caravel',port:'rope',starboard:'chain',winch:'standard',rigStock:Object.freeze({rope:4,chain:2})});
export function validateLoadout(value={},owned=[]){
  const result={...DEFAULT_LOADOUT,...value};
  const stock=result.rigStock;if(!stock||!Number.isInteger(stock.rope)||!Number.isInteger(stock.chain)||stock.rope<0||stock.chain<0||stock.rope+stock.chain!==6)throw Error('Choose exactly six rope and chain spools.');result.rigStock={rope:stock.rope,chain:stock.chain};
  if(!['wooden-boat','caravel','galleon'].includes(result.classId)||result.classId==='galleon'&&!owned.includes('galleon'))throw Error('That boat is not owned.');
  for(const side of ['port','starboard'])if(!['rope','chain','reinforced-rope','reinforced-chain'].includes(result[side])||result[side].startsWith('reinforced')&&!owned.includes(result[side]))throw Error('That cable is not owned.');
  if(!['standard','strong-winch'].includes(result.winch)||result.winch==='strong-winch'&&!owned.includes(result.winch))throw Error('That winch is not owned.');
  return Object.fromEntries(Object.keys(DEFAULT_LOADOUT).map(k=>[k,result[k]]));
}
export function catchValue(creature){
  const s=speciesById(creature.speciesId??creature.id); if(!s||creature.hp<=0)return 0;
  return Math.round((40+.12*s.maxHp+.08*s.maxStamina+.05*s.maxForce)*(.5+.5*Math.min(1,creature.hp/s.maxHp))*(s.mythic?3:1));
}
