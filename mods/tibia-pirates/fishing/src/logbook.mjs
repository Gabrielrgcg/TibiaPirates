import {collectionSpecies,captureAdvice} from './presentation.mjs';
import {cardForSpecies} from '../../naval/src/marine-cards.mjs';

export function mountLogbook({element,career,portraits,onEquip=()=>{},editable=false,forcePrototype=false}){
 let view='catches',all=false,descending=false,query='',selected=null,disposed=false;
 const q=s=>element.querySelector(s),text=(tag,value)=>{const e=document.createElement(tag);e.textContent=value;return e;};
 element.innerHTML='<header class="dw-logbook-head"><small>YOUR CAPTAIN’S LOG</small><h2>Stories brought home.</h2><p>Every delivered crew catch becomes part of your collection.</p></header><nav class="dw-logbook-tabs" aria-label="Logbook sections"><button data-book="catches">Catch collection</button><button data-book="cards">Marine cards</button><button data-book="guide">Field guide</button></nav><div class="dw-book-tools"><label>Show<select data-filter><option value="collected">Collected</option><option value="all">All species</option></select></label><label>Find a creature<input type="search" data-search placeholder="Search species"></label><label>Size<select data-sort><option value="asc">Smallest first</option><option value="desc">Largest first</option></select></label></div><p data-progress></p><div class="dw-book-layout"><div class="dw-book-grid"></div><aside class="dw-book-detail" aria-live="polite"></aside></div><p class="dw-fine">Portraits are fitted individually. Length labels show game measurements; portraits do not share a scale.</p>';
 const observer=new IntersectionObserver(entries=>{if(disposed)return;for(const entry of entries)if(entry.isIntersecting){const cv=entry.target;portraits.draw(cv,cv.dataset.portrait);observer.unobserve(cv);}},{rootMargin:'100px'});
 function portrait(species,locked=false){const canvas=document.createElement('canvas');canvas.width=384;canvas.height=224;canvas.dataset.portrait=species.id;canvas.setAttribute('aria-label',locked?'Undiscovered creature silhouette':species.name+' side profile');canvas.classList.toggle('is-silhouette',locked);observer.observe(canvas);return canvas;}
 function render(){
  observer.disconnect();const collection=career().catchCollection??[],ownedCards=career().cards??[],known=new Set(collection.map(c=>c.speciesId));
  const rows=collectionSpecies(collection,{all:all||view==='guide'||view==='cards',search:query,descending});
  for(const b of element.querySelectorAll('[data-book]'))b.setAttribute('aria-pressed',String(b.dataset.book===view));
  q('[data-filter]').closest('label').hidden=view!=='catches';q('[data-progress]').textContent=`${known.size} / 20 species delivered · ${ownedCards.length} / 20 marine cards`;
  const grid=q('.dw-book-grid');grid.replaceChildren();
  if(!rows.length)grid.append(text('p',query?'No species match your search.':'Your story begins with your first delivered catch. Prepare a net and bring one home.'));
  selected=rows.find(s=>s.id===selected)?.id??rows[0]?.id;
  for(const s of rows){const owned=view==='cards'?ownedCards.some(c=>c.id===s.id):known.has(s.id),button=document.createElement('button');button.className='dw-specimen';button.dataset.species=s.id;button.setAttribute('aria-pressed',String(selected===s.id));button.append(portrait(s,!owned&&view!=='guide'),text('strong',s.name),text('span',`${s.length} m · ${view==='cards'?(owned?'Card owned':'Card locked'):s.count?s.count+' delivered':'Not delivered'}`));button.onclick=()=>{selected=s.id;render();q(`[data-species="${selected}"]`)?.focus({preventScroll:true});};grid.append(button);}
  const detail=q('.dw-book-detail');detail.replaceChildren();const species=rows.find(s=>s.id===selected);if(!species)return;
  const card=cardForSpecies(species.id),copies=ownedCards.find(c=>c.id===species.id)?.copies??0;
  detail.append(portrait(species,!known.has(species.id)&&view==='catches'),text('small',species.mythic?'MYTHIC CREATURE':species.habitat.toUpperCase()+' WATERS'),text('h3',species.name),text('strong',`${species.length} metres · ${species.count} delivered`),text('p',captureAdvice(species,forcePrototype)),text('h4',card.name),text('p',`${card.rarity} · ${copies?copies+' owned '+(copies===1?'copy':'copies'):'Not yet owned'} · ${card.description}`));
  if(view==='guide'){const stats=document.createElement('details');stats.append(text('summary','Creature statistics'),text('p',`${species.maxHp} HP · ${species.maxStamina} stamina · ${species.maxForce} maximum force · ${species.maxSpeed} m/s swim speed`));detail.append(stats);}
  if(view==='cards'&&copies&&editable){const equip=text('button','Equip marine card');equip.dataset.equipCard=card.id;equip.onclick=async()=>{equip.disabled=true;try{await onEquip(card.id);equip.textContent='Equipped';}catch(error){equip.textContent='Retry equip';detail.append(text('p',error.message));}finally{if(!disposed)equip.disabled=false;}};detail.append(equip);}
 }
 const click=e=>{const tab=e.target.closest('[data-book]');if(tab){view=tab.dataset.book;render();}};
 const input=e=>{if(e.target.matches('[data-search]')){query=e.target.value;render();}};
 const change=e=>{if(e.target.matches('[data-filter]'))all=e.target.value==='all';if(e.target.matches('[data-sort]'))descending=e.target.value==='desc';render();};
 element.addEventListener('click',click);element.addEventListener('input',input);element.addEventListener('change',change);render();
 return {dispose(){disposed=true;observer.disconnect();element.removeEventListener('click',click);element.removeEventListener('input',input);element.removeEventListener('change',change);}};
}
