import {MARINE_CARDS} from './marine-cards.mjs';
import { HEROES, heroById } from './heroes.mjs';
import {eligibleHero} from './hero-entitlements.mjs';
import { actorAppearance } from './hero-appearance.mjs';
import {mountPirateTheme,piratePortrait} from './pirate-ui.mjs';
import {getAudioEngine} from './audio-engine.mjs';
import {CUES} from './audio-catalog.mjs';
import {bindAudioControls,escapeAudioMenuOpen} from './audio-controls.mjs';

const percent = value => `${Math.round(value * 100)}%`;

export function createHeroPicker({ parent, actor = () => null, unlocks=()=>actor()?.heroUnlocks??[],cardUnlocks=()=>actor()?.cardUnlocks??[], painter, choose, entry = false, cancel = () => {}, restoreFocus = () => {} }) {
  const releaseTheme=mountPirateTheme();
  const style = document.createElement('link'); style.rel = 'stylesheet'; style.href = new URL('../web/heroes.css', import.meta.url); document.head.append(style);
  const dialog = document.createElement('dialog'); dialog.className = 'naval-heroes'; dialog.classList.toggle('naval-heroes-entry', entry); dialog.setAttribute('aria-label', 'Choose a player');
  dialog.innerHTML = `<header><div><small>YOUR CREW. YOUR SPECIALTY.</small><h2>Choose your player</h2><p>Choose a permanent hero skill, one marine card and one utility.</p></div><button type="button" data-close aria-label="Close hero selection">×</button></header>
    <div class="naval-hero-grid">${HEROES.map(hero => `<button type="button" class="naval-hero-card" data-hero="${hero.id}" aria-label="Choose ${hero.name}" aria-pressed="false">
      <span class="naval-hero-art">${piratePortrait(hero.id)?`<img src="${piratePortrait(hero.id)}" alt="${hero.name} portrait" width="512" height="512">`:`<canvas width="96" height="96" aria-label="${hero.name} sprite"></canvas>`}<small>${hero.role}</small></span>
      <strong>${hero.name}</strong><span class="naval-hero-trait">${hero.trait}</span><span class="naval-hero-description">${hero.description}</span>
      <span class="naval-hero-stats"><span>Health <b>${hero.hp} HP</b></span><span>Move speed <b>${percent(hero.speed)}</b></span><span>Reload time <b>${percent(hero.reloadTime)}</b></span><span>Repair speed <b>${percent(hero.repairSpeed)}</b></span><span>Rowing force <b>${percent(hero.rowForce)}</b></span><span>Blast push <b>${percent(hero.knockback)}</b></span></span>
      <span class="naval-hero-choice">Select</span></button>`).join('')}</div>
    <footer><p>${entry ? 'Select your player and equipment, then confirm when you are ready.' : 'Save your pirate and loadout before departure.'} Reload time and blast push are better when lower.</p><output role="status" aria-live="polite"></output><button type="button" class="pirates-primary" data-confirm-hero>Save loadout</button></footer>`;
  const loadout=document.createElement('section');loadout.className='naval-loadout';
  loadout.innerHTML='<label>Slot 2 · Marine card <select data-marine-card></select></label><label>Slot 3 · Utility <select data-utility><option value="hammer">Repair hammer</option><option value="net">Capture net · 10 throws</option><option value="glasses">Navigator glasses</option></select></label><p>Slot 1 · Permanent hero attack and skill. Space jumps immediately; 1 uses hero skill, 2 card, 3 utility.</p>';
  const album=document.createElement('details');album.className='naval-marine-album';album.innerHTML='<summary>Marine cards · 20 species</summary><div></div>';loadout.append(album);
  dialog.querySelector('header').after(loadout);
  parent.append(dialog);
  const audio=getAudioEngine();audio.registerBank(new URL('../assets/audio/',import.meta.url),CUES);const allowAudio=()=>entry||escapeAudioMenuOpen(parent);const releaseAudio=bindAudioControls(dialog,audio,{allow:allowAudio});
  const output = dialog.querySelector('output'), cards = [...dialog.querySelectorAll('[data-hero]')],confirm=dialog.querySelector('[data-confirm-hero]');let selectedId=null;
  const update = () => {
    const select=dialog.querySelector('[data-marine-card]'),old=select.value;
    select.replaceChildren(new Option('No card equipped',''),...MARINE_CARDS.filter(c=>cardUnlocks().includes(c.id)).map(c=>new Option(c.name+' · '+c.rarity,c.id)));
    select.value=old;
    album.querySelector('div').replaceChildren(...MARINE_CARDS.map(c=>{const item=document.createElement('article'),owned=cardUnlocks().includes(c.id);item.className=owned?'is-owned':'is-locked';const title=document.createElement('strong'),detail=document.createElement('span');title.textContent=c.name;detail.textContent=c.species+' · '+c.rarity+' · '+(owned?'Owned':'Undiscovered')+' — '+c.description+(c.cooldown?' · '+c.cooldown+'s cooldown':'');item.append(title,detail);return item;}));
    dialog.classList.toggle('single-player',cards.filter(card=>eligibleHero(card.dataset.hero,unlocks())).length===1);
    const id = selectedId;confirm.disabled=choosing||!id;confirm.textContent=choosing?'Saving…':entry?'Confirm player':'Save loadout';
    for (const card of cards) { const selected = card.dataset.hero === id,eligible=eligibleHero(card.dataset.hero,unlocks());card.hidden=!eligible;card.disabled=choosing||!eligible;card.setAttribute('aria-pressed', String(selected)); card.querySelector('.naval-hero-choice').textContent = selected ? '✓ Selected' : 'Select'; }
  };
  let choosing = false;
  const close = () => { if (choosing) return; dialog.close(); if (entry) cancel(); };
  const onClick = async event => {
    if (event.target.closest('[data-close]')) { close(); return; }
    if(choosing)return;const card=event.target.closest('[data-hero]');if(card){selectedId=card.dataset.hero;update();return;}if(!event.target.closest('[data-confirm-hero]')||!selectedId)return;
    choosing=true;output.textContent=entry?'Preparing your player…':'Saving loadout…';update();dialog.querySelectorAll('select').forEach(select=>select.disabled=true);
    try { await choose(selectedId,{cardId:dialog.querySelector('[data-marine-card]').value||null,itemId:dialog.querySelector('[data-utility]').value});if(allowAudio())void audio.play('ui.board'); dialog.close(); }
    catch (error) {if(allowAudio())void audio.play('ui.error'); output.textContent = error.message; output.scrollIntoView({ block: 'nearest' }); }
    finally {choosing=false;dialog.querySelectorAll('select').forEach(select=>select.disabled=false);update();}
  };
  const onCancel = event => { event.preventDefault(); close(); };
  const stopKeys = event => event.stopPropagation();
  dialog.addEventListener('close', restoreFocus); dialog.addEventListener('click', onClick); dialog.addEventListener('cancel', onCancel); dialog.addEventListener('keydown', stopKeys); dialog.addEventListener('keyup', stopKeys);
  return {
    async open() {
      dialog.querySelector('[data-utility]').value=actor()?.heroLoadout?.itemId??dialog.querySelector('[data-utility]').value;
      selectedId=entry?null:heroById(actor()?.heroId).id;output.textContent='';update();dialog.querySelector('[data-marine-card]').value=actor()?.heroLoadout?.cardId??'';if (!dialog.open) dialog.showModal();
      try {
        await Promise.all(cards.map(async card => {
          const canvas=card.querySelector('canvas');if(card.hidden||!canvas)return;
          const preview = { heroId: card.dataset.hero,character:actor()?.character, moving: false, facing: -Math.PI / 2 };
          await painter.prepare(actorAppearance(preview));
          const ctx = canvas.getContext('2d'); ctx.clearRect(0, 0, 96, 96);
          painter.preview(ctx, preview, canvas.width, canvas.height);
        }));
      } catch (error) { output.textContent = error.message; }
    },
    dispose() {releaseAudio(); dialog.removeEventListener('close', restoreFocus); dialog.removeEventListener('click', onClick); dialog.removeEventListener('cancel', onCancel); dialog.removeEventListener('keydown', stopKeys); dialog.removeEventListener('keyup', stopKeys); dialog.close(); dialog.remove(); style.remove(); releaseTheme(); },
  };
}

/** Do not create a player session until a hero card is chosen. Entry errors stay on the card screen. */
export async function enterWithHero({ parent, painter, enter,character,unlocks=()=>[],cardUnlocks=()=>[] }) {
  let picker;
  try {
    return await new Promise((resolve, reject) => {
      picker = createHeroPicker({ parent, painter,actor:()=>({character}),unlocks,cardUnlocks, entry: true,
        choose: async (heroId,heroLoadout) => resolve(await enter(heroId,heroLoadout)),
        cancel: () => reject(new DOMException('Boarding cancelled.', 'AbortError')) });
      picker.open().catch(reject);
    });
  } finally { picker?.dispose(); }
}
