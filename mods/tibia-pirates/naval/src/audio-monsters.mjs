import {isMetalBreak} from './audio-materials.mjs';
const STATE_OWNED=new Set(['leviathan.call','leviathan.coil','rigging.trim']);

// Recorded vocal state is observed once; old-host journal duplicates must not start loops or repeat introductions.
export function normalizeWorldCue(event,state){
 if(STATE_OWNED.has(event.cue))return null;
 if(event.cue==='impact.metal'&&(state.events??[]).some(e=>e.type==='component-break'&&isMetalBreak(e)&&e.time===event.time&&e.x===event.position?.x&&e.y===event.position?.y))return {...event,cue:'impact.metal-break'};
 if(!['kraken.emerge','kraken.arm','kraken.grip'].includes(event.cue))return event;
 if(state.creatures?.some(c=>c.id===event.sourceId&&c.speciesId==='sea-kraken'))return event;
 const encounters=state.encounters??[];
 let encounter=encounters.find(e=>e.id===event.encounterId||e.creatureId===event.sourceId||e.arms?.some(a=>a.id===event.armId||a.id===event.sourceId));
 if(!encounter&&event.position){let nearest=16;for(const e of encounters)for(const arm of e.arms??[]){const point=arm.tip??arm,d=(point.x-event.position.x)**2+(point.y-event.position.y)**2;if(d<nearest){nearest=d;encounter=e;}}}
 return {...event,sourceId:encounter?.creatureId??'kraken-vocals'};
}

export class MonsterAudioState{
 constructor(){this.reset();}
 reset(){this.records=new Map();this.initialized=false;}
 update(state,{baseline=false}={}){
  const entering=baseline||!this.initialized;this.initialized=true;const next=new Map(),events=[];
  for(const creature of state.creatures??[]){
   if(!['sea-leviathan','sea-kraken'].includes(creature.speciesId)||['cargo','secured','lost'].includes(creature.state))continue;
   const old=this.records.get(creature.id),visible=creature.speciesId!=='sea-kraken'||creature.krakenRevealed===true,dead=creature.hp<=0||creature.state==='dead',phase=creature.breach?.phase??null;
   const record={hp:creature.hp,maxHp:Math.max(old?.maxHp??0,creature.maxHp??creature.hp??0),visible,phase,introduced:old?.introduced??false,debt:old?.debt??0,painAt:old?.painAt??-Infinity};
   next.set(creature.id,record);if(entering||!visible)continue;
   const emit=cue=>events.push({cue,sourceId:creature.id,position:{x:creature.x,y:creature.y,z:creature.z??0}});
   if(!dead&&(!old||!old.visible)){emit(creature.speciesId==='sea-kraken'?'kraken.emerge':'leviathan.call');record.introduced=true;}
   if(creature.speciesId!=='sea-leviathan'||!old)continue;
   if(dead){if(old.hp>0)emit('leviathan.death');continue;}
   if(phase==='warning'&&old.phase!=='warning'){emit(record.introduced?'leviathan.coil':'leviathan.call');record.introduced=true;}
   const damage=Math.max(0,old.hp-creature.hp);record.debt+=damage;
   if(damage>0&&record.debt>=Math.max(35,record.maxHp*.05)&&state.time-record.painAt>=4){emit('leviathan.pain');record.painAt=state.time;record.debt=0;}
  }
  this.records=new Map([...next].slice(-64));return events;
 }
}
