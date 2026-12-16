import {validateStreamManifest} from '../../fishing/src/native-stream.mjs';
import {prepareWorldEntry} from './world-loading.mjs';
import {editorEntry} from '../../fishing/src/world-editor-controls.mjs';
import {cardinalHeading,cameraPreferences} from '../../naval/src/camera.mjs';
import {connectedFloorVisibility} from '../../naval/src/floor-visibility.mjs';
import {CAMERA} from '../../naval/src/client-motion.mjs';
import {STARTER_RECIPE,HARBOR_LESSONS} from '../rules.mjs';
import {MythicMarineRenderer} from '../../naval/src/mythic-renderer.mjs';
import {loadShipModels} from '../../naval/src/renderer.mjs';
import {loadWorldAppearances} from './appearance.mjs';
import {openEventStream} from '../../naval/src/event-stream.mjs';
import {SnapshotDecoder} from '../../naval/src/snapshot-codec.mjs';
import {SnapshotFragments} from '../../naval/src/lantern/snapshot-fragments.mjs';
import {startFrameLoop} from '../../naval/src/frame-loop.mjs';
import {WorldControls} from './game-controls.mjs';
import {mountCameraSettings} from '../../naval/src/camera-settings-ui.mjs';
import {shipObjects} from '../../naval/src/naval-core.mjs';
import {interactionTarget} from '../../naval/src/interaction.mjs';
import {mountGameAudio} from '../../naval/src/audio-session.mjs';
import {worldView} from './view.mjs';
import {WorldVisuals} from './visuals.mjs';
import {WorldInputSender} from './input.mjs';
import {ClassicWindows} from './classic-layout.mjs';
import {WorldMinimapControls} from './minimap-controls.mjs';
import {updateCreatureLabels} from './combat-feedback.mjs';
import {classicHud,combatMessage} from './classic-hud.mjs';
import {WorldChatConsole} from './chat-console.mjs';
import {OUTFIT_MODELS} from '../../naval/src/outfit-catalog.mjs';

const CLASSIC_VIEW={columns:19,rows:13};

