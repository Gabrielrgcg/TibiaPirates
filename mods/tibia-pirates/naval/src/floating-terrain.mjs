import {resolveHullCollision,hullGeometry} from './ship-collision.mjs';
import {transformPolygon} from './convex-geometry.mjs';
import {terrainIndex,movingTerrain} from './terrain-index.mjs';

const zero={x:0,y:0};
const nearby=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y)<=hullGeometry(a).radius+hullGeometry(b).radius;
/** Water drag acts after impulses. It never teleports an iceberg back to its spawn. */
export function advanceTerrain(terrain,dt,map,current=()=>zero){
  if(!Number.isFinite(dt)||dt<=0)return;
  const drag=Math.exp(-.16*dt),spin=Math.exp(-.25*dt);
  for(const body of movingTerrain(terrain)){
    const flow=current(body);
    body.vx=flow.x+(body.vx-flow.x)*drag;body.vy=flow.y+(body.vy-flow.y)*drag;body.turnRate*=spin;
    body.x+=body.vx*dt;body.y+=body.vy*dt;body.heading=Math.atan2(Math.sin(body.heading+body.turnRate*dt),Math.cos(body.heading+body.turnRate*dt));
    const radius=body.geometry.radius;
    for(const [axis,velocity,limit]of [['x','vx',map.width],['y','vy',map.height]]){
      if(body[axis]<radius){body[axis]=radius;body[velocity]=Math.abs(body[velocity])*.15;}
      if(body[axis]>limit-radius){body[axis]=limit-radius;body[velocity]=-Math.abs(body[velocity])*.15;}
    }
  }
}
/** Same contact solver for ship/ice, ice/ice and ice/rock. Only ship hulls have HP. */
export function resolveTerrain(ships,terrain,onShipHit=()=>{}){
  const index=terrainIndex(terrain),order=body=>index.records.get(body).order;index.beginCollision();
  const candidates=body=>index.circle(body,hullGeometry(body).radius);
  for(const ship of ships)for(const island of ship.phase==='sailing'?candidates(ship):[]){
    if(ship.phase!=='sailing')break;
    if(!nearby(ship,island))continue;
    const hit=resolveHullCollision(ship,island);if(hit){index.update(island);if(hit.energyLost>0)onShipHit(ship,island,hit);}
  }
  for(const a of index.moving)for(const b of candidates(a)){
    if(a===b||!b.fixed&&order(b)<order(a))continue;
    if(nearby(a,b)){const hit=resolveHullCollision(a,b);if(hit){index.update(a);index.update(b);}}
  }
}
export function terrainSnapshot(terrain){return movingTerrain(terrain).map(({id,x,y,z,heading,vx,vy,turnRate,mass,inertia})=>({id,x,y,z,heading,vx,vy,turnRate,mass,inertia}));}
/** Static map metadata is sent once; moving poses remain small delta snapshots. */
export function terrainView(state,before=state,alpha=1){
  const moving=new Map((state.icebergs??[]).map(o=>[o.id,o])),old=new Map((before.icebergs??[]).map(o=>[o.id,o]));
  return (state.map.islands??[]).map(island=>{
    const pose=moving.get(island.id);if(!pose)return island;
    const previous=old.get(island.id)??pose,delta=Math.atan2(Math.sin(pose.heading-previous.heading),Math.cos(pose.heading-previous.heading));
    return {...island,...pose,x:previous.x+(pose.x-previous.x)*alpha,y:previous.y+(pose.y-previous.y)*alpha,heading:previous.heading+delta*alpha};
  });
}
export const isIceTerrain=kind=>kind==='iceberg'||kind==='icebank';
export const terrainColor=kind=>isIceTerrain(kind)?'#c0eef7':kind==='coral'?'#ce947e':'#91a5a0';
export const terrainElevation=(island,seaHeight)=>(island.z??0)+(island.kind==='iceberg'?seaHeight:0);

/** Isolated authoring fixture. The campaign never accepts a request to stage a hit. */
export function stageIcebergImpact(ship,ice,speed=6){
  const lowerIce=Math.min(...ice.geometry.polygons.flatMap(poly=>transformPolygon(poly,ice)).map(p=>p.y));
  Object.assign(ship,{heading:0,turnRate:0,x:ice.x,y:0,vx:0,vy:speed});
  const rail=Math.max(...hullGeometry(ship).polygons.flat().map(p=>p.y));
  ship.y=lowerIce-rail+.2;
  return resolveHullCollision(ship,ice);
}
