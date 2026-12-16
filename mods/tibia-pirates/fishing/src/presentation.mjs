import {SPECIES} from './catalog.mjs';

export function collectionSpecies(collection=[],{all=false,search='',descending=false}={}){
 const counts=new Map(collection.map(c=>[c.speciesId,c.count]));
 const query=search.trim().toLocaleLowerCase();
 return SPECIES.filter(s=>(all||counts.has(s.id))&&s.name.toLocaleLowerCase().includes(query))
  .map(s=>({...s,count:counts.get(s.id)??0}))
  .sort((a,b)=>(descending?b.length-a.length:a.length-b.length)||a.name.localeCompare(b.name));
}
export function captureAdvice(species,forcePrototype=species.forcePrototype===true){
 if(species.length<=3)return 'A net can capture this creature at full health and stamina.';
 if(species.length<=5)return 'Attach a harpoon, bring it alongside and throw your net.';
 if(forcePrototype)return 'Harpoon and share the load through cleats. Exhaust to 25% stamina; injury cannot replace fatigue. Guide it into the stern net, haul slowly and tow it to harbor before the deadline.';
 return 'Harpoon first. Reduce stamina to 25% or health to 30%, trap it in the deployed stern net, then haul to within 3 m of the rail below 1.5 m/s. Either stern rope snapping releases it. Keep the tow attached until return.';
}
export function rewardPresentation(state,training=false){
 if(training)return {status:'training',chests:[],coins:0};
 if(!state.result||state.cancelled||['sunk','cancelled'].includes(state.result.reason))return {status:'empty',chests:[],coins:0};
 if(!state.result.personal)return {status:'pending',chests:[],coins:0};
 return {status:state.result.personal.chests.length?'ready':'empty',...state.result.personal};
}
