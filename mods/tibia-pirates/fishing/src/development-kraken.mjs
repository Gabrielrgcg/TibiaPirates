import {speciesById} from './catalog.mjs';
import {initialDepth,stepVertical,depthProfile} from './creature-depth.mjs';
/** Existing loopback-only development endpoint calls this; ordinary clients cannot select encounter phases. */
export function setupKrakenReview(world,stage){
 const allowed=['opening','linked','warning','grabs','rescue','throw-ship','throw-sea','hidden','darkening','tentacles','emerging','revealed','retreat','return'];
 if(!allowed.includes(stage)||world.phase!=='live')throw Error('Choose a review stage during a live local voyage.');
 const ship=world.ships[0];
 if(stage==='rescue'){
  const actor=world.crew.find(a=>!a.bot&&a.krakenMotion?.kind==='carried'),arm=actor&&world.krakens.heldPlayer(actor.id,world.time);
  if(!arm)throw Error('Prepare a carried player before testing rescue.');
  for(let i=0;i<3;i++)world.hitTentacle(arm.id);world.stepEncounters(0);return;
 }
 if(stage==='retreat'||stage==='return'){
  const encounter=[...world.krakens.values()].find(e=>e.phase!=='hidden'&&e.phase!=='ended');if(!encounter)throw Error('Start the tentacle review first.');
  if(stage==='retreat'&&encounter.arms[0]?.hp>0)for(let i=0;i<3;i++)world.hitTentacle(encounter.arms[0].id);
  ship.x=encounter.anchor.x+(stage==='retreat'?100:0);ship.y=encounter.anchor.y;ship.vx=ship.vy=ship.throttle=0;world.stepEncounters(0);return;
 }
 const c=world.creatures.find(c=>c.speciesId==='sea-kraken')??world.spawnCreature(speciesById('sea-kraken'));
 if(stage==='opening'||['hidden','darkening','tentacles','emerging','revealed'].includes(stage))world.krakens.linked=false;
 if(stage==='linked')world.krakens.linked=true;
 for(const key of ['riggedKraken','bodyLength','bodyWidth'])delete c[key];
 world.cables=world.cables.filter(line=>line.targetId!==c.id);
 Object.assign(c,{x:ship.x+(world.krakens.linked?14:stage==='hidden'?45:28),y:ship.y,heading:Math.PI,courseHeading:Math.PI,nextCourseAt:world.time+120,
  vx:0,vy:0,z:world.krakens.linked?depthProfile(speciesById(c.speciesId)).surface:initialDepth(speciesById(c.speciesId)),vz:0,turnRate:0,hp:c.maxHp,stamina:c.maxStamina,state:'roaming',attackAt:null,claimedBy:null});
 Object.assign(ship,{hp:ship.maxHp,supplies:100,vx:0,vy:0,turnRate:0,heading:0,throttle:0});
 world.orders={};world.krakenPlayers.records.clear();for(const a of world.crew){a.krakenMotion=null;world.releaseActor(a);world.respawnActor(a);a.input={};}
 if(ship.components){for(const part of ship.components){part.hp=part.maxHp;part.destroyed=false;part.emergencyProgress=0;}ship.damageRevision++;}
 world.krakens.delete(c.id);world.krakens.add(c);world.stepEncounters(0);
 const interaction=['warning','grabs','throw-ship','throw-sea'].includes(stage);
 if(interaction){
  const actor=world.crew.find(a=>!a.bot),limit=world.time+45;let arm;
  while(world.time<limit){world.time+=1/30;world.stepEncounters(1/30);arm=world.krakens.heldPlayer(actor.id,world.time);if(stage==='warning'?world.krakens.exposedArms().some(a=>a.state==='warning'):arm)break;}
  if(stage.startsWith('throw-')){
   if(!arm)throw Error('No reachable player grab in this fixture.');arm.forceThrowMode=stage.slice(6);
   while(world.time<arm.whipAt+.25){world.time+=1/30;world.stepEncounters(1/30);}
  }
  return;
 }
 if(world.krakens.linked)return;
 if(stage==='hidden')return;
 if(stage==='darkening'){world.time+=2;world.stepEncounters(2);return;}
 world.time+=4;world.stepEncounters(4);world.time+=1;world.stepEncounters(1);
 if(stage==='tentacles'||stage==='opening')return;
 const encounter=world.krakens.get(c.id);for(const arm of encounter.arms)for(let i=0;i<3;i++)world.hitTentacle(arm.id);
 const advance=stage==='emerging'?1:2.05;world.time+=advance;stepVertical(c,speciesById(c.speciesId),world.time,0,encounter);world.stepEncounters(advance);
}
