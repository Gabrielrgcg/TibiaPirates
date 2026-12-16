import {CUES} from './audio-catalog.mjs';
import {CueReceiver,clamp,terrainAudioBlockers} from './audio-policy.mjs';
import {actorPoint,deckPoint} from './audio-journal.mjs';
import {getAudioEngine} from './audio-engine.mjs';
import {playGameplaySound} from './audio-gameplay.mjs';
import {WorldSoundState} from './audio-world.mjs';
import {normalizeWorldCue} from './audio-monsters.mjs';
import {bindAudioControls,mountAudioSettings,escapeAudioMenuOpen} from './audio-controls.mjs';
import {CollisionAudio,collisionPlayback,gameplayScene,menuSoundsEnabled,worldAudioEnabled} from './audio-feedback.mjs';

let serial=0;
export function mountGameAudio({root,base,actorId=()=>null,renderer=()=>null,release=()=>{}}={}){
 const engine=getAudioEngine();engine.registerBank(base,CUES);const owner='voyage-'+ ++serial,receiver=new CueReceiver(),loops=new Map(),pending=new Set();
 const collisions=new CollisionAudio(),worldSounds=new WorldSoundState();
 const allowMenu=()=>menuSoundsEnabled(state,escapeAudioMenuOpen(root));
 const controls=bindAudioControls(root,engine,{allow:allowMenu}),settings=mountAudioSettings(root,engine,{release});
 let state,disposed=false,online=null,paused=false,worldActive=false,lastHidden=globalThis.document?.hidden,frameAt=-Infinity,priorTension=0,lastChart,oldPhase,previousRemaining,career,blockers=[],desiredLoops=new Map(),passIds=new Set();
 const hidden=()=>{receiver.reset();worldSounds.reset();for(const loop of loops.values())engine.stop(loop);loops.clear();};
 document.addEventListener('visibilitychange',hidden);
 const escape=event=>{
  if(event.key!=='Escape'||event.repeat||disposed||!root.isConnected||root.hidden||!gameplayScene(state)||root.querySelector('.pirates-hud')||root.querySelector('.naval-view-settings')||!root.querySelector('.pirates-menu button')||document.querySelector('dialog[open]'))return;
  event.preventDefault();event.stopImmediatePropagation();settings.show({escape:true});
 };
 document.addEventListener('keydown',escape,true);
 function play(cue,options={}){if(cue.startsWith('ui.')&&!allowMenu())return Promise.resolve(false);const playback={owner,...options};return gameplayScene(state)?playGameplaySound(engine,cue,playback):engine.play(cue,playback);}
 function receive(next,extra={}){
  if(disposed)return;const previous=state;state=next;blockers=terrainAudioBlockers(state);const actor=state.crew?.find(a=>a.id===actorId());
  const active=worldAudioEnabled(state);
  if(worldActive!==active){engine.stopOwner(owner);controls.stop?.();loops.clear();desiredLoops.clear();worldSounds.reset();}
  worldActive=active;
  if(extra.career&&career){
   if(extra.career.coins>career.coins)void play('ui.reward');
   if(Object.keys(extra.career.discoveries??{}).some(id=>!career.discoveries?.[id]))void play('ui.unlock');
   if(Object.entries(extra.career.records??{}).some(([id,value])=>value>(career.records?.[id]??0)))void play('ui.record');
  }
  career=extra.career??career;
  if(previous?.campaign?.profile&&state.campaign?.profile){if(state.campaign.profile.gold>previous.campaign.profile.gold)void play('ui.reward');if(state.campaign.profile.achievements?.length>previous.campaign.profile.achievements?.length)void play('ui.unlock');}
  const nextPaused=state.campaign?.phase==='paused';
  if(paused!==nextPaused){paused=nextPaused;engine.stopOwner(owner);loops.clear();worldSounds.reset();receiver.reset();void play('ui.pause');}
  const phase=state.campaign?.phase??state.phase;
  if(oldPhase&&phase!==oldPhase){const cue=({cinematic:'moment.boss','boss-defeat':'moment.boss',boarding:'ui.board'})[phase];if(cue)void play(cue);}
  oldPhase=phase;
  const events=receiver.receive(state.audio,state.time);
  if(paused||document.hidden)return;
  const remaining=state.remaining??Math.max(0,(state.duration??0)-state.time);
  if(state.phase==='live'&&previousRemaining>60&&remaining<=60)void play('warning.timer');
  if(state.phase==='live'&&remaining>0&&remaining<=10&&Math.floor(previousRemaining)>Math.floor(remaining))void play('ui.countdown');
  previousRemaining=remaining;
  // Refresh the player's location before testing newly received events against their hearing radius.
  const ship=state.ships?.find(s=>s.team===actor?.team),position=actor&&actorPoint(actor,ship);
  if(position)engine.listener=position;
  for(const incoming of events){
   const event=normalizeWorldCue(incoming,state);if(!event)continue;
   let cue=event.cue;
   if(CUES[cue]?.radius&&!worldActive&&state.campaign?.phase==='intro')continue;
   if(['crew.death','crew.respawn','ui.equip'].includes(cue)&&event.actorId&&event.actorId!==actor?.id)continue;
   if(cue.startsWith('warning.')&&event.team&&event.team!==actor?.team)continue;
   if(cue==='moment.victory'&&event.winner&&event.winner!==actor?.team)cue='moment.defeat';
   if(cue==='moment.results'&&event.reason==='sunk')cue='moment.defeat';
   const impact=collisionPlayback(event,state.events,collisions);if(!impact)continue;
   void play(cue,{position:event.position,...impact});
  }
 }
 function connection(up){
  if(disposed||up===online)return;const previous=online;
  online=up;
  if(!up){receiver.reset();worldSounds.reset();engine.stopOwner(owner);loops.clear();}
  if(previous!==null)void play(up?'ui.reconnect':'ui.disconnect');
 }
 function reconcile(wanted){
  desiredLoops=wanted;
  for(const [key,voice]of loops)if(!wanted.has(key)||wanted.get(key).cue!==voice.id||voice.stopping){engine.stop(voice);loops.delete(key);}
  for(const [key,definition]of wanted){
   const current=loops.get(key);if(current){current.volume=definition.volume??1;current.position=definition.position??null;continue;}
   if(pending.has(key))continue;pending.add(key);
   void play(definition.cue,{...definition,loop:true}).then(voice=>{pending.delete(key);if(!voice)return;if(disposed||paused||desiredLoops.get(key)?.cue!==voice.id){engine.stop(voice);return;}loops.set(key,voice);});
  }
 }
 function frame(now){
  if(disposed||!state)return;
  if(lastHidden!==document.hidden){lastHidden=document.hidden;receiver.reset();}
  const view=renderer(),actor=state.crew?.find(a=>a.id===actorId()),ship=(view?.viewShips??state.ships)?.find(s=>s.team===actor?.team);
  if(!actor||!ship)return;
  const position=view?.audioPose?.position??actorPoint(actor,ship);if(!position)return;
  const sources=new Map((view?.viewShips??state.ships).map(s=>[s.id,s]));
  for(const creature of view?.viewCreatures??state.creatures??[])sources.set(creature.id,creature);
  const menu=!!root.querySelector('dialog[open]')||!!root.closest('.arcade-menu-open');
  engine.update({position,yaw:view?.audioPose?.yaw??0,pitch:view?.audioPose?.pitch??0,islands:blockers,sources,paused,menu});
  if(now-frameAt<100)return;frameAt=now;
  if(document.hidden||paused||online===false||!worldAudioEnabled(state)){worldSounds.reset();reconcile(new Map());return;}
  const physical=worldSounds.update(state,{ships:view?.viewShips??state.ships,crew:view?.viewCrew??state.crew,seaHeight:point=>view?.seaLevelAt?.(point)??0});
  for(const event of physical.events)void play(event.cue,event);
  const wanted=physical.loops,loop=(key,cue,volume=1,point=null,sourceId=null)=>{if(volume>.005)wanted.set(key,{cue,volume,position:point,sourceId});};
  {
   const speed=Math.hypot(ship.vx??0,ship.vy??0);
   if(state.oceanEffects?.seaState==='storm')loop('rain','ambient.rain');
   const cables=state.cables??state.tethers??[];
   for(const cable of cables){
    const vessel=state.ships.find(s=>s.id===cable.shipId||s.team===cable.team)??ship,weapon=[...(vessel.harpoons??[])].find(w=>w.id===cable.weaponId),point=weapon?deckPoint(vessel,weapon):vessel;
    const tension=(cable.tension??0)/(cable.breakingForce??cable.breakForce??1000);
     if(cable.weaponId===actor.stationId){
     const stage=tension>=.9?2:tension>=.7?1:0;
     if(stage>priorTension)void play(stage===2?'warning.tension-critical':'warning.tension');priorTension=stage;
     const mount=vessel.harpoons?.find(w=>w.id===actor.stationId);
     if(mount?.reeling||cable.reeling)loop('winch','winch.reel',.8,point);
     if(mount?.payingOut||cable.payingOut)loop('winch','winch.payout',.7,point);
    }
   }
   for(const anchor of state.anchors??[]){const vessel=state.ships.find(s=>s.id===anchor.shipId);if(!vessel)continue;const point=anchor.mount?deckPoint(vessel,anchor.mount):vessel;
    if(['falling','lowering','dropping','raising'].includes(anchor.phase))loop('anchor:'+anchor.shipId+':'+anchor.partId,anchor.phase==='raising'?'anchor.raise':'anchor.lower',.8,point);
   }
   const nearby=new Set();for(const shot of state.projectiles??[]){const d=Math.hypot(shot.x-position.x,shot.y-position.y);nearby.add(shot.id);if(d<12&&!passIds.has(shot.id))void play('projectile.pass',{position:shot,sourceId:shot.id});}passIds=nearby;
   if(speed>2&&Math.floor(state.time/8)!==Math.floor((state.time-.1)/8))void play('rigging.creak',{position:ship,sourceId:ship.id});
  }
  if(lastChart!==undefined&&lastChart!==view?.overview)void play('ui.chart');lastChart=view?.overview;
  reconcile(wanted);
 }
  return {engine,settings,receive,connection,frame,play,confirm(action){void play(['purchase','buy','chain','expand'].includes(action)?'ui.purchase':action==='equip'?'ui.equip':action==='place'?'ui.place':action==='store'?'ui.remove':'ui.confirm');},error(){void play('ui.error');},
  dispose(){if(disposed)return;disposed=true;document.removeEventListener('visibilitychange',hidden);document.removeEventListener('keydown',escape,true);controls();settings.dispose();engine.stopOwner(owner);loops.clear();worldSounds.reset();}};
}
