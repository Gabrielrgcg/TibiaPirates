import {setCreatureHealth} from './combat-feedback.mjs';
import {allowedEquipmentSlots} from './held-hands.mjs';
import {CONTROLS_KEY,ACTIONS_KEY,DIRECTION_ACTIONS,defaultControls,readControls,bindingAction,keyChord,rebind,heldMovement,migrateActions,escapeAction,bindingLabel,ACTION_LABELS} from './controls.mjs';
import {PointerGesture} from './gestures.mjs';
import {WorldPicker} from './picking.mjs';
import {shipObjects,worldToLocal} from '../../naval/src/naval-core.mjs';

const equipmentSlots=['head','necklace','backpack','armor','left','right','legs','feet','ring','ammo'];
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
const button=(label,fn)=>{const b=el('button',label);b.type='button';b.onclick=fn;return b;};
const typing=n=>Boolean(n?.closest?.('input,textarea,select,[contenteditable="true"]'));
export function interactionTarget(hit){if(!hit)return null;if(hit.kind==='surface')return {...hit.location,kind:'surface',point:hit.point};if(hit.kind==='item')return {kind:'item',uid:hit.uid,location:hit.location,...(hit.id?{id:hit.id}:{})};return {kind:hit.kind,id:hit.id};}

export class WorldControls{
 constructor({onMessage=()=>{},root,canvas,renderer,appearance,visuals,state,actor,enabled,command,notice,definitions,loadDefinitions,release,onNpc,showDialog,closeDialog,interact,trade,spellWindow,vessel,chart,camera}){
  Object.assign(this,{onMessage,root,canvas,renderer,appearance,visuals,getState:state,getActor:actor,enabled,command,notice,definitions,loadDefinitions,releaseAll:release,onNpc,showDialog,closeDialog,interact,trade,spellWindow,vessel,chart,camera});
  this.config=readControls(localStorage.getItem(CONTROLS_KEY));this.actions=migrateActions(localStorage.getItem(ACTIONS_KEY),localStorage.getItem('pirates.world.hotkeys.v1'));this.saveActions();
  this.keys=new Set();this.gesture=new PointerGesture();this.picker=new WorldPicker(renderer,{appearance,visuals});this.itemTargets=new WeakMap();this.battleTargets=new WeakMap();this.battleRows=new Map();this.dropTargets=new WeakMap();this.panels=new Map();this.listeners=[];this.lastEquipment=-1;this.bodyFacing=actor()?.facing??Math.PI/2;
  const old=root.querySelector('.rpg-inventory').closest('section');this.containerHost=el('div',undefined,'world-containers');old.replaceWith(this.containerHost);
  this.targetPanel=el('div',undefined,'world-target');root.querySelector('.world-viewport').append(this.targetPanel);this.targetPanel.hidden=true;
  this.selectedRing=el('span',undefined,'world-selection');this.attackRing=el('span',undefined,'world-selection world-attacking');root.querySelector('.world-labels').append(this.selectedRing,this.attackRing);
  this.hint=el('div',undefined,'world-hover');this.useHint=el('div',undefined,'world-usewith');this.stationHint=el('div',undefined,'world-station-controls');root.querySelector('.world-viewport').append(this.hint,this.useHint,this.stationHint);
  this.chaseButton=root.querySelector('[data-chase-toggle]');
  this.battleFilters=new Set(['player','creature']);
  const filters=root.querySelector('.battle-filters');
  for(const [kind,title,icon] of [['player','Players','players'],['creature','Monsters','monsters'],['npc','NPCs','npcs']]){
   const toggle=button('',()=>{if(this.battleFilters.has(kind))this.battleFilters.delete(kind);else this.battleFilters.add(kind);toggle.setAttribute('aria-pressed',String(this.battleFilters.has(kind)));this.refreshBattle();});
   toggle.title=title;toggle.setAttribute('aria-label','Show '+title);toggle.setAttribute('aria-pressed',String(this.battleFilters.has(kind)));
   toggle.style.backgroundImage='url(/world/ui/skin/data/images/game/battle/battle_'+icon+'.png)';filters.append(toggle);
  }
  this.on(root,'contextmenu',e=>{if(e.target===canvas||e.target.closest('.rpg-item,.rpg-battle'))e.preventDefault();});
  this.on(root,'dragstart',e=>{if(e.target.closest('.rpg-item'))e.preventDefault();});
  this.on(root,'pointerdown',e=>this.pointerDown(e));this.on(root,'pointermove',e=>this.pointerMove(e));this.on(root,'pointerup',e=>void this.pointerUp(e));this.on(root,'pointercancel',()=>this.releaseAll());this.on(root,'lostpointercapture',()=>{if(this.gesture.active)this.releaseAll();});
  this.on(document,'keydown',e=>this.keyDown(e));this.on(document,'keyup',e=>{this.modifierHeld=e.shiftKey||e.ctrlKey||e.altKey;this.keys.delete(e.code);if(this.jumpHeld&&!heldMovement(this.config,this.mode,this.keys).jump){this.jumpHeld=false;this.send?.({jump:false});}this.send?.({});});
  this.on(root,'focusin',e=>{if(typing(e.target))this.releaseAll();});this.on(window,'blur',release);this.on(document,'visibilitychange',()=>{if(document.hidden)release();});
  this.on(canvas,'wheel',e=>{if(this.enabled()){e.preventDefault();renderer.cameraZoom(e.deltaY);}},{passive:false});
  root.querySelector('[data-help]').onclick=()=>this.settings();this.refreshActions();this.applyCameraSettings();
 }
 on(node,event,fn,options){node.addEventListener(event,fn,options);this.listeners.push(()=>node.removeEventListener(event,fn,options));}
 get mode(){return this.renderer.perspectiveActive&&this.renderer.cameraController?.mode!=='aligned'?'third':'p45';}
 get controlState(){return this.getState()?.self.controls??{};}
 get hasRouteIntent(){const s=this.controlState;return Boolean(s.followTarget||s.pendingAction||s.chasing||s.routing||this.walkTarget);}
 get currentTarget(){return this.selectedTarget??this.controlState.selectedTarget??null;}
 get active(){return this.gesture.active;}
 label(action){return bindingLabel(this.config,this.mode,action);}
 applyCameraSettings(){this.renderer.cameraController?.configure({sensitivity:this.config.sensitivity,invertY:this.config.invertY});}
 saveActions(){localStorage.setItem(ACTIONS_KEY,JSON.stringify(this.actions));}
 dispatch(request){return this.command(request,{keep:true}).then(result=>{if(!this.disposed)this.apply(result);return result;});}
 apply(result){if(result?.container){const current=this.getState()?.self.containers?.find(p=>p.id===result.container.id);if(current)this.showContainer(current,this.replacePanel);}this.replacePanel=null;}
 sync(state){if(this.disposed)return;
  this.selectedTarget=state.self.controls?.selectedTarget??null;if(this.walkTarget&&this.getActor()?.acknowledgedInput?.sequence>=this.walkInputSequence&&!state.self.controls?.routing)this.walkTarget=null;
  const result=state.self.controls?.actionResult;if(result&&result.serial!==this.lastResult){this.lastResult=result.serial;this.apply(result);if(result.npc)this.onNpc(result.npc);if(result.message)this.notice(result.message);}
  this.refreshEquipment();
  for(const panel of state.self.containers??[])this.showContainer(panel);
  const allowed=new Set((state.self.containers??[]).map(p=>p.id));for(const [id,panel]of this.panels)if(!allowed.has(id)&&panel.confirmed){panel.node.remove();this.panels.delete(id);}
  const definitions=[...(state.self.containers??[]).flatMap(p=>p.items),...(state.worldItems??[]).filter(i=>i.type)].map(i=>i.type);if(definitions.some(t=>!this.definitions.has(String(t))))void this.loadDefinitions(definitions).then(()=>{this.lastEquipment=-1;for(const p of this.panels.values())p.revision=-1;this.refreshEquipment();});
  if(!this.started){this.started=true;const bag=state.self.items.find(i=>i.slot==='backpack');if(bag)void this.open({kind:'inventory',parent:bag.uid});}
 }
 itemButton(item,{location={kind:'inventory',parent:item.parent},revision=this.getState().self.inventoryRevision,customAction=null}={}){
  const d=this.definitions.get(String(item.type)),b=button('',e=>{if(customAction){customAction();return;}if(e.detail===0)void this.primary({kind:'item',item,uid:item.uid,type:item.type,name:d?.name??'Item',location,revision,movable:true});}),icon=el('canvas');icon.width=icon.height=32;b.className='rpg-item';b.title=(d?.name??String(item.type))+(item.count>1?' × '+item.count:'');b.setAttribute('aria-label',b.title);b.append(icon);if(item.count>1)b.append(el('small',String(item.count)));
  if(d?.art)void this.appearance.native.ready.then(()=>this.appearance.native.sprites.item(d.art,{count:item.count})).then(pixels=>{if(icon.isConnected){icon.width=pixels.width;icon.height=pixels.height;icon.getContext('2d').putImageData(pixels,0,0);}}).catch(e=>this.notice(e.message));
  if(!customAction)this.itemTargets.set(b,{kind:'item',item,uid:item.uid,type:item.type,name:d?.name??'Item',location,revision,movable:true});return b;
 }
 dropTarget(node,location,revision){this.dropTargets.set(node,{location,revision});}
 refreshEquipment(){
  const s=this.getState();if(!s||this.lastEquipment===s.self.inventoryRevision+':'+this.definitions.size)return;this.lastEquipment=s.self.inventoryRevision+':'+this.definitions.size;const grid=this.root.querySelector('.rpg-equipment');grid.replaceChildren();
  for(const slot of equipmentSlots){const item=s.self.items.find(i=>i.slot===slot),cell=el('div',undefined,'rpg-slot');cell.dataset.slot=slot;cell.title=slot;if(item){const b=this.itemButton(item);cell.append(b);if(this.definitions.get(String(item.type))?.container)this.dropTarget(b,{kind:'inventory',parent:item.uid},s.self.inventoryRevision);}else cell.append(el('small',slot));this.dropTarget(cell,{kind:'inventory',parent:'inventory',slot},s.self.inventoryRevision);grid.append(cell);}
 }
 async open(location,{replace=null}={}){const result=await this.command({action:'open-container',location},{keep:true});if(!this.disposed&&result?.container)this.showContainer(result.container,replace);return result;}
 showContainer(panel,replace=null){
  if(replace&&replace!==panel.id){const old=this.panels.get(replace);if(old){old.node.remove();this.panels.delete(replace);void this.dispatch({action:'close-container',location:old.location});}}
  let entry=this.panels.get(panel.id);if(entry?.revision===panel.revision&&entry.definitionRevision===this.definitions.size){entry.confirmed=true;return;}
  if(!entry){const node=el('section',undefined,'rpg-window rpg-container');node.dataset.window='container:'+panel.id.replace(/[^\w:.-]/g,'_');entry={node,revision:-1,location:panel.location};this.panels.set(panel.id,entry);this.containerHost.append(node);}
  Object.assign(entry,{revision:panel.revision,definitionRevision:this.definitions.size,location:panel.location,confirmed:Boolean(this.getState().self.containers?.some(p=>p.id===panel.id))});
  const scroll=entry.node.querySelector('.rpg-inventory')?.scrollTop??0,heading=el('h2'),title=el('span',panel.name),close=button('×',()=>{entry.node.remove();this.panels.delete(panel.id);void this.dispatch({action:'close-container',location:panel.location});});close.setAttribute('aria-label','Close '+panel.name);heading.append(title,close);
  const grid=el('div',undefined,'rpg-inventory');grid.setAttribute('aria-label',panel.name+' contents');this.dropTarget(grid,panel.location,panel.revision);
  for(const item of panel.items){const node=this.itemButton(item,{location:panel.location,revision:panel.revision});this.itemTargets.get(node).panelId=panel.id;const d=this.definitions.get(String(item.type));if(d?.container)this.dropTarget(node,{...panel.location,parent:item.uid},panel.revision);else if(d?.stack>1)this.dropTarget(node,{...panel.location,mergeUid:item.uid},panel.revision);grid.append(node);}
  const cells=Math.min(panel.capacity===1000?Math.max(5,panel.items.length+1):panel.capacity,100);for(let n=panel.items.length;n<cells;n++)grid.append(el('span',undefined,'rpg-empty-slot'));
  entry.node.replaceChildren(heading);if(panel.parent)entry.node.append(button('↑ Parent',()=>this.open(panel.parent,{replace:panel.id})));entry.node.append(grid,el('small',panel.items.length+' / '+(panel.capacity===1000?'—':panel.capacity)));grid.scrollTop=scroll;
 }
 async primary(hit,{separate=false}={}){
  if(!hit)return;if(['creature','player'].includes(hit.kind)){this.selectedTarget=hit.id;return this.dispatch({action:'attack',targetId:hit.id});}
  if(hit.kind==='item'){const item=hit.item??{uid:hit.uid,type:hit.type,count:hit.count},d=this.definitions.get(String(item.type));
   if(d?.container){const location={...hit.location,parent:hit.uid};return hit.item?this.open(location,{replace:separate?null:hit.panelId}):this.dispatch({action:'approach',targetId:hit.id,intent:'open',location});}
   if(d?.useWith||[2120,2554,2553,2580,2302].includes(item.type)||item.actionId){if(hit.location.kind!=='inventory'){this.notice('Take this tool into your inventory before using it.');return;}this.useWith={...hit,item};return;}
   if(d?.food||d?.potion||d?.heal||d?.mana||d?.toggle)return hit.item?this.dispatch({action:'use-item',uid:hit.uid,location:hit.location}):this.dispatch({action:'approach',targetId:hit.id,intent:'use-item',uid:hit.uid,location:hit.location});
   if(d?.slot&&['inventory','depot'].includes(hit.location.kind)){const slot=['hand','shield'].includes(d.slot)?'left':d.slot;return this.transfer(hit,{location:{kind:'inventory',parent:'inventory',slot},revision:this.getState().self.inventoryRevision},item.count);}
   return this.inspect(hit);
  }
  if(hit.kind==='surface')return;
  const intent=hit.kind==='container'||hit.kind==='item'||['chest','native-chest'].includes(hit.objectKind)?'open':'interact';
  if(separate)this.replacePanel=null;return this.dispatch({action:'approach',targetId:hit.id,intent,location:hit.location});
 }
 inspect(hit){if(!hit)return;if(hit.kind==='surface'){this.notice('You see the ground.');return;}return this.dispatch({action:'inspect',target:interactionTarget(hit)});}
 select(hit){this.selectedTarget=hit?.id??null;return this.dispatch({action:'select',targetId:this.selectedTarget});}
 click(action){
  const hit=action.hit;if(this.useWith){const source=this.useWith;return this.dispatch(source.spell?{action:'cast',spellId:source.spell,targetId:hit?.id}:{action:'use-with',uid:source.uid,target:interactionTarget(hit)}).then(result=>{if(result?.ok)this.useWith=null;});}
  if(!hit)return;if(action.shiftKey&&!(action.button===2&&hit.kind==='item'&&this.definitions.get(String(hit.type))?.container))return this.inspect(hit);
  if(action.ctrlKey&&action.button===2)return this.contextMenu(hit,action.x,action.y);
  if(action.button===2)return this.primary(hit,{separate:action.shiftKey});
  if(hit.ui==='battle')return this.mode==='p45'?this.primary(hit):this.select(hit);
  const station=shipObjects(this.getState().ships.find(s=>s.id===this.getActor().activeShipId)).find(o=>o.id===this.getActor().stationId);
  if(station?.kind==='cannon'&&action.canvas){const aim=this.renderer.aimAt(action.x,action.y);return this.dispatch({action:'cannon-fire',weaponId:station.id,aim});}
  if(hit.kind==='item'&&hit.item)return;
  if(hit.objectKind==='descend'&&this.mode==='p45')return this.primary(hit);
  if(this.mode==='third')return ['creature','player','npc'].includes(hit.kind)?this.select(hit):this.select(null);
  const target=hit.kind==='surface'?hit.point:hit.point;if(!target)return;if(this.getActor().terrainSupport){const surface=target.surfaceId?target:this.renderer.landClient.world?.support(target);const p=surface?.r?{...target,z:surface.z,surfaceId:surface.id}:target;if(p.surfaceId){this.walkTarget=p;this.walkInputSequence=this.send?.({landTarget:{x:p.x,y:p.y,surfaceId:p.surfaceId}});}}
  else{const ship=this.getState().ships.find(s=>s.id===this.getActor().activeShipId),p=hit.point??this.renderer.walkPoint(action.x,action.y),local=p?.shipLocal??(ship&&p?{...worldToLocal(ship,p),z:p.z-(ship.heave??0)}:null);if(local){this.walkTarget=local;this.walkInputSequence=this.send?.({walkToX:local.x,walkToY:local.y,walkToDeck:local.z>2.4?1:0});}}
 }
 contextMenu(hit,x,y){
  this.closeContext();const menu=this.context=el('div',undefined,'world-context');menu.setAttribute('role','menu');const add=(text,fn)=>{const b=button(text,()=>{this.closeContext();void fn();});b.setAttribute('role','menuitem');menu.append(b);};
  add('Look',()=>this.inspect(hit));if(['creature','player'].includes(hit.kind)){add(this.controlState.attackTarget===hit.id?'Stop attack':'Attack',()=>this.dispatch({action:'attack',targetId:this.controlState.attackTarget===hit.id?null:hit.id}));add(this.controlState.followTarget===hit.id?'Stop Follow':'Follow',()=>this.dispatch({action:'follow',targetId:this.controlState.followTarget===hit.id?null:hit.id}));if(hit.kind==='player'){add('Trade',()=>this.trade(hit));add('Message…',()=>this.onMessage(hit.name));}}
  else if(hit.kind==='item'){
   const d=this.definitions.get(String(hit.type)),carried=hit.item&&hit.location.kind==='inventory'&&this.carried(hit.item),tool=d?.useWith||[2120,2554,2553,2580,2302].includes(hit.type)||hit.item?.actionId;
   if(d?.container)add('Open',()=>this.primary(hit));else if(tool&&carried)add('Use With…',()=>{this.useWith=hit;});else if(d?.food||d?.potion||d?.heal||d?.mana||d?.toggle)add('Use',()=>this.primary(hit));
   if(d?.slot&&hit.item&&['inventory','depot'].includes(hit.location.kind))add('Equip',()=>this.primary(hit));
   if(hit.movable)add('Move…',()=>{this.moveItem=hit;this.notice('Choose an item slot, container or ground destination.');});
   if(carried)add('Drop at your feet',()=>this.transfer(hit,{location:{kind:'ground',point:this.getActor().worldPosition??this.renderer.crewPosition(this.getActor(),this.getState().ships.find(s=>s.id===this.getActor().activeShipId),1),...(this.getActor().activeShipId?{shipId:this.getActor().activeShipId}:{})},revision:0}));
   if(carried)add('Assign hotkey…',()=>this.assignAction({type:hit.type}));
  }else if(hit.kind!=='surface')add(hit.kind==='container'?'Open':'Use',()=>this.primary(hit));
  const box=this.root.getBoundingClientRect(),canvasBox=this.canvas.getBoundingClientRect();x+=canvasBox.left-box.left;y+=canvasBox.top-box.top;menu.style.left=Math.max(0,Math.min(x,box.width-180))+'px';menu.style.top=Math.max(0,Math.min(y,box.height-260))+'px';this.root.append(menu);menu.querySelector('button')?.focus({preventScroll:true});
 }
 closeContext(){this.context?.remove();this.context=null;}
 pointerDown(e){
  if(e.pointerType==='touch'||!this.enabled()||typing(e.target)||this.captureBinding)return;const item=e.target.closest('.rpg-item'),battle=e.target.closest('.rpg-battle button'),onCanvas=e.target===this.canvas,hit=item?this.itemTargets.get(item):battle?this.battleTargets.get(battle):onCanvas?this.pickEvent(e,e.button===2&&!e.shiftKey&&!e.ctrlKey&&!e.altKey&&!this.useWith&&!this.moveItem):null;if(!onCanvas&&!hit)return;
  if(this.moveItem){const destination=this.dropAt(e,this.moveItem);if(destination){void this.transfer(this.moveItem,destination);this.moveItem=null;}return;}
  this.closeContext();e.preventDefault();const p=this.coordinates(e),result=this.gesture.down({button:e.button,x:p.x,y:p.y,mode:this.mode,camera:onCanvas,hit,shiftKey:e.shiftKey,ctrlKey:e.ctrlKey,altKey:e.altKey});this.pressCanvas=onCanvas;this.root.setPointerCapture?.(e.pointerId);if(result?.kind==='look')void this.inspect(onCanvas?this.pickEvent(e):result.hit);this.send?.(this.mode==='third'&&this.gesture.both&&this.hasRouteIntent?{cancelWalk:true}:{});
 }
 coordinates(e){const rect=this.canvas.getBoundingClientRect();return {x:e.clientX-rect.left,y:e.clientY-rect.top};}
 pickEvent(e,assist=false){const p=this.coordinates(e);return this.picker.pick(p.x,p.y,assist);}
 pointerMove(e){
  this.modifierHeld=e.shiftKey||e.ctrlKey||e.altKey;this.pointer={clientX:e.clientX,clientY:e.clientY,...this.coordinates(e)};if(!this.gesture.active)return;
  // Pointer down/up cover the first/last button. Cancellation suppresses compatibility mouse events.
  for(const result of this.gesture.syncButtons(e.buttons,this.pointer)){this.clearDrag();if(result.kind==='look')void this.inspect(this.pressCanvas?this.pickEvent(e):result.hit);this.send?.({});}
  const action=this.gesture.move(this.pointer);
  if(action.kind==='camera'){this.renderer.cameraLook(action.dx,action.dy);if(action.turnCharacter)this.bodyFacing=Math.PI/2+this.renderer.cameraController.yaw;this.canvas.style.cursor='grabbing';this.send?.({});}
  if(action.kind==='item-drag'){if(!this.dragPreview){this.dragPreview=el('div',action.hit.name??'Item','world-item-drag');const item=action.hit.item??action.hit;this.dragPreview.prepend(this.itemButton(item,{customAction:()=>{}}).firstElementChild);this.root.append(this.dragPreview);}this.dragPreview.style.left=e.clientX+12+'px';this.dragPreview.style.top=e.clientY+12+'px';const to=this.dropAt(e,action.hit),valid=this.validDrop(action.hit,to);this.dragPreview.classList.toggle('is-invalid',!valid);this.highlightDrop?.classList.remove('is-drop-target');this.highlightDrop=valid?to?.node:null;this.highlightDrop?.classList.add('is-drop-target');}
 }
 async pointerUp(e){
  if(!this.gesture.active)return;const p=this.coordinates(e),result=this.gesture.up({button:e.button,...p}),destination=result.kind==='drop'?this.dropAt(e,result.hit):null;this.clearDrag();if(!this.gesture.active){if(this.root.hasPointerCapture?.(e.pointerId))this.root.releasePointerCapture(e.pointerId);this.canvas.style.cursor='';}this.send?.({});
  if(!this.enabled())return;if(result.kind==='drop'&&destination)await this.transfer(result.hit,destination,undefined,{ctrl:e.ctrlKey,shift:e.shiftKey});else if(result.kind==='click')await this.click({...result,canvas:this.pressCanvas});
 }
 dropAt(e,source=this.gesture.hit){
  let node=document.elementFromPoint(e.clientX,e.clientY);while(node&&node!==this.root){const d=this.dropTargets.get(node);if(d)return {...d,node};if(node===this.canvas){const hit=this.pickEvent(e);if(hit?.kind==='surface')return {location:hit.location,revision:0};if(hit?.kind==='item'&&hit.location){const def=this.definitions.get(String(hit.type));if(def?.container)return {location:{...hit.location,parent:hit.uid},revision:hit.revision};if(def?.stack>1&&String(hit.type)===String(source?.type??source?.item?.type)&&hit.count<def.stack)return {location:{...hit.location,mergeUid:hit.uid},revision:hit.revision};const p=this.renderer.landClient.world?.support(hit.point);if(p)return {location:{kind:'ground',point:{...hit.point,z:p.z},surfaceId:p.id},revision:0};}}node=node.parentElement;}return null;
 }
 clearDrag(){this.dragPreview?.remove();this.dragPreview=null;this.highlightDrop?.classList.remove('is-drop-target');this.highlightDrop=null;}
 validDrop(hit,destination){if(!destination||destination.location.kind==='quest'||destination.location.parent===hit.uid)return false;const def=this.definitions.get(String(hit.type??hit.item?.type)),slot=destination.location.slot;if(hit.location?.kind==='world'&&def?.pickupable===false&&destination.location.kind!=='ground')return false;if(slot&&!allowedEquipmentSlots(def).includes(slot))return false;return true;}
 async transfer(hit,destination,count,{ctrl=false,shift=false}={}){
  if(!this.validDrop(hit,destination)){this.notice('That item cannot be moved there.');return;}
  const item=hit.item??{uid:hit.uid,type:hit.type,count:hit.count};if(!item)return;
  if(count===undefined&&item.count>1&&!ctrl&&!shift){this.showDialog('Move items','Choose how many to move.');const input=el('input');input.type='number';input.min='1';input.max=String(item.count);input.value=String(item.count);input.setAttribute('aria-label','Item quantity');const confirm=()=>{const n=Number(input.value);if(Number.isInteger(n)&&n>0&&n<=item.count){this.closeDialog();void this.transfer(hit,destination,n);}};this.root.querySelector('dialog').append(input,button('Move',confirm));input.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();confirm();}};input.focus();return;}
  count??=shift?1:item.count;return this.dispatch({action:'transfer-item',uid:hit.uid,count,from:hit.location,to:destination.location,sourceRevision:hit.revision,destinationRevision:destination.revision});
 }
 release(){this.keys.clear();this.gesture.cancel();this.clearDrag();this.walkTarget=null;this.walkInputSequence=null;this.useWith=this.moveItem=null;this.jumpHeld=false;this.canvas.style.cursor='';}
 keyDown(e){
  this.modifierHeld=e.shiftKey||e.ctrlKey||e.altKey;
  if(this.captureBinding){e.preventDefault();e.stopImmediatePropagation();const pending=this.captureBinding;this.captureBinding=null;try{this.config=rebind(this.config,pending.mode,pending.action,e.code==='Escape'?'':keyChord(e));this.saveConfig();this.settings();}catch(error){this.notice(error.message);this.settings();}return;}
  const action=typing(e.target)?null:bindingAction(this.config,this.mode,e),topDialog=[...this.root.querySelectorAll('dialog[open]')].at(-1);if(topDialog&&(e.code==='Escape'||action==='escape')){e.preventDefault();topDialog.close();this.canvas.focus({preventScroll:true});return;}
  if(typing(e.target)){if(e.code==='Escape'){e.preventDefault();e.target.blur();this.canvas.focus();}return;}
  if(this.root.querySelector('dialog[open]'))return;
  if(action)e.preventDefault();
  if(e.repeat&&this.config[this.mode].attackClosest.includes(keyChord(e))&&this.enabled()){e.preventDefault();return;}
  if(e.repeat&&this.keys.has(e.code)&&(DIRECTION_ACTIONS.includes(action)||action==='jump'))return;
  if(this.renderer.overview&&(action==='map'||action==='escape')){this.chart();return;}
  if(action==='camera'&&this.renderer.cameraInputLocked&&!this.renderer.entryLoading&&!this.renderer.overview&&!this.getActor()?.dead){this.camera();return;}
  if(action==='escape'){void this.escape();return;}if(!this.enabled())return;this.keys.add(e.code);
  if(DIRECTION_ACTIONS.includes(action)||action==='jump'){this.walkTarget=null;this.renderer.walker.cancelRoute();if(action==='jump'&&!this.jumpHeld){this.jumpHeld=true;this.send?.({jump:true});}else this.send?.(this.mode==='p45'&&e.ctrlKey||this.hasRouteIntent?{cancelWalk:true}:{});return;}
  if(action?.startsWith('slot')){void this.useAction(Number(action.slice(4))-1);return;}
  const acts={interact:()=>{if(this.getState().self.boardingShipId)return this.interact();if(this.getActor().stationId){this.releaseAll();this.send?.({leaveStation:true});return;}const hit=this.hover;if(hit&&hit.kind!=='surface')return this.primary(hit);return this.interact();},secondary:()=>{const kind=shipObjects(this.getState().ships.find(s=>s.id===this.getActor().activeShipId)).find(o=>o.id===this.getActor().stationId)?.kind;this.send?.(kind==='anchor'?{anchorAction:'activate'}:kind==='rigging'?{toggleSail:true}:{autoTrim:true});},attack:()=>this.currentTarget&&this.dispatch({action:'attack',targetId:this.controlState.attackTarget===this.currentTarget?null:this.currentTarget}),chase:()=>this.dispatch({action:'chase',enabled:!this.controlState.chase}),attackClosest:()=>this.attackClosest(),nextTarget:()=>this.cycleTarget(1),previousTarget:()=>this.cycleTarget(-1),camera:this.camera,map:this.chart,backpack:()=>{const bag=this.getState().self.items.find(i=>i.slot==='backpack');if(bag)return this.open({kind:'inventory',parent:bag.uid});},character:()=>{const section=this.root.querySelector('.rpg-equipment').closest('section');section.scrollIntoView({block:'nearest'});section.querySelector('button')?.focus();},skills:()=>{const details=this.root.querySelector('[data-skills]').closest('details');details.open=!details.open;},spells:this.spellWindow,quests:()=>this.root.querySelector('[data-quests-tab]').click(),vessel:this.vessel,chat:()=>this.root.querySelector('#world-chat-input').focus()};
  if(acts[action])void acts[action]();else this.send?.({});
 }
 nearbyTargets(includeNpcs=false){
  const state=this.getState(),actor=this.getActor();
  if(!state||!actor)return [];
  const position=crew=>crew.water??crew.worldPosition??this.renderer.crewPosition(crew,state.ships.find(ship=>ship.id===crew.activeShipId),1);
  const origin=position(actor),targets=[];
  if(!origin)return targets;
  const add=(entity,kind,point)=>{
   if(!point||entity.dead||entity.hp<=0||Math.abs((point.z??0)-(origin.z??0))>=1.1)return;
   const distance=Math.hypot(point.x-origin.x,point.y-origin.y);
   if(distance<=8)targets.push({...entity,kind,point,distance,ui:'battle'});
  };
  for(const monster of state.monsters)add(monster,'creature',monster);
  if(includeNpcs)for(const npc of state.npcs??[])add({...npc,hp:100,maxHp:100},'npc',npc.point);
  for(const crew of state.crew)if(crew.id!==actor.id&&!crew.npc)add(crew,'player',position(crew));
  return targets.sort((a,b)=>a.distance-b.distance||a.id.localeCompare(b.id));
 }
 attackClosest(){
  const target=this.nearbyTargets().find(t=>t.kind==='creature'&&t.hostile);
  if(target)return this.primary(target);
 }
 cycleTarget(step){
  const list=this.nearbyTargets().filter(t=>t.kind==='creature'&&t.hostile);
  if(!list.length)return;
  const current=list.findIndex(t=>t.id===this.currentTarget);
  const index=current<0?(step<0?list.length-1:0):(current+step+list.length)%list.length;
  return this.select(list[index]);
 }
 refreshBattle(){
  const panel=this.root.querySelector('.rpg-battle'),targets=this.nearbyTargets(this.battleFilters.has('npc')).filter(t=>this.battleFilters.has(t.kind)),ids=new Set(targets.map(t=>t.id));
  const sort=this.root.querySelector('[data-battle-sort]').value,dir=Number(this.root.querySelector('[data-battle-direction]').value);
  targets.sort((a,b)=>dir*(sort==='name'?a.name.localeCompare(b.name):sort==='health'?a.hp/a.maxHp-b.hp/b.maxHp:a.distance-b.distance)||a.id.localeCompare(b.id));
  for(const [id,row] of this.battleRows)if(!ids.has(id)){row.remove();this.battleRows.delete(id);}
  const focus=panel.contains(document.activeElement)?document.activeElement:null;
  targets.forEach((target,index)=>{
   let row=this.battleRows.get(target.id);
   if(!row){
    row=el('div',undefined,'rpg-battle-row');
    const entry=button('',event=>{
     if(event.detail===0||event.pointerType==='touch')void this.click({button:0,hit:this.battleTargets.get(entry)});
    });
    row.append(entry);
    if(target.kind==='player')row.append(button('Trade',()=>this.trade(this.battleTargets.get(entry))));
    this.battleRows.set(target.id,row);
   }
   const entry=row.firstElementChild,label=target.name+' '+Math.ceil(target.hp)+'/'+target.maxHp;
   this.battleTargets.set(entry,target);
   if(entry.title!==label){entry.title=label;entry.setAttribute('aria-label',label);}
   if(entry.textContent!==target.name)entry.textContent=target.name;
   setCreatureHealth(entry,target.hp,target.maxHp);
   const portrait=this.picker.appearance?.native?.latest?.get(target.id)?.image;
   if(portrait&&!row.querySelector('canvas')){const icon=document.createElement('canvas');icon.width=icon.height=24;icon.getContext('2d').drawImage(portrait,0,0,24,24);row.append(icon);}
   entry.classList.toggle('is-selected',this.currentTarget===target.id);
   entry.classList.toggle('is-attacking',this.controlState.attackTarget===target.id);
   const before=panel.children[index]??null;
   if(before!==row)panel.insertBefore(row,before);
  });
  if(focus?.isConnected&&document.activeElement!==focus)focus.focus({preventScroll:true});
 }
 async escape(){const state=this.controlState,action=escapeAction({drag:this.gesture.active||Boolean(this.moveItem),useWith:Boolean(this.useWith),window:Boolean(this.context||this.panels.size),attacking:Boolean(state.attackTarget),routing:Boolean(state.pendingAction||state.followTarget||state.chasing||state.routing||this.walkTarget)});if(action==='cancel-gesture'){this.release();this.useWith=this.moveItem=null;return;}if(action==='close-window'){if(this.context)this.closeContext();else{const [id,panel]=[...this.panels].at(-1);panel.node.remove();this.panels.delete(id);await this.dispatch({action:'close-container',location:panel.location});}return;}if(action==='cancel-actions'){this.releaseAll();await this.dispatch({action:'cancel'});return;}this.showDialog('Game menu','The world continues while this menu is open.');this.root.querySelector('dialog').append(button('Controls',()=>this.settings()),button('Graphics',()=>this.root.querySelector('[data-settings]').click()));}
 sample(){
  if(!this.enabled()||typing(document.activeElement))return {};const held=heldMovement(this.config,this.mode,this.keys,{both:this.gesture.both}),actor=this.getActor();let moveX=held.right,moveY=held.forward;
  if(this.mode==='third'){moveX=Math.cos(this.bodyFacing)*held.forward+Math.sin(this.bodyFacing)*held.right;moveY=Math.sin(this.bodyFacing)*held.forward-Math.cos(this.bodyFacing)*held.right;}
  const station=actor.stationId,face=held.face??(this.mode==='third'?this.bodyFacing:null);return {moveX:station?0:moveX,moveY:station?0:moveY,run:held.run,jump:held.jump,...(actor.water?.swimming&&held.dive?{dive:true}:{}),...(face!==null?{lookYaw:face}:{}),forward:station?held.forward:0,turn:station?(held.right||held.turn):0,sails:station?held.forward:0,trim:station?(held.right||held.turn):0};
 }
 carried(item){const items=this.getState().self.items,seen=new Set();while(item&&item.parent!=='inventory'){if(item.parent==='depot'||seen.has(item.uid))return false;seen.add(item.uid);item=items.find(i=>i.uid===item.parent);}return Boolean(item);}
 async useAction(index){const action=this.actions[index];if(!action)return;if(action.text){if(action.send)return this.dispatch({action:'chat',text:action.text});const input=this.root.querySelector('#world-chat-input');input.value=action.text;input.focus();return;}if(action.spell){if(action.mode==='crosshair'){this.useWith={spell:action.spell,name:action.spell};return;}return this.dispatch({action:'cast',spellId:action.spell,targetId:action.mode==='self'?this.getActor().id:this.currentTarget});}const item=this.getState().self.items.find(i=>String(i.type)===String(action.type)&&this.carried(i));if(item){if(action.mode==='crosshair'){this.useWith={uid:item.uid,name:this.definitions.get(String(item.type))?.name};return;}if(action.mode==='self'&&['food','potion','heal','mana','toggle'].some(k=>this.definitions.get(String(item.type))?.[k]))return this.primary({kind:'item',item,uid:item.uid,type:item.type,location:{kind:'inventory',parent:item.parent},revision:this.getState().self.inventoryRevision});if(action.mode==='target'||action.mode==='self')return this.dispatch({action:'use-with',uid:item.uid,target:{kind:'creature',id:action.mode==='self'?this.getActor().id:this.currentTarget}});return this.primary({kind:'item',item,uid:item.uid,type:item.type,location:{kind:'inventory',parent:item.parent},revision:this.getState().self.inventoryRevision});}this.notice('You do not carry that item.');}
 bindAction(index,value){this.actions=migrateActions(this.actions.map((old,i)=>i===index?value:old));this.saveActions();this.refreshActions();}
 hotkeySettings(){this.showDialog('Hotkeys','Configure item, spell or local-chat actions. Targeted actions still use server reach and inventory checks.');const dialog=this.root.querySelector('dialog');for(let i=0;i<12;i++){const value=this.actions[i],row=el('div',undefined,'rpg-service-row'),kind=el('select'),text=el('input'),mode=el('select'),send=el('input');for(const k of ['empty','item','spell','text'])kind.add(new Option(k,k));kind.value=value?.text?'text':value?.spell?'spell':value?.type?'item':'empty';kind.setAttribute('aria-label','Slot '+(i+1)+' action');text.value=value?.text??value?.spell??value?.type??'';text.maxLength=220;text.setAttribute('aria-label','Slot '+(i+1)+' value');for(const k of ['automatic','self','target','crosshair'])mode.add(new Option(k,k));mode.value=value?.mode??'automatic';mode.setAttribute('aria-label','Slot '+(i+1)+' targeting');send.type='checkbox';send.checked=value?.send===true;send.setAttribute('aria-label','Send slot '+(i+1)+' text immediately');row.append(el('span','F'+(i+1)),kind,text,mode,send,button('Save',()=>{const content=text.value.trim(),v=kind.value==='empty'?null:kind.value==='text'?{text:content,send:send.checked}:{[kind.value==='spell'?'spell':'type']:kind.value==='item'&&/^\d+$/.test(content)?Number(content):content,...(mode.value!=='automatic'?{mode:mode.value}:{})};this.bindAction(i,v);this.notice('Hotkey '+(i+1)+' saved.');}));dialog.append(row);}}
 assignAction(value){this.showDialog('Assign action','Choose an action slot.');for(let i=0;i<12;i++)this.root.querySelector('dialog').append(button('Slot '+(i+1),()=>{this.bindAction(i,value);this.closeDialog();}));}
 refreshActions(){this.refreshHints();this.root.querySelector('.world-hotkeys').replaceChildren(...this.actions.map((value,i)=>{const name=value?.text?.slice(0,20)??value?.spell??(value?.type?this.definitions.get(String(value.type))?.name??'Item':'Empty'),b=button(bindingLabel(this.config,this.mode,'slot'+(i+1))+' · '+name,()=>void this.useAction(i));b.title='Action slot '+(i+1)+' · right-click to clear';b.oncontextmenu=e=>{e.preventDefault();this.bindAction(i,null);};return b;}));}
 refreshHints(){this.canvas.setAttribute('aria-label','World. '+['north','south','west','east'].map(a=>this.label(a)).join(', ')+' move. '+this.label('run')+' runs. '+this.label('jump')+' jumps. '+this.label('interact')+' interacts. '+this.label('camera')+' changes view. '+this.label('attackClosest')+' attacks the closest hostile. Right-click attacks, opens and uses.');for(const [selector,action]of [['[data-view]','camera'],['[data-chart]','map'],['[data-quests-tab]','quests'],['[data-spells-tab]','spells'],['[data-ship-tab]','vessel']]){const node=this.root.querySelector(selector);if(node)node.title=node.textContent+' · '+bindingLabel(this.config,this.mode,action);}}
 saveConfig(){this.refreshHints();localStorage.setItem(CONTROLS_KEY,JSON.stringify(this.config));this.applyCameraSettings();this.refreshActions();}
 settings(){
  this.showDialog('Controls','P45 3D: right-click attacks, opens and uses. 3D: drag left to orbit, drag right to turn; idle mouse movement keeps the camera still. Drag items between containers or onto reachable ground. Ctrl moves all; Shift moves one.');
  const dialog=this.root.querySelector('dialog');dialog.append(el('p','Shift-click looks; Ctrl-right-click opens context actions. In P45 3D both buttons look, while 3D both buttons move forward. The wheel zooms in free 3D and scrolls over panels.'),el('p','Tab selects without attacking. X starts or stops attacks; R toggles Stand/Chase. Manual movement pauses pursuit. Escape cancels dragging or Use With, then closes windows, then stops combat/routing, then opens the menu.'));const modeSelect=el('select');modeSelect.setAttribute('aria-label','Control profile');modeSelect.add(new Option('P45 3D','p45'));modeSelect.add(new Option('3D','third'));modeSelect.value=this.settingsMode??this.mode;dialog.append(modeSelect);const table=el('div',undefined,'world-bindings');dialog.append(table);
  dialog.append(button('Hotkeys',()=>this.hotkeySettings()));
  const render=()=>{this.settingsMode=modeSelect.value;table.replaceChildren(...Object.entries(this.config[this.settingsMode]).map(([action])=>{const row=el('div',undefined,'rpg-service-row'),bind=button(bindingLabel(this.config,this.settingsMode,action),()=>{this.captureBinding={mode:this.settingsMode,action};bind.textContent='Press a key (Esc clears)…';});row.append(el('span',ACTION_LABELS[action]??'Action '+action.slice(4)),bind);return row;}));};modeSelect.onchange=render;render();
  const sensitivity=el('input');sensitivity.type='range';sensitivity.min='.1';sensitivity.max='4';sensitivity.step='.1';sensitivity.value=String(this.config.sensitivity);sensitivity.setAttribute('aria-label','Mouse sensitivity');sensitivity.oninput=()=>{this.config.sensitivity=Number(sensitivity.value);this.saveConfig();};const invert=el('input');invert.type='checkbox';invert.checked=this.config.invertY;invert.onchange=()=>{this.config.invertY=invert.checked;this.saveConfig();};const label=el('label','Invert camera Y ');label.append(invert);dialog.append(el('p','Mouse sensitivity'),sensitivity,label,button('Reset this profile',()=>{this.config[this.settingsMode]=defaultControls()[this.settingsMode];this.saveConfig();render();}));
 }
 update(now=performance.now()){
  const dt=Math.min(.05,Math.max(0,(now-(this.lastFrame??now))/1000));this.lastFrame=now;const state=this.getState(),actor=this.getActor();if(!state||!actor)return;if(this.renderer.overview){this.hover=null;for(const node of [this.hint,this.useHint,this.stationHint,this.selectedRing,this.attackRing])node.hidden=true;return;}this.picker.frame(state,actor);
  if(this.lastMode!==this.mode){this.lastMode=this.mode;this.release();this.bodyFacing=actor.facing??this.bodyFacing;this.refreshActions();}
  const held=heldMovement(this.config,this.mode,this.keys);if(this.mode==='third'&&held.turn&&!actor.stationId&&this.enabled()){this.bodyFacing-=held.turn*dt*2.4;this.renderer.cameraController.yaw=this.bodyFacing-Math.PI/2;}
  if(this.pointer&&!this.gesture.active&&this.enabled()&&document.elementFromPoint(this.pointer.clientX,this.pointer.clientY)===this.canvas){this.hover=this.picker.pick(this.pointer.x,this.pointer.y,!this.useWith&&!this.moveItem&&!this.modifierHeld);this.canvas.style.cursor=this.useWith?'crosshair':this.hover?.movable?'grab':this.hover?.kind==='surface'?'default':'pointer';}else this.hover=null;
  this.hint.hidden=!this.hover||this.hover.kind==='surface';this.hint.textContent=this.hover?.name??'';this.useHint.hidden=!this.useWith;this.useHint.textContent=this.useWith?'Use '+(this.useWith.name??'item')+' with a target · '+this.label('escape')+' cancels':'';
  const controls=this.controlState;this.chaseButton.title=(controls.chase?'Chase':'Stand')+' · '+bindingLabel(this.config,this.mode,'chase');
  const target=[...state.monsters,...state.npcs,...state.crew].find(t=>t.id===this.currentTarget);this.targetPanel.hidden=!target;if(target)this.targetPanel.textContent=target.name+(target.maxHp?' · '+Math.ceil(target.hp)+' / '+target.maxHp:'');
  for(const [id,node]of [[this.currentTarget,this.selectedRing],[controls.attackTarget,this.attackRing]]){const t=[...state.monsters,...state.crew].find(v=>v.id===id),p=t?(t.worldPosition??{x:t.x,y:t.y,z:t.z}):null;node.hidden=!p;if(p){const point=this.picker.point(p),next=this.picker.point({...p,x:p.x+1}),size=Math.max(12,Math.min(150,Math.hypot(next.x-point.x,next.y-point.y)));node.style.width=node.style.height=Math.round(size)+'px';node.style.left=point.x+'px';node.style.top=point.y+'px';}}
  const station=shipObjects(state.ships.find(s=>s.id===actor.activeShipId)).find(o=>o.id===actor.stationId);this.stationHint.hidden=!station;this.stationHint.textContent=station?(station.label??station.kind)+' · '+['north','south','west','east'].map(action=>this.label(action)).join(', ')+' operate · '+bindingLabel(this.config,this.mode,'interact')+' leave · '+bindingLabel(this.config,this.mode,'secondary')+' station action'+(station.kind==='cannon'?' · left-click fire':''):'';
 }
 dispose(){this.disposed=true;this.release();this.closeContext();this.listeners.forEach(off=>off());this.targetPanel.remove();this.selectedRing.remove();this.attackRing.remove();this.hint.remove();this.useHint.remove();this.stationHint.remove();}
}
