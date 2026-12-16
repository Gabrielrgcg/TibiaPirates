import {KRAKEN_ENCOUNTER as K} from './kraken-config.mjs';
export function fishingTargets(state){
  return [...(state.creatures??[]).filter(c=>c.hp>0&&!['cargo','secured','lost','dead'].includes(c.state)),
    ...(state.encounters??[]).filter(e=>e.phase==='tentacles'||e.rigged&&e.phase==='revealed').flatMap(e=>e.arms.filter(a=>a.hp>0).map(a=>({...a,...(a.rigged?{x:a.tip.x,y:a.tip.y,z:a.tip.z}:{}),totalArms:e.arms.length,remainingArms:e.arms.filter(a=>a.hp>0).length})))];
}
export const encounterLabel=e=>e.rigged&&e.phase==='revealed'?`Linked Kraken · ${e.arms.filter(a=>a.hp>0).length} / ${e.arms.length} arms · shoot gripping arms to free the crew`:e.phase==='darkening'?'The water is darkening…':e.phase==='tentacles'?`Drive back the tentacles · ${e.arms.filter(a=>a.hp>0).length} / 3 remain`:e.phase==='emerging'?'Something enormous is surfacing…':e.phase==='revealed'?'Kraken surfaced · harpoon and exhaust it':'';
export function nearbyEncounter(state,ship){return (state.encounters??[]).filter(e=>e.waterStrength>0&&Math.hypot(e.anchor.x-ship.x,e.anchor.y-ship.y)<=K.waterRadius).sort((a,b)=>Math.hypot(a.anchor.x-ship.x,a.anchor.y-ship.y)-Math.hypot(b.anchor.x-ship.x,b.anchor.y-ship.y))[0];}
