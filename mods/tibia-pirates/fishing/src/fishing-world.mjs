import {OCEAN_EFFECTS} from '../../naval/src/ocean-effects.mjs';

export const FISHING_TILE_METRES=1;
export const COAST_PLACEMENT=Object.freeze({x:384,y:170,top:340,width:256,height:170,worldWidth:768,worldHeight:510});

/** Preserve sailing wind/current tuning, but fishing never grows surface waves or whirlpools. */
export function calmFishingOcean(effects=OCEAN_EFFECTS){
 return {...effects,seaState:'calm',waves:[],vortex:null,vortexSpawn:null};
}

export function coastTilePoint(point,origin){
 return {x:COAST_PLACEMENT.x+(point.x-origin.x+.5)*FISHING_TILE_METRES,y:COAST_PLACEMENT.top-(point.y-origin.y+.5)*FISHING_TILE_METRES};
}
