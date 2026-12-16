import {catchValue} from './catalog.mjs';
const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function forceVoyageView(state,ship,actor){
 const home=ship?.extraction,lines=(state.cables??[]).filter(t=>t.shipId===ship?.id),target=(state.creatures??[]).find(c=>c.id===(ship?.sternNet?.targetId??lines.find(l=>!l.tow)?.targetId));
 const secured=(state.creatures??[]).filter(c=>c.state==='secured'&&lines.some(l=>l.targetId===c.id&&l.tow));
 const value=(state.cargo??[]).reduce((n,c)=>n+c.value,0)+secured.reduce((n,c)=>n+catchValue(c),0);
 const distance=home?Math.hypot(ship.x-home.x,ship.y-home.y):0,heading=home?Math.round(Math.atan2(home.x-ship.x,ship.y-home.y)*180/Math.PI+360)%360:0;
 let objective=state.phase==='harbor'?'Prepare six spools. Choose rope for give, chain for strength.':home?.status==='returned'?'Haul banked. Waiting for the other crews.':home?.portId&&!home.left?'Sail out of '+home.name+' toward open water.':value>0?'Sail home and dock before time runs out.':ship?.sternNet?.targetId?'Move crew to both rear winches. Match speed and haul.':target?.stamina<=target?.maxStamina*.25?'Tired animal: deploy the stern net and guide it into the panel.':lines.some(l=>!l.tow)?'Hold useful tension. Q gives line during surges; add a line through a cleat.':'Locate an exposed animal and attach your first harpoon.';
 const danger=(state.remaining??600)<=120&&state.phase==='live'&&home?.status!=='returned';
 const phase=target?.fight?.phase;
 const activity=phase==='windup'?(target.speciesId==='sea-sperm-whale'?'DIVE WARNING · prepare to pay out':'SURGE WARNING · prepare to pay out'):phase?.toUpperCase();
 return {objective,value,distance,heading,danger,activity,target,lines,canDock:Boolean(home?.ready>=2&&home.leaderSeat===actor?.id&&!actor?.dead&&!actor?.water&&!actor?.disconnected&&ship.phase==='sailing'),home};
}
export function forceVoyageMarkup(state,ship,actor){
 const v=forceVoyageView(state,ship,actor),stock=ship.rigStock??{rope:0,chain:0};
 return `<small>${v.danger?'RETURN TO HARBOR · DEADLINE APPROACHING':'CREW OBJECTIVE'}</small><b>${escape(v.objective)}</b><span>Spools: ${stock.rope} rope · ${stock.chain} chain · ${v.value} coins at sea</span>${v.home?`<span>${escape(v.home.name??'Home')} ${v.distance.toFixed(0)} m · ${v.heading}° · ${v.home.left?'Slow inside the harbor circle to dock':'Leave harbor to begin'}</span>`:''}${v.target?`<span>${escape(v.target.name)} · ${Math.round(v.target.stamina/v.target.maxStamina*100)}% stamina · ${escape(v.activity??'SWIMMING')}</span>`:''}${v.lines.filter(l=>!l.tow).map(l=>`<span>${escape(l.weaponId)} · ${escape(l.material)} · ${Math.round(l.tension/l.breakingForce*100)}%${l.reeling?' · HAULING':l.payingOut?' · PAYING OUT':' · HOLDING'}${l.overload>0?' · OVERLOAD':''}</span>`).join('')}${actor?.rigWarning?`<span role="alert">${escape(actor.rigWarning)}</span>`:''}<button data-action="bank" ${v.canDock?'':'disabled'}>Dock &amp; bank${v.home?.ready>0&&v.home.ready<2?' · '+v.home.ready.toFixed(1)+' / 2 s':''}</button>`;
}
