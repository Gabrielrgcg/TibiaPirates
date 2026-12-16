import {expForLevel as xpFor} from '../rules.mjs';
const images='/world/ui/skin/data/images/';
const windows={character:'healthinfo',skills:'skills',equipment:'inventory',combat:'combatcontrols',vip:'viplist',battle:'battle',minimap:'minimap'};

export function combatMessage(event,id){
 const points=(n,unit='hitpoint')=>n+' '+unit+(n===1?'':'s');
 if(event.actorId===id){
  if(event.element==='mana')return 'You gain '+event.amount+' mana.';
  if(event.element==='healing')return 'You were healed for '+points(event.amount)+'.';
  const source=event.source,by=source?' due to an attack by '+source:'';
  const lines=[];
  if(event.mana)lines.push('You lose '+event.mana+' mana'+by+'.');
  if(event.amount)lines.push('You lose '+points(event.amount)+by+'.');
  return lines.join(' ');
 }
 if(event.attackerId===id&&event.amount&&event.targetName)return event.targetName[0].toUpperCase()+event.targetName.slice(1)+' loses '+points(event.amount)+' due to your attack.';
 return '';
}

export function classicHud(root,command){
 const q=selector=>root.querySelector(selector),bar=q('.world-toolbar'),side=q('.world-sidebar');
 const shortcuts=document.createElement('nav');shortcuts.className='classic-shortcuts';shortcuts.setAttribute('aria-label','Game windows');bar.append(shortcuts);
 for(const [id,image] of Object.entries(windows)){
  const panel=q('[data-window="'+id+'"]'),heading=panel.querySelector('h2,summary');
  const icon=images+'topbuttons/'+image+'.png';heading.style.setProperty('--window-icon','url('+icon+')');
  side.append(panel);
  const b=document.createElement('button');b.type='button';b.title=heading.textContent;b.setAttribute('aria-label',b.title);b.style.backgroundImage='url('+icon+')';shortcuts.append(b);
  b.onclick=()=>{panel.hidden=!panel.hidden;if(!panel.hidden){if(panel.tagName==='DETAILS')panel.open=true;panel.scrollIntoView({block:'nearest'});}b.setAttribute('aria-pressed',String(!panel.hidden));};
  b.setAttribute('aria-pressed','true');
 }
 const bag=q('.rpg-inventory')?.closest('section');if(bag)side.append(bag);
 const bars=[];
 for(const name of ['Health','Mana','Experience']){
  const meter=document.createElement('div');meter.className='classic-meter';meter.dataset.meter=name;meter.setAttribute('role','meter');meter.setAttribute('aria-label',name);q('[data-vitals]').append(meter);bars.push(meter);
 }
 const stances=[...root.querySelectorAll('[data-stance]')];
 for(const b of stances)b.onclick=()=>command({action:'fight-mode',mode:b.dataset.stance});
 let chase=false;
 q('[data-chase-toggle]').onclick=()=>command({action:'chase',enabled:!chase});
 q('[data-server-tab]').onclick=()=>{q('.world-log').hidden=q('.world-quests').hidden=true;q('.world-server-log').hidden=false;};
 return {
  update(c){
   const base=xpFor(c.level),span=xpFor(c.level+1)-base;
   const values=[[Math.ceil(c.hp),c.maxHp],[Math.floor(c.mana),c.maxMana],[Math.floor(100*(c.experience-base)/span),100]];
   for(const [index,[value,max]] of values.entries()){
    const meter=bars[index],width=Math.max(0,Math.min(100,value*100/(max||1)));
    meter.style.setProperty('--fill',width+'%');meter.textContent=index===2?width+'%':value+' / '+max;
    meter.setAttribute('aria-valuenow',String(value));meter.setAttribute('aria-valuemax',String(max));meter.setAttribute('aria-valuemin','0');
   }
   for(const b of stances)b.setAttribute('aria-pressed',String(b.dataset.stance===(c.fightMode??'offensive')));
   chase=Boolean(c.controls?.chase);q('[data-chase-toggle]').setAttribute('aria-pressed',String(chase));
   q('[data-pvp]').setAttribute('aria-pressed',String(!c.pvp));
  },
  message(text){
   const log=q('.world-server-log'),line=document.createElement('div');line.textContent=text;log.append(line);if(log.childElementCount>100)log.firstElementChild.remove();log.scrollTop=log.scrollHeight;
   const status=q('.world-status-text');status.textContent=text;status.getAnimations().forEach(a=>a.cancel());status.animate([{opacity:1},{opacity:1,offset:.82},{opacity:0}],{duration:3500,fill:'forwards'});
  }
 };
}
