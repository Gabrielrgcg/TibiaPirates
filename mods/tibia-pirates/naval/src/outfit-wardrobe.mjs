import {characterOutfit,RIGGED_OUTFITS} from './outfit-catalog.mjs';
import {loadHeroAppearances,actorAppearance} from './hero-appearance.mjs';
import {DEFAULT_PLAYER_COLORS} from './player-colors.mjs';
import {outfitColor} from '../vendor/tibiaweb/tibia-sprites.mjs';
/** Local captain wardrobe; hosted characters continue through TFS's authoritative wardrobe. */
export function mountOutfitWardrobe({parent,current,save}){
 const style=document.createElement('link');style.rel='stylesheet';style.href=new URL('../web/outfit-wardrobe.css',import.meta.url);document.head.append(style);
 const dialog=document.createElement('dialog');dialog.className='outfit-wardrobe';dialog.setAttribute('aria-label','Outfit and colors');
 dialog.innerHTML='<header><h2>Outfit &amp; colors</h2><button type="button" data-close aria-label="Close outfit picker">×</button></header><div class="outfit-views"><figure><canvas data-sprite width="192" height="192"></canvas><figcaption>TibiaWeb color reference</figcaption></figure><figure><canvas data-model width="256" height="256"></canvas><figcaption>Outfit model</figcaption></figure></div><label>Outfit <select data-look></select></label><div class="outfit-colors"></div><footer><output aria-live="polite"></output><button type="button" data-save>Save outfit</button></footer>';
 parent.append(dialog);const q=s=>dialog.querySelector(s),look=q('[data-look]'),status=q('output'),button=q('[data-save]');
 for(const outfit of Object.values(RIGGED_OUTFITS))look.add(new Option(outfit.name,String(outfit.looktype)));
 const controls=new Map();for(const key of ['head','body','legs','feet']){const label=document.createElement('label');label.textContent=(key==='feet'?'Boots':key[0].toUpperCase()+key.slice(1))+' ';const select=document.createElement('select');select.dataset.color=key;
  for(let i=0;i<133;i++){const rgb=outfitColor(i),hex='#'+rgb.map(v=>v.toString(16).padStart(2,'0')).join(''),option=new Option(hex,String(i));option.style.backgroundColor=hex;option.style.color=rgb.reduce((a,b)=>a+b,0)>400?'#14171c':'#ffffff';select.add(option);}
  label.append(select);q('.outfit-colors').append(label);controls.set(key,select);
 }
 const turn=document.createElement('button');turn.type='button';turn.dataset.turn='';turn.textContent='Rotate preview';q('.outfit-views').after(turn);
 let painter,pending,revision=0,disposed=false,facing=Math.PI/2;turn.onclick=()=>{facing+=Math.PI/2;void preview();};
 const actor=()=>({id:'wardrobe',heroId:'adventurer',facing,character:{outfit:{looktype:Number(look.value),...Object.fromEntries([...controls].map(([k,s])=>[k,Number(s.value)])),addons:0}}});
 async function preview(){
  const generation=++revision;status.textContent='Preparing outfit…';button.disabled=true;
  try{
   pending??=loadHeroAppearances();const loaded=await pending;if(disposed||generation!==revision||!dialog.open)return;painter=loaded;
   const a=actor();await painter.prepare(actorAppearance(a));if(disposed||generation!==revision)return;
   const currentActor=actor();await painter.sprites.prepare(currentActor,0);if(disposed||generation!==revision)return;
   const sprite=q('[data-sprite]'),model=q('[data-model]');sprite.getContext('2d').clearRect(0,0,sprite.width,sprite.height);model.getContext('2d').clearRect(0,0,model.width,model.height);
   painter.sprites.draw(sprite.getContext('2d'),currentActor,96,144,3,0,1);painter.preview(model.getContext('2d'),currentActor,256,256);
   status.textContent='';button.disabled=false;
  }catch(error){if(!disposed&&generation===revision)status.textContent=error.message;}
 }
 const release=()=>{revision++;const old=pending;pending=null;painter=null;void old?.then(p=>p.dispose()).catch(()=>{});};
 dialog.addEventListener('close',release);
 const change=()=>{void preview();};dialog.addEventListener('change',change);
 q('[data-close]').onclick=()=>dialog.close();button.onclick=async()=>{button.disabled=true;try{await save(characterOutfit(actor()));dialog.close();}catch(error){status.textContent=error.message;}finally{button.disabled=false;}};
 return {dialog,open(){const o=current();look.value=String(RIGGED_OUTFITS[o.looktype]?o.looktype:134);for(const [key,select]of controls)select.value=String(o[key]??DEFAULT_PLAYER_COLORS[key]);dialog.showModal();void preview();},dispose(){disposed=true;release();dialog.remove();style.remove();}};
}
