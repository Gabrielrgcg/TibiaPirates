import {deckElevation} from './deck-geometry.mjs';

// Swept working envelope of the hand-held mallet, in metres relative to the feet.
export const HAMMER=Object.freeze({period:.65,reach:2.5,width:1.1,below:.2,above:1.8});
export function hammerSwing(elapsed){return (1-Math.cos(Math.max(0,elapsed)/HAMMER.period*Math.PI*2))/2;}
export function hammerFacing(actor,ship,input={}){
 if(Number.isFinite(input.lookYaw))return input.lookYaw+Math.PI/2;
 const c=Math.cos(ship.heading??0),s=Math.sin(ship.heading??0),dx=input.aimX-(ship.x+actor.local.x*c-actor.local.y*s),dy=input.aimY-(ship.y+actor.local.x*s+actor.local.y*c);
 return Number.isFinite(input.aimX)&&Number.isFinite(input.aimY)&&Math.hypot(dx,dy)>.05?Math.atan2(dy,dx):actor.facing;
}
export function hammerContacts(actor,ship,sites){
 const yaw=(actor.facing??0)-(ship.heading??0),cos=Math.cos(yaw),sin=Math.sin(yaw),z=actor.z??deckElevation(actor.local,ship);
 let hull=false;
 return sites.filter(site=>{
  const dx=site.x-actor.local.x,dy=site.y-actor.local.y,forward=dx*cos+dy*sin,side=-dx*sin+dy*cos;
  if(forward<.05||forward>HAMMER.reach||Math.abs(side)>HAMMER.width||site.z<z-HAMMER.below||site.z>z+HAMMER.above)return false;
  if(site.repairKind==='hull'){if(hull)return false;hull=true;}return true;
 });
}

export function hammerRepairSites(actor,ship,sites,crew=[]){return hammerContacts(actor,ship,sites).filter(t=>!crew.some(a=>a.id!==actor.id&&!a.dead&&a.team===actor.team&&a.repair?.targetId===t.id));}