const element=(tag,text,className)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(className)n.className=className;return n;};
const button=(text,action)=>{const b=element('button',text);b.type='button';b.onclick=()=>void action();return b;};
async function nativeWaterTile(manifestPath){
 const url=new URL(manifestPath,location.origin);
 const response=await fetch(url,{credentials:'same-origin'});
 if(!response.ok)throw Error('The mainland water manifest could not be loaded.');
 const {atlas,water}=validateStreamManifest(await response.json());
 const tile=new Image(),src=new URL(water.filename,url);
 src.searchParams.set('v',atlas.revision);tile.src=src.href;await tile.decode();
 return tile;
}
export async function mountWorld({element:host,token,characterId,onExit,onGames,maxFps=30}={}){
 const style=document.createElement('link');style.rel='stylesheet';style.href=new URL('./world.css',import.meta.url).href;document.head.append(style);
 const root=element('section',undefined,'world-play');root.innerHTML='<header class="world-toolbar"><b>Pirates</b><span data-character></span><span data-connection>Connecting…</span><button data-view>P45 3D</button><button data-chart>Map</button><button data-settings>Settings</button><button data-editor hidden>God editor</button><button data-games>Games</button><button data-exit>Account</button></header><div class="world-stage"><div class="world-viewport"><canvas class="world-ocean" tabindex="0" aria-label="World. WASD walks, Shift runs, Space jumps, F interacts. C changes view. Right-click attacks, opens and uses."></canvas><div class="world-compass" aria-label="Camera heading" hidden></div><div class="world-labels"></div><output class="world-status-text" aria-live="polite"></output><button class="world-use" hidden></button><div class="world-death" role="status" hidden>You died. Returning to your temple…</div><div class="world-loading" role="status" aria-live="polite"><div class="world-loading-card"><small>TIBIA PIRATES</small><h1>Entering the world</h1><progress aria-label="World loading"></progress><p data-loading-stage>Loading character and world…</p><span>Loading nearby 3D scenery.</span></div></div></div></div><aside class="world-sidebar"><section class="rpg-window world-minimap" data-window="minimap"><h2>Minimap</h2><canvas width="200" height="100"></canvas><span data-position></span></section><section class="rpg-window" data-window="character"><h2>Health Info</h2><div data-vitals></div><p data-capacity></p></section><section class="rpg-window" data-window="equipment"><h2>Inventory</h2><div class="rpg-equipment"></div><button data-outfit>Outfit</button></section><section class="rpg-window" data-window="combat"><h2>Combat Controls</h2><div class="classic-fight-controls" aria-label="Combat controls"><button data-stance="offensive" aria-label="Offensive fighting" title="Offensive fighting"></button><button data-stance="balanced" aria-label="Balanced fighting" title="Balanced fighting"></button><button data-stance="defensive" aria-label="Defensive fighting" title="Defensive fighting"></button><button data-chase-toggle aria-label="Chase opponent" title="Chase opponent"></button><button data-pvp title="PvP consent">Peaceful</button></div></section><section class="rpg-window"><h2>Backpack</h2><div class="rpg-bag-path"></div><div class="rpg-inventory"></div></section><details class="rpg-window" data-window="skills" open><summary>Skills</summary><dl data-skills></dl></details><section class="rpg-window" data-window="battle"><h2>Battle</h2><div class="battle-filters" aria-label="Battle list filters"></div><div class="battle-order"><select aria-label="Battle list sort" data-battle-sort><option value="distance">Distance</option><option value="name">Name</option><option value="health">Health</option></select><select aria-label="Battle list direction" data-battle-direction><option value="1">Asc.</option><option value="-1">Desc.</option></select></div><div class="rpg-battle"></div></section><details class="rpg-window" data-window="vip" open><summary>VIP List</summary><div data-vip></div><form class="rpg-vip-form"><input aria-label="Add VIP name" maxlength="29"><button>Add</button></form></details></aside><footer class="world-console"><nav><button data-log-tab>Default</button><button data-server-tab>Server Log</button><button data-quests-tab>Quests</button><button data-spells-tab>Spells</button><button data-ship-tab>Vessel</button><button data-trade-tab>Trade</button><button data-help>Controls</button></nav><div class="world-log" role="log" aria-live="polite"></div><div class="world-server-log" role="log" hidden></div><div class="world-quests" hidden></div><div class="world-hotkeys"></div><form class="world-chat"><label class="sr-only" for="world-chat-input">Local chat</label><input id="world-chat-input" maxlength="220" autocomplete="off" placeholder="Say something nearby…"><button>Say</button></form></footer><dialog class="rpg-dialog"></dialog>';
 root.style.setProperty('--classic-aspect',String(CLASSIC_VIEW.columns/CLASSIC_VIEW.rows));
 host.replaceChildren(root);const q=s=>root.querySelector(s),canvas=q('.world-ocean'),dialog=q('dialog'),definitions=new Map(),pendingDefinitions=new Set(),labels=new Map();
 let cameraSaveAt=0,cameraSaveText=null,renderer,appearance,state,stream,connected=null,disposed=false,leaving=false,logoutRequest=null,frameStop,mouse,settings,audio,visuals,choice=null,lastEvent=0;
 const request=async(path,body)=>{const r=await fetch('/world/api/'+path,{method:'POST',credentials:'same-origin',redirect:'error',signal:AbortSignal.timeout(10000),headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify(body??{})});const result=await r.json();if(!r.ok)throw Error(result.error??'World request refused.');return result;};
 const hud=classicHud(root,data=>command(data,{keep:true}));
 const chatConsole=new WorldChatConsole(root,(...args)=>command(...args),canvas);let classicWindows,minimapControls;const notice=text=>{chatConsole.notice(text);hud.message(text);};
 const actor=()=>state?.crew.find(a=>a.id===characterId),ship=()=>state?.ships.find(s=>s.team===actor()?.team),position=()=>actor()?.water??actor()?.worldPosition??renderer?.crewPosition(actor(),ship(),1);
 const enabled=()=>!renderer?.entryLoading&&!disposed&&!leaving&&state&&!dialog.open&&!renderer?.overview&&!renderer?.cameraInputLocked&&!actor()?.dead&&!document.hidden;
 const movement=()=>mouse?.sample()??{};
 let sender;const send=extra=>{if(disposed||!state)return;if(!sender)return;const sequence=sender.sequence+1;sender.send(extra);return sequence;};
 const release=()=>{renderer?.walker.cancelRoute();renderer?.setLocalInput({});void send({cancelWalk:true,jump:false});mouse?.release();};
 const close=()=>{dialog.close();canvas.focus({preventScroll:true});};
 const show=(title,text='')=>{release();dialog.replaceChildren(element('h2',title),element('p',text),button('Close',close));dialog.showModal();};
 async function command(data,{keep=false}={}){try{const result=await request('command',{...data,receipt:data.receipt??crypto.randomUUID()});if(result.message)notice(result.message);if(result.npc)npc(result.npc);else if(!keep&&dialog.open)close();return result;}catch(error){notice(error.message);return null;}}
 async function itemDefinitions(types){types=[...new Set(types)].filter(t=>!definitions.has(String(t))&&!pendingDefinitions.has(String(t)));for(let at=0;at<types.length;at+=48){const chunk=types.slice(at,at+48);chunk.forEach(t=>pendingDefinitions.add(String(t)));try{const result=await request('items',{types:chunk});for(const def of result.items)definitions.set(String(def.id),def);}catch(e){notice(e.message);}finally{chunk.forEach(t=>pendingDefinitions.delete(String(t)));}}}
 function itemButton(i,action){return mouse.itemButton(i,{customAction:action});}
 function inventory(){mouse?.refreshEquipment();}
 function refreshHotkeys(){mouse?.refreshActions();}
 let currentTarget=null;
 function spellWindow(){show('Spells','Learn spells from an instructor, discovery or purchase. Assign a spell to an action slot.');for(const id of state.self.spells){const row=element('div',undefined,'rpg-service-row');row.append(button(id,()=>command({action:'cast',spellId:id,targetId:mouse.currentTarget},{keep:true})),button('Hotkey',()=>mouse.assignAction({spell:id})));dialog.append(row);}}
 function npc(n){show(n.name,n.text);const add=(text,action)=>dialog.append(button(text,()=>command({npcId:n.id,...action})));
  if(n.role==='healer'){add('Heal wounds and poison',{action:'heal'});add('Buy a blessing',{action:'blessing'});}
  if(n.id==='amber')add('Report the Rapier discovery',{action:'quest',questId:'rapier'});
  if(n.id==='lee-delle')add('Deliver Honey Flower',{action:'quest',questId:'honey'});
  if(n.role==='shipyard'){if(!n.boat){add('Reconstruct the chart',{action:'quest',questId:'chart'});add('Build the starter vessel',{action:'build-boat'});for(const [type,required]of Object.entries(STARTER_RECIPE)){const delivered=state.self.construction?.materials?.[type]??0,carried=state.self.items.filter(i=>String(i.type)===type).reduce((n,i)=>n+i.count,0),count=Math.min(required-delivered,carried);dialog.append(element('p',`${definitions.get(type)?.name??type}: ${delivered}/${required} delivered`));if(count>0)add('Deliver '+count+' '+(definitions.get(type)?.name??type),{action:'deliver-boat',type:Number.isNaN(Number(type))?type:Number(type),count});}}else{add('Recover hull with gold',{action:'recover-boat',payment:'gold'});if(n.boat.starter)add('Recover with 2 timber and 1 rope',{action:'recover-boat',payment:'materials'});if(n.city!=='rookgaard')dialog.append(button('Ship fittings',()=>fittings(n)));}}
  if(n.role==='trader'){void itemDefinitions([...Object.keys(n.shop.buy),...Object.keys(n.shop.sell)]).then(()=>{if(dialog.open)shopWindow(n);});}
  if(n.role==='bank')for(const operation of ['deposit','withdraw']){const form=element('form');form.innerHTML=`<label>${operation}<input type="number" min="1" max="1000000" value="1" required aria-label="Gold to ${operation}"></label>`;form.append(button(operation,()=>command({action:'bank',npcId:n.id,operation,count:Number(form.querySelector('input').value)})));dialog.append(form);}
  if(n.role==='depot')dialog.append(button('Open depot',()=>{close();void mouse.open({kind:'depot'});}));
  if(n.role==='instructor')for(const s of n.spells){const row=element('div',undefined,'rpg-service-row');row.append(element('span',`${s.name} · L${s.level} · ${s.mana} mana · ${s.price} gp`),button(state.self.spells.includes(s.id)?'Known':'Learn',()=>command({action:'learn',npcId:n.id,spellId:s.id})));dialog.append(row);}
  if(n.role==='games')dialog.append(button('Open Games',()=>{close();void exit(true);}));
 }
 function shopWindow(n){show(n.name,n.text);for(const [side,prices]of Object.entries(n.shop))for(const [type,price]of Object.entries(prices)){const row=element('div',undefined,'rpg-service-row'),count=element('input');count.type='number';count.min='1';count.max='100';count.value='1';count.setAttribute('aria-label','Quantity of '+type);row.append(element('span',(definitions.get(type)?.name??type)+' · '+price+' gp'),count,button(side==='buy'?'Buy':'Sell',()=>command({action:side,npcId:n.id,type:Number.isNaN(Number(type))?type:Number(type),count:Number(count.value)},{keep:true})));dialog.append(row);}}
 function fittings(n){show('Ship fittings','Owned fittings stay with your recoverable hull. Cannon purchases cost 2,500 gold.');for(const kind of ['cannon','sail'])dialog.append(button('Buy '+kind,()=>command({action:'refit',npcId:n.id,operation:{action:'buy',kind}})));for(const i of n.boat.layout?.items??[])if(!i.placement){const form=element('form'),x=element('input'),y=element('input'),rotation=element('input');for(const [input,name]of [[x,'x'],[y,'y'],[rotation,'rotation']]){input.type='number';input.step='.25';input.value='0';input.setAttribute('aria-label',name);form.append(input);}form.append(button('Fit '+i.kind,()=>command({action:'refit',npcId:n.id,operation:{action:'place',itemId:i.id,x:Number(x.value),y:Number(y.value),rotation:Number(rotation.value)}})));dialog.append(form);}}
 function vessel(){const boat=state.self.boat;show('Vessel',boat?boat.name+' · '+boat.status:'Mara can build your first vessel after your quests and preparations.');if(!boat)return;dialog.append(button('Unsecured cargo',cargo));for(const [label,anchorAction]of [['Raise / lower anchor','activate'],['Cut anchor','cut'],['Replace anchor · rope + iron','replace']])dialog.append(button(label,()=>{close();send({anchorAction});}));dialog.append(button('Board vessel',()=>command({action:'board',shipId:boat.id})),button('Disembark at harbor',()=>command({action:'disembark'})),button('Repair · 1 timber',()=>command({action:'repair'})));const invite=element('input');invite.placeholder='Character ID';invite.setAttribute('aria-label','Crew character ID');dialog.append(invite,button('Invite crew',()=>command({action:'invite',characterId:invite.value})));dialog.append(element('p','Optional harbor lessons · '+HARBOR_LESSONS.map(([key,label])=>label+': '+(boat.trial?.[key]?'done':'pending')).join(' · ')));}
 function trade(other,existing=null){show('Trade with '+other.name,'Choose your carried items. Container contents are included. Any change requires both players to accept again.');const offered=new Set(existing?.parties.find(p=>p.id===characterId)?.roots??[]);for(const i of state.self.items.filter(i=>i.parent==='inventory')){const b=itemButton(i,()=>{if(offered.has(i.uid))offered.delete(i.uid);else offered.add(i.uid);b.classList.toggle('is-selected',offered.has(i.uid));});b.classList.toggle('is-selected',offered.has(i.uid));dialog.append(b);}dialog.append(button('Offer selected items',()=>command(existing?{action:'trade-update',tradeId:existing.id,items:[...offered]}:{action:'trade-offer',otherId:other.id,give:[...offered],receive:[]})));}
 function tradeReview(t){show('Review trade','Both parties must accept this exact offer. Moving away or changing inventory prevents settlement.');for(const p of t.parties){dialog.append(element('h3',p.name+(t.confirmed.includes(p.id)?' · accepted':'')));for(const i of p.items)dialog.append(itemButton(i,()=>{}));}dialog.append(button('Accept this offer',()=>command({action:'trade-confirm',tradeId:t.id})),button('Change my offer',()=>trade(t.parties.find(p=>p.id!==characterId),t)),button('Cancel trade',()=>command({action:'trade-cancel',tradeId:t.id})));}
 function trades(){show('Trade','Incoming and outgoing offers.');for(const t of state.trades??[])dialog.append(button(t.parties.find(p=>p.id!==characterId).name,()=>tradeReview(t)));}
 function cargo(){close();void mouse.open({kind:'cargo'});}
 function loot(object){void mouse.dispatch({action:'approach',targetId:object.id,intent:'open'});}
 function refreshHud(){if(!state)return;const c=state.self;q('[data-character]').textContent=c.name+' · Level '+c.level;hud.update(c);q('[data-capacity]').textContent=`Cap: ${(c.capacity-(c.carriedWeight??0)).toFixed(0)}    Soul: ${c.soul}`;q('[data-pvp]').textContent=c.pvp?'PvP enabled':'Peaceful';q('[data-position]').textContent=position()?Math.floor(position().x)+', '+Math.floor(position().y)+' · floor '+(actor().water?.floor??actor().groundSurface?.floor??'sea'):'';
  const camera=renderer?.cameraController,view=q('[data-view]');view.textContent=camera?.mode==='third'?'3D':'P45 3D';view.title=(mouse?.label('camera')??'C')+' · '+(camera?.mode==='third'?'Switch to P45 3D':'Switch to free 3D');
  q('[data-trade-tab]').textContent='Trade'+((state.trades?.length??0)?' ('+state.trades.length+')':'');
  const missing=[...c.items,...(c.containers??[]).flatMap(p=>p.items),...(c.boat?.cargo??[]),...(state.trades??[]).flatMap(t=>t.parties.flatMap(p=>p.items))].filter(i=>!definitions.has(String(i.type))).map(i=>i.type);if(missing.length)void itemDefinitions(missing).then(inventory);inventory();q('[data-skills]').replaceChildren(...[['Experience',c.experience],['Level',c.level],['Hit Points',Math.ceil(c.hp)],['Mana',c.mana],['Soul Points',c.soul],['Capacity',c.capacity],['Magic Level',c.magicLevel],...Object.entries(c.skills).map(([k,v])=>[k,v.level])].flatMap(([k,v])=>[element('dt',k),element('dd',String(v))]));
  mouse?.refreshBattle();
  q('[data-vip]').replaceChildren(...c.vip.map(name=>element('div',name+(state.crew.some(a=>a.name===name)?' · online':''))));
  q('.world-quests').replaceChildren(...state.quests.map(quest=>element('p',(c.quests[quest.id]?.complete?'✓ ':'○ ')+quest.name+': '+quest.description)));
  for(const event of state.events)if(event.id>lastEvent){if(event.text)notice(event.name+': '+event.text);if(event.type==='rpg-hit'&&state.time-event.time<2){const message=combatMessage(event,characterId);if(message)hud.message(message);}lastEvent=Math.max(lastEvent,event.id);}
 }
 function selectInteraction(){
  if(state.self.boardingShipId)return {id:state.self.boardingShipId,kind:'board',name:'Climb aboard'};
  const p=position();if(!p)return null;const candidates=[...state.npcs,...state.objects,...state.loot.map(o=>({...o,point:o.position,kind:'loot'}))].filter(o=>Math.hypot(p.x-o.point.x,p.y-o.point.y)<3&&Math.abs(p.z-o.point.z)<1.1&&!renderer.landClient.world?.ray({...p,z:p.z+1.2},{...o.point,z:o.point.z+1.2})).sort((a,b)=>Math.hypot(p.x-a.point.x,p.y-a.point.y)-Math.hypot(p.x-b.point.x,p.y-b.point.y));
  return candidates[0]??renderer.landInteraction(actor())??(!actor().terrainSupport?interactionTarget(actor(),ship(),state,shipObjects(ship())):null);
 }
 async function interact(){
  const shipId=state.self.boardingShipId;
  if(shipId){release();return command({action:'board',shipId});}
  if(!choice||choice.kind==='board')return;
  release();if(choice.kind==='loot')loot(choice);else await mouse.dispatch({action:'approach',targetId:choice.id,intent:['chest','native-chest'].includes(choice.kind)?'open':'interact'});
 }
 function receive(value){const wasDead=actor()?.dead;state=worldView(value);chatConsole.receive(value.chat);currentTarget=state.self.controls?.selectedTarget??null;if(currentTarget&&!state.monsters.some(m=>m.id===currentTarget)&&!state.crew.some(a=>a.id===currentTarget))currentTarget=null;q('.world-death').hidden=!actor()?.dead;if(actor()?.dead&&!wasDead){currentTarget=null;release();notice('You died. Your recoverable equipment remains in your corpse.');}if(renderer){renderer.update(state,characterId);renderer.landClient.world?.applyMechanisms?.(value.mechanisms);}mouse?.sync(state);audio?.receive(state);}
 try{
  const first=new Promise((resolve,reject)=>{const decoder=new SnapshotDecoder(),fragments=new SnapshotFragments((event,data)=>{try{const value=decoder.receive(event,JSON.parse(data));if(value){receive(value);resolve(value);}}catch(e){reject(e);}});stream=openEventStream('/world/api/events',{token,credentials:'same-origin',staleTimeoutMs:1500,idleTimeoutMs:5000,onEvent:(name,data)=>fragments.receive(name,data),onConnection:value=>{if(connected===value)return;connected=value;q('[data-connection]').textContent=connected?'Connected':'Reconnecting…';if(!connected)release();},onRefused:()=>reject(Error('World session expired. Return to your account.'))});});
  const modelsPromise=Promise.all([loadShipModels(),fetch(new URL('../../fishing/assets/creatures.json',import.meta.url)).then(async response=>{
   if(!response.ok)throw Error('Unable to load ocean wildlife.');
   const models=await response.json();return {'sea-tiger-shark':models['sea-tiger-shark']};
  })]);appearance=await loadWorldAppearances();
  appearance.heldModels.definition=id=>definitions.get(String(id));
  appearance.heldModels.loadDefinitions=itemDefinitions;
  appearance.heldModels.itemPixels=art=>appearance.native.sprites.item(art,{count:1});
  const [models,marineModels]=await modelsPromise;await first;
  renderer=new MythicMarineRenderer(canvas,models,marineModels,{
   minimap:q('.world-minimap canvas'),outfitPainter:appearance,maxFps,p45Columns:CLASSIC_VIEW.columns,p45Scale:2,cardinalCamera:true,walkShoreBanks:true,
   nativeWater:await nativeWaterTile(state.map.coast.raster.url),modelsOnly:true,useWorker:false,useWaterGPU:false,zoomLimits:{...CAMERA,minimum:CAMERA.maximum,maximum:CAMERA.maximum*2}
  });
  renderer.resolveFloorVisibility=connectedFloorVisibility;renderer.floorVisibilityCache={};renderer.releaseControls=release;
  visuals=new WorldVisuals(renderer,appearance,{onError:e=>notice(e.message)});
  await renderer.loadEquipment();
  await renderer.enableCameras(notice);
  const savedCamera=cameraPreferences(localStorage.getItem('pirates.world.camera-pose.v1')),camera=renderer.cameraController;
  if(savedCamera){camera.yaw=savedCamera.yaw;camera.pitches.third=savedCamera.pitch;camera.distance=savedCamera.distance;}
  renderer.update(state,characterId);
  root.classList.add('world-classic-view');
  if(!await renderer.setCameraMode('aligned'))throw Error(renderer.cameraError??'3D camera unavailable.');
  mouse=new WorldControls({root,renderer,canvas,appearance,visuals,onMessage:name=>chatConsole.message(name),state:()=>state,actor,enabled,command,notice,definitions,loadDefinitions:itemDefinitions,release,onNpc:npc,showDialog:show,closeDialog:close,interact,trade,spellWindow,vessel,chart:()=>q('[data-chart]').click(),camera:()=>q('[data-view]').click()});mouse.send=send;renderer.p45Controls=()=>({blocked:true,pointer:null,dragging:false});renderer.followPlayer();mouse.sync(state);settings=mountCameraSettings({root,renderer,canvas,release,storageKey:'pirates.world.graphics.v1',escapeMenu:false,managedControls:true});audio=mountGameAudio({root,base:new URL('../../naval/assets/audio/',import.meta.url),actorId:()=>characterId,renderer:()=>renderer,release});
  classicWindows=new ClassicWindows(root,{release});minimapControls=new WorldMinimapControls(root,renderer,{send,actor,notice,show});mouse.applyCameraSettings();audio.receive(state);await prepareWorldEntry(renderer,{frame:now=>visuals.update(state,now,1/maxFps),onProgress:text=>{q('[data-loading-stage]').textContent=text;}});await renderer.prepareMap(state);visuals.update(state,performance.now(),1/maxFps);q('.world-loading').remove();refreshHotkeys();refreshHud();canvas.focus();
 }catch(error){
  mouse?.dispose();
  settings?.dispose();
  audio?.dispose();
  stream?.close();
  classicWindows?.dispose();
  minimapControls?.dispose();
  chatConsole?.dispose();
  visuals?.dispose();
  renderer?.dispose();
  if(!renderer)appearance?.dispose();
  style.remove();
  root.remove();
  throw error;
 }
 function logout() {
  // Unmount can race the Account or Games button while the server is replying.
  logoutRequest ??= sender.dispose().then(() => request('logout')).catch(error => {
   logoutRequest = null;
   throw error;
  });
  return logoutRequest;
 }
 const exit = async games => {
  if (leaving || disposed) return;
  leaving = true;
  release();
  try {
   if (games && !await command({action:'game-check'}, {keep:true})) return;
   await logout();
   if (disposed) return;
   stream.close();
   if (games) onGames();
   else onExit();
  } catch (error) {
   if (!disposed) {
    sender = makeSender();
    notice(error.message);
   }
  } finally {
   leaving = false;
  }
 };
 q('[data-exit]').onclick=()=>void exit(false);q('[data-games]').onclick=()=>void exit(true);q('[data-view]').onclick=()=>{release();void renderer.cycleCameraMode();};q('[data-editor]').onclick=()=>{release();const url=editorEntry(position(),state?.self.outfit);const editor=window.open(url,'pirates-world-editor');if(!editor){notice('Allow the local editor window to open.');return;}void exit(false);};void fetch('/world/api/status',{credentials:'same-origin',signal:AbortSignal.timeout(5000)}).then(r=>r.ok?r.json():null).then(s=>{if(!disposed&&s?.local)q('[data-editor]').hidden=false;}).catch(()=>{});q('[data-chart]').onclick=()=>{release();renderer.toggleChart();};q('[data-settings]').onclick=()=>settings.show();q('.world-use').onclick=interact;
 q('[data-pvp]').onclick=()=>void command({action:'pvp',enabled:!state.self.pvp},{keep:true});q('[data-outfit]').onclick=()=>{show('Appearance','Change outfit and colors in a safe area.');const look=element('select');look.setAttribute('aria-label','Outfit');for(const o of Object.values(OUTFIT_MODELS).filter(o=>o.sex===state.self.sex))look.add(new Option(o.family.replaceAll('-',' '),o.looktype));look.value=state.self.outfit.looktype;dialog.append(look);const fields={};for(const key of ['head','body','legs','feet']){const input=element('input');input.type='number';input.min='0';input.max='132';input.value=state.self.outfit[key];const label=element('label',key);label.append(input);dialog.append(label);fields[key]=input;}dialog.append(button('Apply colors',()=>command({action:'outfit',outfit:{...state.self.outfit,looktype:Number(look.value),...Object.fromEntries(Object.entries(fields).map(([k,v])=>[k,Number(v.value)]))}})));};
 q('[data-log-tab]').onclick=()=>{q('.world-server-log').hidden=true;q('.world-log').hidden=false;q('.world-quests').hidden=true;};q('[data-quests-tab]').onclick=()=>{q('.world-server-log').hidden=true;release();q('.world-log').hidden=true;q('.world-quests').hidden=false;};q('[data-spells-tab]').onclick=spellWindow;q('[data-ship-tab]').onclick=vessel;q('[data-trade-tab]').onclick=trades;q('[data-help]').onclick=()=>mouse.settings();
 q('.rpg-vip-form').onsubmit=e=>{e.preventDefault();const input=q('.rpg-vip-form input');void command({action:'vip',name:input.value},{keep:true});input.value='';};
 function makeSender(){return new WorldInputSender({sample:movement,request:data=>request('input',data),onChange:(input,at)=>renderer.setLocalInput({...input,...(mouse.walkTarget?{walkTarget:mouse.walkTarget}:{})},at),predicted:(n,at,input)=>renderer.inputSent(n,at,input),onError:error=>{if(!disposed&&!leaving)notice(error.message);}});}sender=makeSender();let hudAt=0;
 frameStop=startFrameLoop((now,dt)=>{if(disposed)return;root.classList.toggle('world-classic-view',renderer.cameraController.mode==='aligned'&&!renderer.overview);mouse.update(now);renderer.setLocalInput({...movement(),...(mouse.walkTarget?{walkTarget:mouse.walkTarget}:{} )},now);visuals.update(state,now,dt);audio.frame(now);choice=renderer.overview?null:selectInteraction();const hint=q('.world-use');hint.hidden=!choice;hint.textContent=choice?mouse.label('interact')+' · '+(choice.name??choice.label??choice.kind):'';const land=renderer.overview?null:renderer.landStatus();const connection=q('[data-connection]'),status=renderer.cameraError??land?.landError??(renderer.cameraLoading?'Preparing 3D…':land?.landLoading?'Loading collision · movement blocked':!connected?'Reconnecting…':'Connected');if(connection.textContent!==status)connection.textContent=status;if(now-hudAt>400){hudAt=now;refreshHud();}
  const heading=cardinalHeading(renderer.cameraPose?.yaw??0),compass=q('.world-compass');compass.hidden=!renderer.perspectiveActive;compass.textContent=heading.label+' · '+String(Math.round(heading.degrees)%360).padStart(3,'0')+'°';if(now-cameraSaveAt>400&&!renderer.cameraController.transition&&!renderer.cameraLoading){cameraSaveAt=now;const c=renderer.cameraController,text=JSON.stringify({version:1,yaw:c.yaw,pitch:c.pitches.third,distance:c.distance});if(text!==cameraSaveText){localStorage.setItem('pirates.world.camera-pose.v1',text);cameraSaveText=text;}}
  updateCreatureLabels(labels,q('.world-labels'),state.crew,mouse.picker,renderer.crewAnchors.get(characterId)?.world??position());
 },{maxFps});
 const handle={renderer,controls:mouse,get state(){return state;},get input(){return {keys:[...mouse.keys],active:enabled(),menu:dialog.open,chart:renderer.overview,hidden:document.hidden,movement:movement()};},dispose(){if(disposed)return;release();disposed=true;void logout().catch(()=>{});frameStop?.();stream.close();classicWindows?.dispose();minimapControls?.dispose();chatConsole.dispose();mouse.dispose();settings.dispose();audio.dispose();visuals.dispose();renderer.dispose();style.remove();root.remove();}};window.dispatchEvent(new CustomEvent('pirates:world-ready',{detail:handle}));return handle;
}
