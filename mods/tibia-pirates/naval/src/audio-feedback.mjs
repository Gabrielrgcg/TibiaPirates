export const COLLISION_AUDIO=Object.freeze({minimumEnergy:8,fullEnergy:800,quietGap:.35,retrigger:.6,escalation:2.5,maxContacts:256});
export function impactGain(energy){
 if(!Number.isFinite(energy)||energy<=COLLISION_AUDIO.minimumEnergy)return 0;
 return Math.min(1,Math.sqrt((energy-COLLISION_AUDIO.minimumEnergy)/(COLLISION_AUDIO.fullEnergy-COLLISION_AUDIO.minimumEnergy)));
}
function contactId(hit){
 if(hit.shipId&&hit.islandId)return JSON.stringify(['terrain',hit.shipId,hit.islandId]);
 if(hit.shipA&&hit.shipB)return JSON.stringify(['ships',...[hit.shipA,hit.shipB].sort()]);
 return null;
}
/** Group physical substeps into impacts; this never changes collision damage or movement. */
export class CollisionAudio{
 constructor(){this.reset();}
 reset(){this.contacts=new Map();this.time=-Infinity;}
 accept(hit,time){
  if(!Number.isFinite(time))return null;
  if(time<this.time)this.reset();this.time=time;
  const key=contactId(hit);if(!key)return null;
  const previous=this.contacts.get(key),fresh=!previous||time-previous.contactAt>COLLISION_AUDIO.quietGap;
  const peak=fresh?0:previous.peak,last=previous?.playedAt??-Infinity,volume=impactGain(hit.energyLost);
  const audible=volume>0&&time-last>=COLLISION_AUDIO.retrigger&&(fresh||last===-Infinity||hit.energyLost>peak*COLLISION_AUDIO.escalation);
  this.contacts.delete(key);this.contacts.set(key,{contactAt:time,playedAt:audible?time:last,peak:Math.max(peak,Number.isFinite(hit.energyLost)?hit.energyLost:0)});
  if(this.contacts.size>COLLISION_AUDIO.maxContacts)this.contacts.delete(this.contacts.keys().next().value);
  return audible?{sourceId:key,impactGain:volume}:null;
 }
}
/** Older running hosts publish energy in gameplay events; keep their active voyages fixable by refresh. */
export function collisionPlayback(event,gameEvents,contacts){
 if(event.cue!=='hull.collision'&&event.cue!=='hull.scrape')return {volume:1,sourceId:event.sourceId??event.actorId};
 if(Number.isFinite(event.impactGain)&&event.impactGain>0&&event.sourceId)return {volume:Math.min(1,event.impactGain),sourceId:event.sourceId};
 const hit=(gameEvents??[]).findLast(hit=>['collision','terrain-collision'].includes(hit.type)&&hit.time===event.time&&hit.x===event.position?.x&&hit.y===event.position?.y);
 if(!hit)return null;
 const sound=contacts.accept(hit,event.time);return sound?{volume:sound.impactGain,sourceId:sound.sourceId}:null;
}
const PORT_PHASES=new Set(['intro','reward','defeat','complete']);
export function gameplayScene(state){
 if(!state)return false;
 return state.campaign?!PORT_PHASES.has(state.campaign.phase):['live','aftermath'].includes(state.phase);
}
export const worldAudioEnabled=state=>gameplayScene(state)&&state.campaign?.phase!=='paused';
export const menuSoundsEnabled=(state,escapeMenuOpen)=>!gameplayScene(state)||escapeMenuOpen===true;
