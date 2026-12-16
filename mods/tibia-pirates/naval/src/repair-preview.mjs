import {hammerRepairSites,hammerFacing} from './repair-hammer.mjs';
import {repairSites} from './repair-targets.mjs';
import {pieceDamageId} from './piece-identity.mjs';
import {equippedUtility} from './hero-loadout.mjs';
export const REPAIR_GREEN='#45ff8a';
/** Uses the same local working volume and live crew claims as authoritative repair. */
export function repairPreview({state,ship,actor,slot,aim,lookYaw,parts,blocked=false}){
 if(blocked||slot!==3||equippedUtility(actor??{})!=='hammer'||!actor||actor.dead||actor.flight||actor.water||actor.knockdown||actor.restrained||actor.krakenMotion||actor.krakenGrab||actor.lookout||actor.stationId||actor.supportShipId&&actor.supportShipId!==ship.id||ship.refit||ship.phase!=='sailing'||state.phase!=='live'||ship.supplies<=0)return null;
 const facing=hammerFacing(actor,ship,{lookYaw,aimX:aim?.x,aimY:aim?.y});
 const sites=hammerRepairSites({...actor,facing},ship,repairSites(ship),state.crew),ids=new Set(sites.filter(t=>t.repairKind==='component').map(t=>t.objectId));
 const pieces=parts.filter(p=>ids.has(pieceDamageId(p)));
 for(const site of sites){
  if(site.repairKind==='deck')pieces.push({kind:'deck',x:site.x,y:site.y,z:site.z,rotation:0,thickness:.12,repairGhost:true});
  if(site.repairKind==='hull'){const closest=parts.filter(p=>p.kind!=='deck'&&!p.objectId).sort((a,b)=>Math.hypot(a.x-site.x,a.y-site.y)-Math.hypot(b.x-site.x,b.y-site.y))[0];if(closest&&!pieces.includes(closest))pieces.push(closest);}
 }
 return sites.length?{shipId:ship.id,sites,pieces:[...new Set(pieces)]}:null;
}
