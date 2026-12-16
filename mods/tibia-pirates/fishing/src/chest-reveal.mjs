import {compileSurfaceModel,renderSurfaceModel} from '../../naval/src/surface-compat.mjs';
import {cardForSpecies} from '../../naval/src/marine-cards.mjs';
import {REWARD_COLORS,reducedMotion,rewardBurst} from '../../naval/src/reward-effects.mjs';

/** Split fittings at the hinge so both halves retain the original closed chest's geometry. */
export function chestRecipe(source,opening){
 const model=structuredClone(source),angle=-opening*Math.PI*.48,hinge={y:9,z:13},parts=[];
 for(const original of model.scene.parts){
  const low=original.z-original.sz/2,high=original.z+original.sz/2;
  const split=original.kind==='Cube'&&low<hinge.z&&high>hinge.z;
  const pieces=split?[{...original,z:(low+hinge.z)/2,sz:hinge.z-low},{...original,id:original.id+'-lid',z:(high+hinge.z)/2,sz:high-hinge.z}]:[original];
  for(const part of pieces){if(part.z>=hinge.z){const y=part.y-hinge.y,z=part.z-hinge.z;part.y=hinge.y+y*Math.cos(angle)-z*Math.sin(angle);part.z=hinge.z+y*Math.sin(angle)+z*Math.cos(angle);part.rx+=angle*180/Math.PI;}parts.push(part);}
 }
 Object.assign(model,{width:192,height:160});Object.assign(model.options,{scale:3.4,x:96,y:128});model.scene.parts=parts;return model;
}
export function mountChestReveal({element,play=()=>{},drawCreature=null}){
 let voyage=null,receipts=[],opened=new Set(),index=0,timer,disposed=false,cleanup=()=>{},frames=new Map(),chest,generation=0,milliseconds=0;
 const q=s=>element.querySelector(s);
 element.innerHTML='<div class="dw-chest-head"><div><small>YOUR SHARE OF THE HAUL</small><h3>Treasure from the deep.</h3></div><span data-chest-progress></span></div><div class="dw-chest-stage"><div class="dw-chest-light"></div><canvas width="192" height="160" aria-label="Ironbound reward chest"></canvas><div class="dw-chest-reward" aria-live="polite"></div></div><output class="dw-chest-status" role="status"></output><div class="dw-chest-actions"><button data-open-next class="pirates-primary">Open next</button><button data-reveal-all>Reveal all</button><button data-skip>Skip animation</button></div><div class="dw-chest-receipts"></div>';
 const ready=fetch(new URL('../../naval/assets/damage/sources/treasure-chest-model.json',import.meta.url)).then(r=>{if(!r.ok)throw Error('Chest artwork unavailable');return r.json();}).then(model=>{if(disposed)return;chest=model;if(opened.has(index))paint(1);}).catch(()=>{if(!disposed)q('canvas').hidden=true;});
 const show=(tag,text)=>{const node=document.createElement(tag);node.textContent=text;return node;};
 function paint(progress){if(!chest||disposed)return;const key=Math.round(progress*10);if(!frames.has(key)){const start=performance.now();const {pixels,width,height}=renderSurfaceModel(compileSurfaceModel(chestRecipe(chest,key/10)),0);frames.set(key,{pixels,width,height});milliseconds+=performance.now()-start;}const frame=frames.get(key);q('canvas').getContext('2d').putImageData(new ImageData(frame.pixels,frame.width,frame.height),0,0);}
 function updateList(){
  q('[data-chest-progress]').textContent=`${opened.size} / ${receipts.length} opened`;
  q('[data-open-next]').disabled=opened.size===receipts.length;q('[data-reveal-all]').disabled=opened.size===receipts.length;
  const list=q('.dw-chest-receipts');list.replaceChildren();for(const [i,c]of receipts.entries()){const card=cardForSpecies(c.cardId),species=cardForSpecies(c.speciesId);const row=document.createElement('div');row.append(show('span',species?.species??c.speciesId),show('strong',opened.has(i)?`${c.coins} coins${card?' · '+card.name:''}`:'Chest ready'));list.append(row);}
 }
 function finish(){
  generation++;clearTimeout(timer);cleanup();const receipt=receipts[index];if(!receipt||disposed)return;
  opened.add(index);element.classList.add('is-open');paint(1);const reward=q('.dw-chest-reward'),card=cardForSpecies(receipt.cardId);reward.replaceChildren(show('strong','+'+receipt.coins+' coins'));
  if(card){element.style.setProperty('--reward-color',REWARD_COLORS[card.rarity]);const face=document.createElement('article');face.className='dw-marine-reward';face.append(show('small',card.rarity.toUpperCase()+' MARINE CARD'));if(drawCreature){const portrait=document.createElement('canvas');portrait.width=384;portrait.height=224;portrait.setAttribute('aria-label',card.species+' marine card');drawCreature(portrait,card.speciesId);face.append(portrait);}face.append(show('h4',card.name),show('p',card.description),show('b',receipt.newCard?'NEW CARD':receipt.copies?`+1 · ${receipt.copies} copies owned`:'Marine card found'));reward.append(face);}
  else reward.append(show('p','Fishing coins added to your wallet.'));
  cleanup=rewardBurst(q('.dw-chest-stage'),card?.rarity??'legendary');play(card?'ui.unlock':'ui.reward');q('.dw-chest-status').textContent=opened.size===receipts.length?'All rewards are safely recorded.':'Open the next creature’s chest.';q('[data-skip]').disabled=true;updateList();
 }
 async function openNext(){
  const current=++generation;clearTimeout(timer);cleanup();index=receipts.findIndex((_,i)=>!opened.has(i));if(index<0)return;
  element.classList.remove('is-open');q('.dw-chest-reward').replaceChildren();q('[data-open-next]').disabled=true;q('[data-reveal-all]').disabled=true;q('[data-skip]').disabled=false;q('.dw-chest-status').textContent='Opening your chest…';
  await ready;if(disposed||current!==generation)return;if(reducedMotion()){finish();return;}
  let frame=0;const step=()=>{if(disposed||current!==generation)return;paint(frame/10);if(frame++<10)timer=setTimeout(step,75);else finish();};step();
 }
 q('[data-open-next]').onclick=openNext;q('[data-skip]').onclick=finish;
 q('[data-reveal-all]').onclick=()=>{clearTimeout(timer);for(let i=0;i<receipts.length;i++)opened.add(i);index=receipts.length-1;finish();};
 return {update(id,personal){if(!personal||id===voyage)return;voyage=id;receipts=personal.chests;opened=new Set();updateList();if(receipts.length)void openNext();},get stats(){return {frames:frames.size,bytes:frames.size*192*160*4,milliseconds};},dispose(){disposed=true;generation++;clearTimeout(timer);cleanup();frames.clear();}};
}
