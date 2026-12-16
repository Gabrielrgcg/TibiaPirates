import {worldToLocal,localToWorld} from '../../naval/src/naval-core.mjs';
import {speciesById} from './catalog.mjs';
import {closestBodyPoint,leviathanRadius} from './leviathan.mjs';

export const creatureBodyRadii=(c,s=speciesById(c.speciesId))=>({rx:(c.bodyLength??s.length)/2,ry:Math.max(.4,(c.bodyWidth??s.width)/2)});

/** Distance to the body surface, rather than the centre of a long animal. */
export function catchRailDistance(ship,c,mount){
 const point=localToWorld(ship,mount);
 if(c.serpentine){const near=closestBodyPoint(c,point);return Math.max(0,near.distance-leviathanRadius(c,near.index));}
 const p=worldToLocal(c,point),x=Math.abs(p.x),y=Math.abs(p.y),{rx,ry}=creatureBodyRadii(c);
 if((x/rx)**2+(y/ry)**2<=1)return 0;
 let low=0,high=Math.max(1,rx*x+ry*y);
 for(let i=0;i<24;i++){const t=(low+high)/2,v=(rx*x/(t+rx*rx))**2+(ry*y/(t+ry*ry))**2;if(v>1)low=t;else high=t;}
 return Math.hypot(x-rx*rx*x/(high+rx*rx),y-ry*ry*y/(high+ry*ry));
}
