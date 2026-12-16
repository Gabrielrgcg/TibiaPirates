import {actorPoint} from './audio-journal.mjs';
import {hullGeometry} from './ship-collision.mjs';

function edgeDistance(p,a,b){const dx=b.x-a.x,dy=b.y-a.y,t=Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/(dx*dx+dy*dy||1)));return Math.hypot(p.x-a.x-t*dx,p.y-a.y-t*dy);}
function hullDistance(point,ship){
 const c=Math.cos(ship.heading),s=Math.sin(ship.heading),dx=point.x-ship.x,dy=point.y-ship.y,p={x:dx*c+dy*s,y:-dx*s+dy*c};let distance=Infinity;
 for(const polygon of hullGeometry(ship).polygons){let inside=false;for(let i=0,j=polygon.length-1;i<polygon.length;j=i++){
  const a=polygon[j],b=polygon[i];if((a.y>p.y)!==(b.y>p.y)&&p.x<(b.x-a.x)*(p.y-a.y)/(b.y-a.y)+a.x)inside=!inside;
  distance=Math.min(distance,edgeDistance(p,a,b));
 }if(inside)return 0;}return distance;
}
/** A new detached view per recipient; hidden state never enters the stream encoder or HTTP response. */
export function personalSnapshot(state,seatId){
 const player=state.crew.find(a=>a.id===seatId),own=state.ships.find(s=>s.team===player?.team);
 if(!player||!own)throw Error('An approved observer is required.');
 const origin=actorPoint(player,own),radius=(player.heroLoadout?.itemId??player.loadout?.items?.[0])==='glasses'?100:80,alive=!player.dead&&(!player.water||player.sharkForm);
 const near=p=>alive&&p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&Math.hypot(p.x-origin.x,p.y-origin.y)<=radius;
 const ships=state.ships.filter(s=>s.team===player.team||alive&&hullDistance(origin,s)<=radius),teams=new Set(ships.map(s=>s.team)),ids=new Set(ships.map(s=>s.id));
 const crew=state.crew.filter(a=>a.team===player.team||near(actorPoint(a,state.ships.find(s=>s.team===a.team)))).map(a=>a.id===seatId?a:{...a,heroUnlocks:undefined,cardUnlocks:undefined,heroEvents:undefined,gesture:undefined});
 const visible=new Set([...ids,...crew.map(a=>a.id)]),hidden=new Set([...state.ships,...state.crew].filter(a=>!visible.has(a.id)).map(a=>a.id));
 const known=id=>typeof id!=='string'||![...hidden].some(h=>id===h||id.startsWith(h+':'));
 const safe=e=>{
  if(e.actorId&&!visible.has(e.actorId)||e.shipId&&!ids.has(e.shipId)||e.sourceId&&!known(e.sourceId))return false;
  if(e.position)return near(e.position);
  if(Number.isFinite(e.x))return near(e);
  if(e.team&&!teams.has(e.team))return false;
  return !JSON.stringify(e).includes('"target')&&Object.values(e).every(known);
 };
 return {...state,spotting:{range:radius,personal:true},ships,crew,
  heroEffects:{projectiles:(state.heroEffects?.projectiles??[]).filter(near).map(p=>({...p,actorId:known(p.actorId)?p.actorId:undefined,distance:p.team===player.team?p.distance:undefined})),barrages:(state.heroEffects?.barrages??[]).filter(b=>near(b.point)),gales:(state.heroEffects?.gales??[]).filter(g=>near(g.point))},
  creatures:(state.creatures??[]).filter(c=>!c.summon||teams.has(c.summon.team)&&near(c)).map(c=>({...c,targetId:known(c.targetId)?c.targetId:undefined,attackPoint:near(c.attackPoint)?c.attackPoint:undefined,feeding:c.feeding&&Object.values(c.feeding).every(known)?c.feeding:undefined})),
  projectiles:(state.projectiles??[]).filter(near).map(p=>({...p,age:p.team===player.team?p.age:0,ttl:p.team===player.team?p.ttl:.3,originX:p.team===player.team?p.originX:undefined,originY:p.team===player.team?p.originY:undefined,actorId:known(p.actorId)?p.actorId:undefined,targetId:known(p.targetId)?p.targetId:undefined})),
  effects:(state.effects??[]).filter(e=>near(e)&&safe(e)),events:(state.events??[]).filter(safe),
  audio:state.audio?{...state.audio,events:state.audio.events.filter(safe)}:undefined,
  anchors:(state.anchors??[]).filter(a=>ids.has(a.shipId)),
  tethers:(state.tethers??[]).filter(t=>teams.has(t.team)&&known(t.targetId)&&known(t.shipId)),
  bloodClouds:(state.bloodClouds??[]).filter(near),sinkingAftermath:state.sinkingAftermath&&teams.has(state.sinkingAftermath.team)?state.sinkingAftermath:null,
  encounters:(state.encounters??[]).filter(e=>near(e)&&safe(e))};
}
