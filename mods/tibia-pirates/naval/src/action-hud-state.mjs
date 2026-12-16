import {shipObjects} from './naval-core.mjs';
import {interactionTarget} from './interaction.mjs';
import {allWeapons} from './weapon-profile.mjs';
import {repairSites} from './repair-targets.mjs';
import {hammerRepairSites} from './repair-hammer.mjs';
import {DECK_DAMAGE} from './deck-damage.mjs';
import {NATURE_CALL} from './nature-call.mjs';
import {equippedUtility} from './hero-loadout.mjs';
import {heroById} from './heroes.mjs';
import {ANCHOR_RETRIEVAL_SECONDS} from '../vendor/tibiacraft/ship-anchors.mjs';

const clamp=n=>Number.isFinite(n)?Math.max(0,Math.min(1,n)):0;
const panel=(title,status,detail,progress=null,value='')=>({title,status,detail,progress:progress===null?null:clamp(progress),value});
function interaction(state,ship,actor,slot){
 if(actor.returned)return panel('Safe in harbor','Haul banked',state.phase==='finished'?'Your voyage is complete':'Waiting for the other crews to return');
 if(actor.dead)return panel(actor.water?'Overboard':actor.terrainSupport?'Fallen ashore':'Fallen on deck',state.phase==='aftermath'?'Ship lost':'Respawning',actor.respawnIn>0&&state.phase!=='aftermath'?`Returning in ${Math.ceil(actor.respawnIn)}s`:'Your crew remains at sea');
 if(actor.restrained)return panel('Caught in a net','Restrained','Your body still moves with impacts and gravity',null,Math.max(0,actor.restrained.until-state.time).toFixed(1)+'s');
 if(actor.sharkForm)return panel('Shark Form','Swimming','WASD to swim · E beside a reachable deck to reboard');
 if(actor.flight)return panel('Airborne',actor.flight.vz>0?'Rising':'Descending','WASD steers · Click attacks · 1 hero skill · 2 card · 3 utility');
 if(actor.krakenMotion||actor.krakenGrab)return panel('Kraken grip','Carried','Wait for rescue or landing');
 if(actor.knockdown)return panel('Knocked down','Recovering','Your pirate will stand when the force settles');
 if(!actor.terrainSupport&&ship.phase!=='sailing'||state.phase!=='live')return panel('Voyage','Ship lost','Your crew remains at sea');
 if(actor.terrainSupport&&actor.landError)return panel('Ground unavailable','Movement blocked',actor.landError+' Reconnect after the export is available.');
 if(actor.terrainSupport)return panel(actor.nearbyDoor?.startsWith('passage:')?'Passage':actor.nearbyDoor?'Door':'Ashore',actor.landLoading?'Loading ground':actor.landRouting?'Finding route':actor.moving?actor.running?'Running':'Walking':'On foot',state.time-(actor.landNoticeAt??-10)<3?actor.landNotice:actor.nearbyDoor?.startsWith('passage:')?'E climbs or descends here':actor.nearbyDoor?'E opens or closes this door':actor.nearbyBoundary?'This passage is blocked':'WASD walk · Shift run · Space jump · Shift-click routes in P45');
 const supplies=`${Math.floor(ship.supplies)} supplies`;
 if(slot===3&&equippedUtility(actor)==='hammer'&&!actor.stationId&&!actor.extraction){
  const sites=hammerRepairSites(actor,ship,repairSites(ship),state.crew);
  sites.sort((a,b)=>a.progress-b.progress||a.id.localeCompare(b.id));const target=sites[0];
  if(!target)return panel('Repair hammer','Ready to repair',`Aim at damaged parts within 2.5 m · Left click to repair · ${supplies}`);
  return panel(target.label,ship.supplies<=0?'Out of supplies':actor.hammer?'Repairing':'Hammer equipped',`Left click to repair · ${sites.length>1?sites.length+' parts in reach · ':''}${supplies}`,target.progress,Math.round(target.progress*100)+'%');
 }
 if(actor.extraction)return panel('Enemy harpoon','Removing harpoon','Hold E · stay beside the harpoon',actor.extraction.progress/DECK_DAMAGE.extractionSeconds,Math.max(0,DECK_DAMAGE.extractionSeconds-actor.extraction.progress).toFixed(1)+'s');
 if(!actor.stationId&&actor.handheld&&slot!==3){const remaining=Math.max(0,actor.handheld.readyAt-state.time),pistol=actor.handheld.kind==='pistol';return panel(pistol?'Pistol':'Melee weapon',remaining>0?pistol?'Reloading':'Recovering':'Ready',pistol?'Click to fire · Enemy crew only':'Click to attack · Enemy crew only',remaining>0?1-remaining/(pistol?3:.8):1,remaining>0?remaining.toFixed(1)+'s':'Ready');}
 const objects=shipObjects(ship),target=interactionTarget(actor,ship,state,objects),station=objects.find(o=>o.id===actor.stationId),weapon=allWeapons(ship).find(w=>w.id===actor.stationId);
 if(weapon){
  const tether=state.tethers?.find(t=>t.team===ship.team&&t.weaponId===weapon.id)||state.cables?.find(t=>t.shipId===ship.id&&t.weaponId===weapon.id&&!t.tow);
  if(tether)return panel(station.label,'Line attached',state.forcePrototype?'Click haul · Q pay out · hold R 2s to cleat · X cut':'Hold click to reel · Q pays out · X cuts the line',actor.rigTransfer?actor.rigTransfer/2:undefined,actor.rigTransfer?actor.rigTransfer.toFixed(1)+' / 2s':undefined);
  if(state.forcePrototype&&weapon.pendingSpool)return panel(station.label,'Line in flight','Wait for the harpoon to land before another shot');
  if(weapon.loaded)return panel(station.label,'Loaded · Ready','Aim · Click to fire · E to leave',1,'Ready');
  return panel(station.label,weapon.reloading?'Reloading':weapon.reloadProgress>0?'Reload paused':'Empty',weapon.reloading?'Stay at the weapon · moving cancels reload':'E / Click to reload',weapon.reloadProgress,Math.max(0,weapon.cooldown).toFixed(1)+'s');
 }
 if(station){
  if(station.kind==='fishing-cleat'){const line=state.cables?.find(t=>t.shipId===ship.id&&t.weaponId===station.id);return panel(station.label,line?Math.round(line.tension/line.breakingForce*100)+'% tension':'Empty cleat',line?'Click haul · Q pay out · X cut · hold R to retrieve within 3 m':'Use R at an attached launcher to transfer a line',line?line.tension/line.breakingForce:0,line?.length.toFixed(1)+' m');}
  if(station.kind==='stern-net'&&ship.sternNet){
   const n=ship.sternNet;
   if(n.phase==='broken')return panel('Stern net · Rope broken','Recovering empty rig','Hold R for 8 seconds · E leaves',n.recovery/8,Math.max(0,8-n.recovery).toFixed(1)+'s');
   if(n.phase==='stowed')return panel('Stern net','Stowed','R deploys · E leaves');
   const ratios=n.ropes.map(r=>r.tension/r.breakingForce);
   return panel(n.targetId?'Stern net · Catch trapped':'Stern net · Deployed',`Port ${Math.round(ratios[0]*100)}% · Starboard ${Math.round(ratios[1]*100)}%`,'Click haul · Q pay out · X cut · R stow empty · E leave',Math.max(...ratios),n.distance.toFixed(1)+' m aft');
  }
  if(station.kind==='anchor'){
   const anchor=state.anchors?.find(a=>a.shipId===ship.id&&a.partId===station.id);
   if(anchor?.phase==='raising')return panel(station.label,'Raising anchor','Stay at the windlass',anchor.retrieval/ANCHOR_RETRIEVAL_SECONDS,Math.max(0,ANCHOR_RETRIEVAL_SECONDS-anchor.retrieval).toFixed(1)+'s');
   return panel(station.label,anchor?.phase??'Stowed','Click to lower / raise · X cuts · E leaves');
  }
  const hints={helm:'↑/↓ throttle · ←/→ steer · E to leave',rigging:'↑/↓ sail area · ←/→ trim · Click auto-trims',oar:'Hold E to row · Release E to stop',lookout:'E to descend from the crow’s nest'};
  return panel(station.label,'Operating',hints[station.kind]??'E to leave the station');
 }
 if(target?.busy)return panel(target.label,'In use',`${target.occupant?.name??'Another crew member'} is operating this object`);
 if(target)return panel(target.label,'In reach',target.kind==='extraction'?'Hold E to remove the harpoon':target.kind==='oar'?'Hold E to row · Release E to stop':'E to use · click the object to approach');
 return panel('On deck',actor.moving?'Moving':'On foot','WASD to move · E near an object · 1 skill · 2 card · 3 utility');
}
/** Presentation of authoritative work and cooldowns; this never advances a timer or changes game state. */
export function actionHudState(state,ship,actor,slot){
 const supported=Boolean(actor.natureCall)&&state.mode!=='fishing',remaining=Math.max(0,(actor.natureCall?.readyAt??0)-state.time);
 const unavailable=actor.dead||actor.knockdown||actor.water||actor.krakenMotion||actor.krakenGrab||state.phase!=='live'||ship.phase!=='sailing'||Boolean(ship.refit)||state.campaign&&state.campaign.phase!=='combat';
 const active=state.creatures?.some(c=>c.summon?.ownerId===actor.id),canCast=supported&&!unavailable&&!active&&remaining===0;
 return {hero:heroById(actor.heroId).name,health:clamp(actor.hp/actor.maxHp),healthLabel:`${Math.max(0,Math.ceil(actor.hp))} / ${actor.maxHp} HP`,interaction:interaction(state,ship,actor,slot),
  ultimate:{supported,duration:NATURE_CALL.duration,remaining,fraction:clamp(remaining/NATURE_CALL.cooldown),canCast,label:!supported?'Naval only':remaining>0?String(Math.ceil(remaining)):unavailable?'Unavailable':active?'Active':'Ready'}};
}
