import {boatStats} from './campaign-shipyard.mjs';
import {CREW_JOBS,HIRE_PRICE,MAX_HIRES} from './campaign-crew.mjs';
import {PIRATE_HEROES} from './heroes.mjs';
import {pirateIcon,pirateWordmark,decoratePirateButton} from './pirate-ui.mjs';

const gold=n=>n.toLocaleString('en-US');
const button=(label,action,icon)=>{const b=document.createElement('button');b.type='button';b.textContent=label;b.onclick=action;return icon?decoratePirateButton(b,icon):b;};

export function campaignCrew({profile,painter,onCommand,onClose}){
 const root=document.createElement('section');root.className='cp-screen cp-crew';root.setAttribute('aria-label','Hire Crew');
 root.innerHTML='<header><small>YOUR PERMANENT CREW</small><h1>Hire Crew</h1><p></p></header><div class="cp-crew-grid"></div><output role="alert"></output><footer></footer>';
 root.querySelector('header p').textContent=`${gold(profile.gold)} gold · ${profile.crew.length}/${MAX_HIRES} hired · ${HIRE_PRICE} gold per hire`;
 root.querySelector('footer').append(button('← Return to port',onClose));
 let disposed=false,pending=false;
 const send=async command=>{if(pending)return;pending=true;root.inert=true;try{await onCommand(command);}catch(e){root.querySelector('output').textContent=e.message;}finally{root.inert=false;pending=false;}};
 for(const hero of PIRATE_HEROES){
  const hired=profile.crew.find(c=>c.heroId===hero.id),card=document.createElement('article'),canvas=document.createElement('canvas');
  canvas.width=96;canvas.height=96;canvas.setAttribute('aria-label',hero.name);card.append(canvas);
  const title=document.createElement('h2');title.textContent=hero.name;card.append(title);
  const description=document.createElement('p');description.textContent=hero.description;card.append(description);
  if(hired){const select=document.createElement('select');select.setAttribute('aria-label',`${hero.name} job`);
   for(const [job,label]of Object.entries(CREW_JOBS)){const option=new Option(label,job);option.disabled=['helm','sails'].includes(job)&&profile.crew.some(c=>c!==hired&&c.job===job);select.add(option);}
   select.value=hired.job;select.onchange=()=>send({action:'assign',heroId:hero.id,job:select.value});card.append(select);
  }else{const hire=button(`Hire · ${HIRE_PRICE} gold`,()=>send({action:'hire',heroId:hero.id}));hire.dataset.hire=hero.id;hire.disabled=profile.gold<HIRE_PRICE||profile.crew.length>=MAX_HIRES;card.append(hire);}
  root.querySelector('.cp-crew-grid').append(card);
  void painter.prepare(hero.id).then(()=>{if(!disposed)painter.preview(canvas.getContext('2d'),{heroId:hero.id},96,96);}).catch(()=>{if(!disposed)canvas.setAttribute('aria-label',hero.name+' portrait unavailable');});
 }
 return {element:root,dispose(){disposed=true;root.remove();}};
}

export function campaignSlots({mode,saves,onChoose,onBack,onMode}){
 const root=document.createElement('section');root.className='cp-screen cp-slots';root.setAttribute('aria-label',mode==='new'?'New campaign':'Load campaign');
 root.innerHTML=`${pirateWordmark()}<header><small>THE LAST WATCH</small><h1>${mode==='new'?'A new journey':'Your captain’s log'}</h1><p>Three campaigns. Three ships. Your own course.</p></header><div class="cp-slot-grid"></div><footer></footer>`;
 const width=document.createElement('select');width.setAttribute('aria-label','Starting hull width');width.add(new Option('Standard hull · width 5','5'));width.add(new Option('Narrow hull · width 3','3'));if(mode==='new')root.querySelector('header').append(width);
 for(let slot=1;slot<=3;slot++){
  const save=saves.find(s=>s.slot===slot),card=document.createElement('article');card.className='cp-slot';
  const title=document.createElement('h2');title.textContent=`Campaign ${slot}`;card.append(title);
  const vessel=document.createElement('div');vessel.className='cp-slot-vessel';vessel.innerHTML=pirateIcon(save?'ship':'compass');vessel.append(document.createTextNode(save?'Your voyage awaits':'An empty berth'));card.append(vessel);
  const description=document.createElement('p');description.textContent=save?`${save.boat.length} × ${save.boat.width} · ${gold(save.gold)} gold · ${save.achievements.length}/6 acts completed`:'A new ship awaits its captain.';card.append(description);
  const choose=button(mode==='new'?(save?'Replace campaign':'Begin journey'):(save?'Continue at port':'Empty slot'),()=>{
   if(mode==='new'&&save){
    const dialog=document.createElement('dialog');dialog.className='cp-confirm';
    const text=document.createElement('p');text.textContent=`Replace campaign ${slot}? This slot’s gold, ship and progress will be erased.`;
    const heading=document.createElement('h2');heading.textContent='A new beginning?';
    dialog.append(heading,text,button('Cancel',()=>dialog.close()),button('Replace',()=>{dialog.close();onChoose(slot,save.id,Number(width.value));}));
    dialog.onclose=()=>dialog.remove();root.append(dialog);dialog.showModal();
   }else onChoose(slot,save?.id,Number(width.value));
  });choose.disabled=mode==='load'&&!save;choose.dataset.slot=String(slot);card.append(choose);root.querySelector('.cp-slot-grid').append(card);
 }
 root.querySelector('footer').append(button('← Back',onBack));
 if(onMode)root.querySelector('footer').append(button(mode==='load'?'New campaign':'Load campaign',()=>onMode(mode==='load'?'new':'load')));
 return root;
}

export function campaignPort({profile,onShipyard,onChart,onSaves,onCrew,onHero}){
 const root=document.createElement('section');root.className='cp-screen cp-harbor';root.setAttribute('aria-label','Campaign port');
 const stats=boatStats(profile.boat);
 root.innerHTML=`${pirateWordmark()}<div class="cp-harbor-copy"><small>THE LAST WATCH · CAMPAIGN ${profile.slot}</small><h1>Your ship.<br><em>Your journey.</em></h1><p>Prepare your deck. Choose your next sea.</p><div class="cp-harbor-stats"><span class="cp-stat">${gold(profile.gold)}<small>GOLD</small>${pirateIcon('coins')}</span><span class="cp-stat">${profile.boat.length} × ${profile.boat.width}<small>HULL</small>${pirateIcon('ship')}</span><span class="cp-stat">${gold(stats.maxHp)}<small>HP</small>${pirateIcon('bottle')}</span></div><div class="cp-main-actions"></div><footer></footer></div><div class="cp-harbor-art" aria-hidden="true"><img class="cp-harbor-vessel" src="${new URL('../assets/arcade/ships/nix.webp',import.meta.url)}" alt="" width="512" height="512"></div>`;
 root.querySelector('.cp-main-actions').append(button('Shipyard →',onShipyard,'hammer'),button('Hire Crew →',onCrew,'ship'),button('Choose act →',onChart,'chart'));
 root.querySelector('footer').append(button('← Saved campaigns',onSaves));if(onHero)root.querySelector('.cp-main-actions').append(button('Pirate & loadout →',onHero));return root;
}

export {campaignShipyard} from './campaign-shipyard-ui.mjs';
