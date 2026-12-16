import {SHIPYARD_SHOP,SHIPYARD_SAIL_MODELS,CHAIN_PRICE,boatLayout,checkBoat,convertBoat,expandBoat,equipmentLabel,editBoat,canStoreEquipment,requireSteeringWheel,MAX_SHIPYARD_EDITS} from './campaign-shipyard.mjs';
import {SHIP_LIMITS,DECK_LEVELS,constructionArea,areaExpansionCost,sailTierAllowed} from './ship-construction.mjs';
import {fittingItem,fittingElevation} from './ship-classes.mjs';
import {ShipWarsRenderer} from './renderer.mjs';
import {deckHeightIndex} from './deck-geometry.mjs';
import {constructionCutaway,constructionPieceVisible,shipPieceLayer,shipPieceUpperSlice} from './construction-view.mjs';
import {startFrameLoop} from './frame-loop.mjs';
import {pirateIcon} from './pirate-ui.mjs';

const gold=n=>n.toLocaleString('en-US');
const button=(text,onclick)=>{const b=document.createElement('button');b.type='button';b.textContent=text;b.onclick=onclick;return b;};
export function campaignShipyard({profile,painter,onCommand,onClose,currency="gold",heading=null,unarmed=false}){
 const element=document.createElement('div');let draft=structuredClone(profile),operations=[],serial=0,view,disposed=false,pending=false;
 const showError=error=>{if(!disposed)view.element.querySelector('.cp-yard-error').textContent=error.message;};
 function requestLeave(action=onClose){
  if(pending)return;if(!operations.length){action();return;}
  const dialog=document.createElement('dialog');dialog.className='cp-confirm';dialog.setAttribute('aria-label','Unsaved ship changes');
  dialog.innerHTML='<h2>Keep your ship changes?</h2><p>Your ship has unsaved changes. Save before returning, or discard this draft.</p>';
  dialog.append(button('Keep editing',()=>dialog.close()),button('Discard changes',()=>{dialog.close();action();}));
  dialog.onclose=()=>dialog.remove();element.append(dialog);dialog.showModal();
 }
 async function save(){
  if(pending)return;
  try{requireSteeringWheel(draft.boat);pending=true;element.inert=true;
   if(operations.length)await onCommand({action:'shipyard-save',campaignId:profile.id,revision:profile.revision,operations});
   onClose();
  }catch(error){showError(error);}finally{pending=false;element.inert=false;}
 }
 async function edit(command){
  if(pending||disposed)return;
  if(operations.length>=MAX_SHIPYARD_EDITS)throw Error('Save your ship before making more edits.');
  const id='draft-'+ ++serial,result=command.action==='convert'?{boat:convertBoat(draft.boat),cost:0}:editBoat(draft.boat,command,id);
  if(result.cost>draft.gold)throw Error('Not enough '+currency+'.');
  const operation={...command,...(command.action==='buy'?{draftId:id}:{})};
  if(operations.length+1===MAX_SHIPYARD_EDITS)requireSteeringWheel(result.boat);
  if(new TextEncoder().encode(JSON.stringify({operations:[...operations,operation]})).length>7400)throw Error('Save your ship before making more edits.');
  draft={...draft,boat:result.boat,gold:draft.gold-result.cost};operations=[...operations,operation];render();
 }
 function render(){
  view?.dispose();view=shipyardView({profile:draft,painter,onCommand:edit,onClose:save,currency,heading,unarmed});
  const header=view.element.querySelector('header');
  const status=document.createElement('small');status.textContent=operations.length?'Unsaved changes':'Ship saved';status.setAttribute('role','status');header.querySelector('div').append(status);
  view.element.querySelector('[data-close]').textContent='Save ship & return →';
  const discard=button(operations.length?'Discard changes':'Return to port',()=>requestLeave());discard.dataset.discard='';header.append(discard);
  try{requireSteeringWheel(draft.boat);}catch(error){view.element.querySelector('.cp-yard-error').textContent=error.message;}
  element.replaceChildren(view.element);
 }
 render();return {element,campaignId:profile.id,requestLeave,get dirty(){return operations.length>0;},dispose(){disposed=true;view.dispose();element.remove();}};
}
function shipyardView({profile,painter,onCommand,onClose,currency,heading,unarmed}){
 const root=document.createElement('section');root.className='cp-screen cp-yard';root.setAttribute('aria-label','Shipyard');
 root.innerHTML=`<header><div><small>CAMPAIGN ${profile.slot} · SHIPYARD</small><h1>Build your next victory.</h1></div><strong>${gold(profile.gold)} ${currency}</strong><button data-close>Return to port →</button></header><div class="cp-yard-layout"><div class="cp-yard-stage"><div class="cp-deck-views" role="group" aria-label="Deck view"></div><canvas aria-label="Ship in P45. Select a deck, then drag equipment to place it."></canvas><span class="cp-yard-size"></span><div class="cp-yard-zoom"></div></div><aside><section><h2>Expand hull</h2><p data-area></p><div data-expand></div><small>Area prices double every 25 m², including upper decks.</small></section><section><h2>Deck layout</h2><div data-decks></div></section><section><h2>Equipment</h2><div data-shop></div></section><section><h2>Your inventory</h2><div class="cp-inventory"></div></section><section class="cp-placement" hidden><h2 data-selected></h2><label class="cp-level-field">Install on<select data-level aria-label="Equipment deck"><option value="0">Lower / main deck</option><option value="1">Upper deck</option></select></label><div class="cp-coordinate-fields"><label>X<input data-x type="number" step=".25"></label><label>Y<input data-y type="number" step=".25"></label></div><p>Drag to place · R rotates 15°</p><div data-rotate></div><div data-rig></div><output data-validity role="status"></output><div data-placement-actions></div></section></aside></div><output class="cp-yard-error" role="alert"></output>`;
 if(heading)root.querySelector('header small').textContent=heading;
 const q=s=>root.querySelector(s),canvas=q('canvas'),ctx=canvas.getContext('2d');
 let selected=null,placement=null,pending=false,dragging=false,panning=false,disposed=false,unit=32,zoom=1,viewDeck=0,origin={x:0,y:0},lastPointer=null,checkTimer;
 const pan={x:0,y:0},conversion=profile.boat.version!==3,boat=conversion?convertBoat(profile.boat):profile.boat,layout=boatLayout(boat),multi=Boolean(layout.construction);
 const area=constructionArea(boat.length,boat.width,boat.deckMode??'open');
 q('[data-area]').textContent=`${area.toLocaleString('en-US')} m² · next m² ${gold(areaExpansionCost(area,area+1,boat.growthBaseArea??29))} ${currency}`;
 q('header>strong').insertAdjacentHTML('afterbegin',pirateIcon('coins'));q('[data-close]').onclick=onClose;canvas.tabIndex=0;
 const previewShip={id:'campaign-yard',team:'yard',classId:'custom',layout,x:0,y:0,heading:0};
 const project=(x,y,z=.85)=>({x:origin.x+(x-z*.5)*unit,y:origin.y-(y+z*.5)*unit});
 const deckView={ctx,project:(...p)=>project(...p),blueprints:new Map([['campaign-yard',{parts:layout.structures,deckHeights:deckHeightIndex(layout.structures)}]])};
 const send=async command=>{if(pending)return;pending=true;root.setAttribute('aria-busy','true');try{await onCommand(command);}catch(error){q('.cp-yard-error').textContent=error.message;}finally{pending=false;root.removeAttribute('aria-busy');}};
 if(conversion){const notice=document.createElement('section');notice.className='cp-conversion';notice.append(document.createTextNode('Pointed-bow conversion preview. Owned equipment and gold are preserved.'),button('Apply boat conversion',()=>send({action:'convert'})));q('aside').prepend(notice);}
 for(const [axis,label]of [['length','Length'],['width','Width']]){
  const capped=boat[axis]>=SHIP_LIMITS[axis],cost=capped?0:expandBoat(boat,axis).cost;
  const b=button(capped?`${label} limit · ${SHIP_LIMITS[axis]} m`:`+${axis==='width'?2:1} ${label} · ${gold(cost)} ${currency}`,()=>send({action:'expand',axis}));
  b.dataset.expand=axis;b.disabled=conversion||capped||profile.gold<cost;q('[data-expand]').append(b);
 }
 for(const [mode,label]of [['raised','Raised bow & stern'],['two-deck','Full upper deck']]){
  const available=boat.length>=11&&boat.width>=5,current=boat.deckMode??'open',already=current===mode||current==='two-deck',cost=available&&!already?areaExpansionCost(area,constructionArea(boat.length,boat.width,mode),boat.growthBaseArea??29):0;
  const b=button(already?`${label} · built`:available?`${label} · ${gold(cost)} ${currency}`:`${label} · requires 11 × 5 m`,()=>send({action:'deck',mode}));
  b.dataset.deckMode=mode;b.disabled=conversion||!available||already||profile.gold<cost;q('[data-decks]').append(b);
 }
 for(const [kind,item]of Object.entries(SHIPYARD_SHOP)){
  const count=boat.items.filter(i=>i.kind===kind).length,b=button(`+ ${item.label} · ${gold(item.price)} ${currency} (${count}/${item.limit})`,()=>send({action:'buy',kind}));
  b.dataset.buy=kind;b.disabled=conversion||count>=item.limit||profile.gold<item.price;q('[data-shop]').append(b);
 }
 function setView(deck){viewDeck=deck;for(const b of q('.cp-deck-views').children)b.setAttribute('aria-pressed',String(b.dataset.viewDeck===(deck===null?'all':String(deck))));}
 for(const [value,label]of [[0,'Lower deck'],[1,'Upper deck'],[null,'Exterior']]){
  const b=button(label,()=>setView(value));b.dataset.viewDeck=value===null?'all':String(value);b.disabled=value===1&&!multi;q('.cp-deck-views').append(b);
 }setView(0);
 q('.cp-yard-zoom').append(button('−',()=>zoom=Math.max(.5,zoom/1.2)),button('Fit ship',()=>{zoom=1;pan.x=pan.y=0;}),button('+',()=>zoom=Math.min(3,zoom*1.2)));
 const fittingPart=f=>({...f,kind:f.model,model:f.model,z:fittingElevation(f,previewShip)+(fittingItem(f.model).kind==='helm'?.1:fittingItem(f.model).kind==='cannon'?.15:0)});
 const installed=layout.fittings.map(f=>{const p=fittingPart(f);if(fittingItem(f.model).kind==='rudder')p.model=p.kind='construction-rudder-large';return p;});
 const fitParts=[...layout.structures,...installed];
 let lx=Infinity,ly=Infinity,hx=-Infinity,hy=-Infinity;
 for(const p of fitParts){
  const model=painter.models?.get(p.model??p.kind)?.model,screen={x:p.x-p.z*.5,y:-p.y-p.z*.5};
  if(model){lx=Math.min(lx,screen.x-model.options.x/32);hx=Math.max(hx,screen.x+(model.width-model.options.x)/32);ly=Math.min(ly,screen.y-model.options.y/32);hy=Math.max(hy,screen.y+(model.height-model.options.y)/32);}
  else{lx=Math.min(lx,screen.x-.6);hx=Math.max(hx,screen.x+.6);ly=Math.min(ly,screen.y-.6);hy=Math.max(hy,screen.y+.6);}
 }
 function validatePlacement(){
  if(!selected||disposed)return;const candidate=structuredClone(boat);candidate.items.find(i=>i.id===selected.id).placement={...placement};
  const checked=checkBoat(candidate,{draft:true,unarmed});q('[data-validity]').textContent=conversion?'Convert the boat first.':checked.ready?`${placement.rotation}° · Valid position`:checked.error??checked.reason;
  q('[data-validity]').dataset.valid=String(checked.ready&&!conversion);q('[data-fix]').disabled=conversion||!checked.ready||pending;
 }
 function updatePlacement(immediate=true){
  if(!selected)return;q('[data-x]').value=placement.x;q('[data-y]').value=placement.y;q('[data-level]').value=placement.deck??0;
  q('[data-store]').disabled=!canStoreEquipment(selected)||!selected.placement;
  const chain=q('[data-chain]');chain.hidden=selected.kind!=='harpoon';chain.disabled=selected.chain||profile.gold<CHAIN_PRICE;
  clearTimeout(checkTimer);if(immediate)validatePlacement();else{q('[data-fix]').disabled=true;q('[data-validity]').textContent='Checking placement…';checkTimer=setTimeout(validatePlacement,120);}
 }
 function choose(item){
  selected=item;placement={...(item.placement??{x:0,y:0,rotation:0}),deck:item.kind==='rudder'?0:item.placement?.deck??(viewDeck===1?1:0)};setView(placement.deck);
  q('.cp-placement').hidden=false;q('[data-selected]').textContent=equipmentLabel(item);q('[data-level]').disabled=!multi||item.kind==='rudder';
  for(const b of root.querySelectorAll('[data-item]'))b.setAttribute('aria-pressed',String(b.dataset.item===item.id));
  q('[data-rig]').replaceChildren();
  if(item.kind==='sail'){
   const select=document.createElement('select');select.setAttribute('aria-label','Sail model');
   const owned=new Set([item.model,...(item.ownedModels??[])]);
   for(const model of SHIPYARD_SAIL_MODELS){const definition=fittingItem(model),option=new Option(`${definition.name} · ${owned.has(model)?'owned':gold(SHIPYARD_SHOP.sail.price)+' '+currency}`,model);option.disabled=!sailTierAllowed(boat,definition.tier??1);select.add(option);}
   select.value=item.model;const apply=button('Equip selected rig',()=>send({action:'model',itemId:item.id,model:select.value}));apply.dataset.equipRig='';q('[data-rig]').append(select,apply);
  }
  updatePlacement();
 }
 for(const item of boat.items){
  const b=button(`${equipmentLabel(item)}${item.chain?' ⛓':''} · ${item.placement?(item.placement.deck===1?'Upper deck':'Lower deck'):'Stored'}`,()=>choose(item));b.dataset.item=item.id;b.setAttribute('aria-pressed','false');
  const image=new Image(32,32);image.className='pirate-ui-equipment';image.alt='';image.src=new URL('../assets/'+fittingItem(item.model).preview,import.meta.url);b.prepend(image);q('.cp-inventory').append(b);
 }
 q('[data-level]').onchange=e=>{if(selected){placement.deck=Number(e.target.value);setView(placement.deck);updatePlacement();}};
 const rotate=n=>{if(placement){placement.rotation=(placement.rotation+n+360)%360;updatePlacement();}};
 q('[data-rotate]').append(button('↶ −15°',()=>rotate(-15)),button('↷ +15°',()=>rotate(15)));
 const fix=button('Confirm placement',()=>send({action:'place',itemId:selected.id,placement:{...placement}}));fix.dataset.fix='';
 const store=button('Store',()=>send({action:'store',itemId:selected.id}));store.dataset.store='';
 const chain=button(`Install chain · ${gold(CHAIN_PRICE)} ${currency}`,()=>send({action:'chain',itemId:selected.id}));chain.dataset.chain='';
 q('[data-placement-actions]').append(fix,store,chain,button('Cancel placement',()=>{selected=placement=null;q('.cp-placement').hidden=true;clearTimeout(checkTimer);}));
 for(const axis of ['x','y'])q(`[data-${axis}]`).onchange=e=>{if(selected){placement[axis]=Math.round(Number(e.target.value)*4)/4;updatePlacement();}};
 root.addEventListener('keydown',e=>{if(e.key.toLowerCase()==='r'&&!e.target.closest('input,select,textarea')){e.preventDefault();e.stopPropagation();rotate(e.shiftKey?-15:15);}});
 const pointer=e=>{const r=canvas.getBoundingClientRect();return {x:(e.clientX-r.left)*canvas.width/r.width,y:(e.clientY-r.top)*canvas.height/r.height};};
 function move(e){const p=pointer(e);if(panning&&lastPointer){pan.x+=p.x-lastPointer.x;pan.y+=p.y-lastPointer.y;lastPointer=p;return;}if(!dragging||!selected)return;
  const z=DECK_LEVELS[placement.deck??0];placement.x=Math.round(((p.x-origin.x)/unit+z*.5)*4)/4;placement.y=Math.round((-(p.y-origin.y)/unit-z*.5)*4)/4;updatePlacement(false);
 }
 canvas.onpointerdown=e=>{
  const p=pointer(e);if(e.button===1||e.shiftKey){panning=true;lastPointer=p;canvas.setPointerCapture(e.pointerId);return;}
  const hit=installed.filter(i=>viewDeck===null||(i.deck??0)===viewDeck).map(i=>({item:boat.items.find(v=>v.id===i.id),d:Math.hypot(project(i.x,i.y,i.z).x-p.x,project(i.x,i.y,i.z).y-p.y)})).sort((a,b)=>a.d-b.d)[0];
  if(hit?.d<unit*.65)choose(hit.item);if(!selected)return;canvas.focus({preventScroll:true});dragging=true;canvas.setPointerCapture(e.pointerId);move(e);
 };
 canvas.onpointermove=move;canvas.onpointerup=canvas.onpointercancel=()=>{dragging=panning=false;lastPointer=null;};
 canvas.onwheel=e=>{e.preventDefault();zoom=Math.max(.5,Math.min(3,zoom*Math.exp(-e.deltaY*.001)));};
 const stop=startFrameLoop(()=>{
  if(disposed||!root.isConnected)return;const r=canvas.getBoundingClientRect(),w=Math.round(r.width),h=Math.round(r.height);if(!w||!h)return;
  if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
  unit=Math.min((w-48)/Math.max(1,hx-lx),(h-48)/Math.max(1,hy-ly))*zoom;origin={x:w/2-(lx+hx)*unit/2+pan.x,y:h/2-(ly+hy)*unit/2+pan.y};
  ctx.clearRect(0,0,w,h);ctx.imageSmoothingEnabled=false;deckView.width=w;deckView.height=h;
  const viewer=viewDeck===0?{team:'yard',local:{z:DECK_LEVELS[0]}}:viewDeck===1?{team:'yard',local:{z:DECK_LEVELS[1]}}:null;
  q('.cp-yard-size').textContent=`${boat.length} × ${boat.width} m · ${area.toLocaleString('en-US')} m² · ${viewDeck===null?'Exterior':viewDeck===1?'Upper deck':'Lower deck'} · Shift-drag to pan`;
  const parts=[...layout.structures.map(p=>p.kind==='deck'?p:{...p,model:p.kind,structural:true}),...installed.filter(p=>p.id!==selected?.id)];
  if(selected){const p=fittingPart({...placement,model:selected.model});parts.push({...p,id:selected.id,model:selected.kind==='rudder'?'construction-rudder-large':p.model,ghost:true});}
  if(!constructionCutaway(previewShip,viewer))for(const p of [...parts]){const minHeight=shipPieceUpperSlice(p,previewShip,painter.models.get(p.model)?.model);if(minHeight!==null)parts.push({...p,minHeight});}
  parts.sort((a,b)=>(a.minHeight!==undefined?0:shipPieceLayer(a,previewShip))-(b.minHeight!==undefined?0:shipPieceLayer(b,previewShip))||b.y-a.y);
  for(const p of parts){if(viewDeck!==null&&!constructionPieceVisible(p,previewShip,viewer))continue;
   if(p.kind==='deck'){ShipWarsRenderer.prototype.drawDeck.call(deckView,previewShip,p,1);continue;}
   const screen=project(p.x,p.y,p.z);painter.draw(ctx,p.model,p.rotation,screen.x,screen.y,unit/32,p.ghost?.65:1,'campaign-yard-'+(p.id??`${p.kind}:${p.x}:${p.y}`)+(p.minHeight!==undefined?':above':''),p.model,null,[],false,null,null,p.minHeight??null);}
  if(selected){const p=project(placement.x,placement.y,DECK_LEVELS[placement.deck??0]);ctx.strokeStyle=q('[data-validity]').dataset.valid==='true'?'#7de4b6':'#fa9b83';ctx.lineWidth=2;ctx.strokeRect(p.x-unit*.5,p.y-unit*.5,unit,unit);}
 },{maxFps:10});
 return {element:root,dispose(){disposed=true;clearTimeout(checkTimer);stop();root.remove();}};
}
