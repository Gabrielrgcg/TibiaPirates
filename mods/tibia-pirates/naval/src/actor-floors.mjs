import {floorAtHeight,LAND_SURFACE_FLOOR} from './land-surfaces.mjs';

export const pointFloor=p=>p.floor??p.spawn?.floor??floorAtHeight(p.z);
export function actorFloor(actor,point){
 if(actor.water)return actor.water.floor??LAND_SURFACE_FLOOR;
 if((actor.terrainSupport||actor.flight)&&actor.groundSurface?.floor!=null)return actor.groundSurface.floor;
 if(!actor.flight&&(actor.activeShipId||actor.supportShipId))return LAND_SURFACE_FLOOR;
 return pointFloor(point);
}
export const withinFloorReach=(a,b)=>pointFloor(a)===pointFloor(b)&&Math.abs(a.z-b.z)<1.1;
