import {mountPirateTheme} from './pirate-ui.mjs';
const clamp=n=>Math.max(0,Math.min(1,n));
const boat='<svg viewBox="0 0 42 34" aria-hidden="true"><path d="m4 20 13 10 19-10-12-6z" fill="#9b6237" stroke="#382e22" stroke-width="2"/><path d="m8 20 9 6 14-7-10-4z" fill="#d0a36b"/><path d="M21 3v21" stroke="#634e32" stroke-width="2"/><path d="m20 4-11 13 11 3z" fill="#f0deaf" stroke="#594b30"/><path d="m23 7 10 8-10 4z" fill="#82b9ab" stroke="#345952"/></svg>';
export function voyageHudState(state,ship){
 const c=state.campaign,remaining=Math.max(0,state.remaining??state.duration-state.time);
 return {health:clamp(ship.hp/ship.maxHp),remaining,progress:clamp(c?.progress??state.time/(state.duration??600)),label:c?'VOYAGE':state.mode==='fishing'?'TIME AT SEA':'THE WATCH',wind:ship.wind??{x:0,y:0},current:ship.current??{x:0,y:0}};
}
/** One transparent in-game HUD for the three Pirates modes. Menus keep secondary controls accessible. */
export function mountVoyageHud(root,{release=()=>{}}={}){
 const releaseTheme=mountPirateTheme();
 root.classList.add('pirates-minimal');
 const style=document.createElement('link');style.rel='stylesheet';style.href=new URL('../web/voyage-hud.css',import.meta.url);document.head.append(style);
 const hud=document.createElement('header');hud.className='pirates-hud';hud.setAttribute('aria-label','Voyage status');
 const flow=kind=>`<div class="sw-flow sw-flow-${kind}" role="img"><strong data-flow-speed="${kind}">0.0 <small>kn</small></strong><div class="sw-flow-ball"><span>N</span><i data-flow-arrow="${kind}"></i></div><small>${kind.toUpperCase()}</small></div>`;
 hud.innerHTML=`<div class="pirates-flows">${flow('wind')}${flow('current')}</div><div class="pirates-hud-voyage"><div class="pirates-vitals"><label class="pirates-hull">HULL <progress max="1" value="1" aria-label="Your ship health"></progress><span>100%</span></label><time aria-label="Time remaining">00:00</time></div><div class="pirates-route"><div role="progressbar" aria-label="Voyage progress" aria-valuemin="0" aria-valuemax="100"><i></i><span class="pirates-route-ship">${boat}</span></div><small>VOYAGE</small></div></div><details class="pirates-menu"><summary aria-label="Voyage menu" title="Voyage menu">☰</summary><nav aria-label="Voyage controls"></nav></details>`;
 root.append(hud);const q=s=>hud.querySelector(s),nav=q('nav');let actions=[],persistent=[],paused=false;
 const menu=document.createElement('dialog');menu.className='pirates-menu pirates-voyage-menu';menu.setAttribute('aria-label','Voyage menu');menu.setAttribute('data-audio-escape-menu','');menu.innerHTML='<header><div><small data-menu-time>Voyage continues</small><h2>Captain’s table</h2></div><button data-menu-close aria-label="Close voyage menu">×</button></header>';menu.append(nav);root.append(menu);
 const summary=q('summary');summary.setAttribute('role','button');summary.setAttribute('aria-expanded','false');
 const close=()=>{menu.close();q('details').open=false;summary.setAttribute('aria-expanded','false');};
 const open=()=>{release();renderActions();if(document.pointerLockElement)document.exitPointerLock();for(const other of root.querySelectorAll('dialog[open]'))if(other!==menu)other.close();menu.querySelector('[data-menu-time]').textContent=paused?'Arcade paused':'Voyage continues';menu.showModal();summary.setAttribute('aria-expanded','true');};
 const toggle=e=>{e.preventDefault();menu.open?close():open();};summary.addEventListener('click',toggle);menu.querySelector('[data-menu-close]').onclick=close;menu.addEventListener('close',()=>summary.setAttribute('aria-expanded','false'));
 const escape=e=>{if(e.key!=='Escape'||e.repeat||hud.hidden||!root.isConnected||root.hidden)return;if(document.querySelector('dialog[open]')&&!menu.open)return;e.preventDefault();e.stopImmediatePropagation();menu.open?close():open();};document.addEventListener('keydown',escape,true);
 const renderActions=()=>{nav.replaceChildren();for(const {label,action,disabled=false,reason,visible=()=>true}of [...actions,...persistent]){if(!visible())continue;const b=document.createElement('button');b.type='button';b.textContent=label;b.disabled=typeof disabled==='function'?disabled():disabled;if(reason)b.title=reason;b.onclick=()=>{close();action();};nav.append(b);}};
 return {element:hud,setActions(value){actions=value;renderActions();},setPersistentActions(value){persistent=value;renderActions();},
 update(state,ship){if(!ship)return;const data=voyageHudState(state,ship),c=state.campaign;paused=c?.phase==='paused';if(menu.open&&state.phase==='finished')close();
  hud.hidden=c?!['approach','combat','ship-defeat'].includes(c.phase):['harbor','boarding','finished'].includes(state.phase);
  q('progress').value=data.health;q('.pirates-hull span').textContent=Math.ceil(data.health*100)+'%';
  q('time').textContent=Math.floor(data.remaining/60)+':'+String(Math.floor(data.remaining%60)).padStart(2,'0');
  const route=q('[role=progressbar]');route.style.setProperty('--voyage-progress',data.progress*100+'%');route.setAttribute('aria-valuenow',String(Math.round(data.progress*100)));q('.pirates-route small').textContent=data.label;
  for(const kind of ['wind','current']){const v=data[kind],speed=Math.hypot(v.x,v.y)*1.944,bearing=(90-Math.atan2(v.y,v.x)*180/Math.PI+360)%360;
   q(`[data-flow-speed=${kind}]`).innerHTML=speed.toFixed(1)+' <small>kn</small>';q(`[data-flow-arrow=${kind}]`).style.transform=`rotate(${bearing}deg)`;q('.sw-flow-'+kind).setAttribute('aria-label',`${kind==='wind'?'Wind':'Sea current'} ${speed.toFixed(1)} knots, flowing toward ${Math.round(bearing)} degrees`);
  }
 },close,show:open,dispose(){document.removeEventListener('keydown',escape,true);menu.remove();hud.remove();style.remove();releaseTheme();root.classList.remove('pirates-minimal');}};
}
/** Campaign loads and hires can replace the roster without changing fleets. */
export const crewRosterChanged=(rows,crew)=>rows.length!==crew.length||crew.some((actor,index)=>rows[index].dataset.crew!==actor.id);
