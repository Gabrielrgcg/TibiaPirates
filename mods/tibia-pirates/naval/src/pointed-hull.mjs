/** The existing naval bow assembly: straight sides, shoulders, diagonal walls and a central stem. */
export function pointedHull(length,width,family='caravel'){
 const parts=[],hx=(length-1)/2,hy=(width-1)/2,bow=hx-hy;
 const put=(kind,x,y,z=0,rotation=0)=>parts.push({kind,x,y,z,rotation});
 for(let x=-hx;x<=hx;x++)for(let y=-Math.min(hy,hx-x);y<=Math.min(hy,hx-x);y++)put('deck',x,y,.85);
 for(let x=-hx;x<bow;x++){put(family+'-side',x,-hy-1);put(family+'-side',x,hy+1,0,180);}
 put(family+'-shoulder',bow,-hy-1);put(family+'-shoulder-port',bow,hy+1);
 for(let n=1;n<=hy;n++){put(family+'-slope',bow+n,-hy-1+n);put(family+'-slope',bow+n,hy+1-n,0,90);}
 put(family+'-bow',hx+1,0);
 for(let y=-hy;y<=hy;y++)put(family+'-stern',-hx-1,y);
 put(family+'-corner',-hx-1,-hy-1,0,180);put(family+'-corner',-hx-1,hy+1,0,90);
 return parts;
}
