import {MAX_NET_CHARGES,equippedCard} from './hero-loadout.mjs';
import {heroItems} from './hero-items.mjs';
import {actionHudState} from './action-hud-state.mjs';

export function mountItemSelector({root,actor,enabled,getState,getShip,getTraversalState=()=>null,onSelect=()=>{},onUltimate=()=>{}}){
 const hud=document.createElement('section');hud.className='pirates-action-hud';hud.setAttribute('aria-label','Pirate actions');
 hud.innerHTML=`<section class="pirates-hero-status" aria-label="Your pirate"><small>YOUR PIRATE</small><svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><circle cx="16" cy="16" r="11"/><circle cx="16" cy="16" r="3"/><path d="M16 1v12m0 6v12M1 16h12m6 0h12M5 5l9 9m4 4 9 9M5 27l9-9m4-4 9-9"/></svg><strong data-hud-hero></strong><progress class="pirates-hero-health" max="1" value="1" aria-label="Your pirate health"></progress><span data-hud-health></span></section>
  <section class="pirates-interaction" aria-label="Interaction status"><div class="pirates-interaction-heading"><small>INTERACTION</small><span data-hud-status role="status" aria-live="polite"></span></div><strong data-hud-target></strong><span class="pirates-interaction-detail" data-hud-detail></span><div class="pirates-work-meter" hidden><progress max="1" value="0" aria-label="Interaction progress"></progress><span data-hud-progress></span></div></section>
  <section class="pirates-ultimate-area" aria-label="Ultimate ability"><button class="pirates-ultimate pirates-hud-control" type="button" aria-label="Nature Call" disabled><img src="${new URL('../assets/ui/nature-call.svg',import.meta.url)}" alt="" width="96" height="96"><span class="pirates-ultimate-sweep"></span><span class="pirates-ultimate-label">Unavailable</span><kbd>R</kbd></button><small>NATURE CALL</small></section>`;
 const bar=document.createElement('nav');bar.className='pirates-items';bar.setAttribute('aria-label','Equipped item');
 const style=document.createElement('link');style.rel='stylesheet';style.href=new URL('../web/action-hud.css',import.meta.url);
 const icons={sword:'M9 25 25 5 28 4 28 8 12 27M6 20l10 9M5 30l5-6',pick:'M9 29 24 7M7 8q13-9 23 5M22 7l5 8',punch:'M8 26V13q0-4 4-4v8-9q2-3 4 0v8-9q2-3 4 0v9-6q3-3 4 1v11l-4 6H12z',pistol:'M5 9h23v7H16l-2 12H7l4-12H5zM20 9v7',hammer:'m8 28 12-18M13 6l6-3 11 8-6 5z',net:'M4 5h26v22H4zM4 5l26 22M30 5 4 27M17 5v22M4 16h26',card:'M8 3h18v28H8zM12 8h10M12 25h10',glasses:'M2 14h11v9H2zM21 14h11v9H21zM13 17h8',empty:'M8 8l16 16M24 8 8 24'};
 let slot=1,hero=null,buildKey=null,hudAt=-Infinity;
 hud.querySelector('.pirates-ultimate-area').hidden=true;
 const ultimate=hud.querySelector('.pirates-ultimate'),meter=hud.querySelector('.pirates-work-meter');
 const nodes=new Map(),q=selector=>{if(!nodes.has(selector))nodes.set(selector,hud.querySelector(selector));return nodes.get(selector);};
 const text=(selector,value)=>{const node=q(selector);if(node.textContent!==value)node.textContent=value;};
 ultimate.onclick=()=>{if(!ultimate.disabled){onUltimate();root.querySelector('canvas')?.focus({preventScroll:true});}};
 function select(next){if(!enabled()||!heroItems(actor()?.heroId,{...actor()?.loadout,...actor()?.heroLoadout})[next-1]?.id)return;slot=next;onSelect(slot);update(true);}
 function update(force=false){
  const now=performance.now();if(!force&&now-hudAt<80)return;hudAt=now;
  const a=actor(),state=getState(),ship=getShip();
  hud.hidden=!a||!ship||!['live','aftermath'].includes(state.phase)||state.campaign&&!['approach','combat','ship-defeat'].includes(state.campaign.phase);
  if(!a||!ship)return;
  const nextBuild=JSON.stringify({...a.loadout,...a.heroLoadout}??null);
  if(hero!==a?.heroId||buildKey!==nextBuild){hero=a?.heroId;buildKey=nextBuild;slot=1;bar.replaceChildren();for(const item of heroItems(hero,{...a.loadout,...a.heroLoadout})){
   const b=document.createElement('button');b.type='button';b.className='pirates-item-slot';b.dataset.itemSlot=item.slot;b.disabled=!item.id;b.title=item.label+' · '+item.slot;
   b.innerHTML=`<kbd>${item.slot}</kbd><svg viewBox="0 0 34 34" aria-hidden="true"><path d="${icons[item.id??'empty']}"></path></svg><span>${item.label}</span>`;
   b.setAttribute('aria-label',`Slot ${item.slot}: ${item.label}`);b.onclick=()=>select(item.slot);bar.append(b);
  }}
  const items=heroItems(hero,{...a.loadout,...a.heroLoadout});
  for(const b of bar.children){const index=Number(b.dataset.itemSlot);b.setAttribute('aria-pressed',String(index===slot));b.disabled=!enabled()||!items[index-1].id;if(index===2&&equippedCard(a)?.passive)b.disabled=true;b.title=index===2?equippedCard(a)?.description??'Capture wildlife in Fishing to find cards':items[index-1].label;const ready=index===1?a.abilities?.innateAt:index===2?a.abilities?.cardAt:0;const remaining=Math.max(0,(ready??0)-state.time);b.querySelector('span').textContent=items[index-1].label+(index===2&&equippedCard(a)?.passive?' · Passive':remaining>0?' · '+Math.ceil(remaining)+'s':index===3&&items[2].id==='net'?' · '+(a.abilities?.netCharges??MAX_NET_CHARGES)+'/'+MAX_NET_CHARGES:'');}
  const data=actionHudState(state,ship,{...a,...getTraversalState()},slot),work=data.interaction,spell=data.ultimate;
  text('[data-hud-hero]',data.hero);text('[data-hud-health]',data.healthLabel+(state.spotting?` · Sight ${state.spotting.range} m`:''));q('.pirates-hero-health').value=data.health;
  text('[data-hud-status]',work.status);text('[data-hud-target]',work.title);text('[data-hud-detail]',work.detail);hud.dataset.work=work.status;
  meter.hidden=work.progress===null;q('.pirates-work-meter progress').value=work.progress??0;q('.pirates-work-meter progress').setAttribute('aria-label',`${work.status} progress`);text('[data-hud-progress]',work.value);
  ultimate.disabled=!spell.canCast;ultimate.dataset.state=spell.remaining>0?'cooldown':spell.canCast?'ready':'unavailable';ultimate.style.setProperty('--cooldown',spell.fraction);
  q('.pirates-ultimate kbd').hidden=!spell.supported;
  text('.pirates-ultimate-label',spell.label);ultimate.setAttribute('aria-label',`Nature Call · ${spell.remaining>0?Math.ceil(spell.remaining)+' seconds remaining':spell.label}`);
  ultimate.title=spell.supported?`Nature Call · R\nSummon sea allies for ${spell.duration} seconds.\n${spell.remaining>0?Math.ceil(spell.remaining)+' seconds remaining':spell.label}`:'Nature Call is available in naval combat';
 }
 const key=event=>{if(!/^[123]$/.test(event.key)||event.repeat||event.ctrlKey||event.altKey||event.metaKey||event.target.closest('input,textarea,select,[contenteditable=true]')||document.querySelector('dialog[open]'))return;event.preventDefault();select(Number(event.key));};
 document.documentElement.addEventListener('keydown',key);hud.append(bar);root.append(hud);document.head.append(style);update(true);
 return {get slot(){return slot;},get ultimateDisabled(){return ultimate.disabled;},get inputSlot(){return enabled()&&document.hasFocus()&&!document.hidden&&!document.querySelector('dialog[open]')&&!root.querySelector('details[open]')?slot:null;},update,select,dispose(){document.documentElement.removeEventListener('keydown',key);hud.remove();style.remove();nodes.clear();}};
}
