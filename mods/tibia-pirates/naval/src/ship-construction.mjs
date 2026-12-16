import {pointedHull} from './pointed-hull.mjs';

export const SHIP_LIMITS=Object.freeze({length:29,width:11});
export const DECK_LEVELS=Object.freeze([.85,4]);
export const DECK_MODES=Object.freeze(['open','raised','two-deck']);
export const AREA_PRICING=Object.freeze({basePrice:100,doublingArea:25,standardBase:29,narrowBase:19});
export const sailTierAllowed=(boat,tier)=>tier===1||tier===2&&boat.length>=11&&boat.width>=5||tier===3&&boat.length>=19&&boat.width>=7;

/** Differences of a single integer-valued potential telescope across upgrades. */
export function areaExpansionCost(before,after,base=AREA_PRICING.standardBase){
 if(![before,after,base].every(Number.isFinite)||before<0||after<before||after>650||![19,29].includes(base))throw Error('Invalid construction area.');
 const potential=area=>Math.round(AREA_PRICING.basePrice/(2**(1/AREA_PRICING.doublingArea)-1)*2**((area-base)/AREA_PRICING.doublingArea));
 const cost=potential(after)-potential(before);if(!Number.isSafeInteger(cost))throw Error('Construction price exceeds the safe limit.');return cost;
}

function clippedFloor(x,y,tip){
 let polygon=[[-.5,-.5],[.5,-.5],[.5,.5],[-.5,.5]];
 for(const sign of [-1,1]){
  const out=[],distance=p=>tip-(x+p[0])-sign*(y+p[1]);
  for(let i=0;i<polygon.length;i++){
   const a=polygon[i],b=polygon[(i+1)%polygon.length],da=distance(a),db=distance(b);
   if(da>=-1e-8)out.push(a);
   if((da<0)!==(db<0)){const t=da/(da-db);out.push([a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t]);}
  }
  polygon=out.filter((p,i)=>i===0||Math.hypot(p[0]-out[i-1][0],p[1]-out[i-1][1])>1e-8);
  if(polygon.length>1&&Math.hypot(polygon[0][0]-polygon.at(-1)[0],polygon[0][1]-polygon.at(-1)[1])<1e-8)polygon.pop();
  if(!polygon.length)return null;
 }
 const area=Math.abs(polygon.reduce((sum,a,i)=>{const b=polygon[(i+1)%polygon.length];return sum+a[0]*b[1]-a[1]*b[0];},0))/2;
 return area<1e-8?null:{outline:polygon,area};
}
const hullCache=new Map();
export function constructionHull(length,width,mode='open'){
 if(!Number.isInteger(length)||length<7||length>SHIP_LIMITS.length||!Number.isInteger(width)||width<3||width>SHIP_LIMITS.width||width%2!==1||!DECK_MODES.includes(mode))throw Error('Invalid ship dimensions or deck layout.');
 if(mode!=='open'&&(length<11||width<5))throw Error('Raised and upper decks require a hull of at least 11 × 5 m.');
 const key=`${length}:${width}:${mode}`;if(hullCache.has(key))return hullCache.get(key);
 const original=pointedHull(length,width),hx=(length-1)/2,hy=(width-1)/2,structures=[];
 const stairs=mode==='open'?[]:mode==='raised'?
  [{id:'stairs-aft',x:-hx+3.75,y:-.75,rotation:180},{id:'stairs-bow',x:hx-3.75,y:.75,rotation:0}]:
  [{id:'stairs-main',x:-hx+3.25,y:0,rotation:0}];
 for(const stair of stairs)Object.assign(stair,{run:2.5,width:.75,lower:DECK_LEVELS[0],upper:DECK_LEVELS[1]});
 const construction={version:1,length,width,mode,stairs};
 if(mode==='open')structures.push(...original);
 else{
  const raised=x=>mode==='two-deck'||x<=-hx+2||x>=hx-2;
  for(let x=-hx;x<=hx;x++)for(let y=-hy;y<=hy;y++){
   const shape=clippedFloor(x,y,length/2);if(!shape)continue;
   const detail=shape.area<.999?shape:{};
   structures.push({kind:'deck',x,y,z:DECK_LEVELS[0],rotation:0,deck:0,thickness:.15,...detail});
   const opening=stairs.some(s=>s.rotation===0&&mode==='two-deck'&&Math.abs(x-s.x)<=1.25&&Math.abs(y-s.y)<.5);
   if(raised(x)&&!opening)structures.push({kind:'deck',x,y,z:DECK_LEVELS[1],rotation:0,deck:1,thickness:.15,...detail});
  }
  const put=(kind,x,y,z=DECK_LEVELS[0],rotation=0,extra={})=>structures.push({kind:'construction-'+kind,x,y,z,rotation,...extra});
  for(const p of original.filter(p=>p.kind!=='deck')){
   const side=p.y<0?'port':'starboard';
   if(p.kind==='caravel-side'){
    const y=p.y-Math.sign(p.y)*.5,gun=Math.round(p.x+hx)%2===1;
    if(p.x===-hx)put('hull-wall',p.x,y,undefined,p.rotation,{side});
    put(gun?'hull-gunport-open':'hull-wall',p.x+.5,y,undefined,p.rotation,{side});
   }else if(p.kind==='caravel-stern')put('hull-stern',p.x+.5,p.y,undefined,90,{side:'stern'});
   else if(p.kind==='caravel-shoulder')put('hull-shoulder-port',p.x,p.y+.5,undefined,0,{side});
   else if(p.kind==='caravel-shoulder-port')put('hull-shoulder-starboard',p.x,p.y-.5,undefined,0,{side});
   else if(p.kind==='caravel-slope')put('hull-diagonal',p.x,p.y+(p.y<0?.5:-.5),undefined,p.y<0?0:270,{side});
  }
  const outline=[[-length/2,-width/2],[length/2-width/2,-width/2],[length/2,0],[length/2-width/2,width/2],[-length/2,width/2]];
  const zones=mode==='two-deck'?[[-length/2,length/2]]:[[-length/2,-hx+2.5],[hx-2.5,length/2]];
  for(let i=0;i<outline.length;i++){
   const [ax,ay]=outline[i],[bx,by]=outline[(i+1)%outline.length],dx=bx-ax,dy=by-ay,span=Math.hypot(dx,dy),ux=dx/span,uy=dy/span;
   for(const [left,right]of zones){
    if(Math.abs(ux)<1e-8&&(ax<left||ax>right))continue;
    const ta=Math.abs(ux)<1e-8?0:(left-ax)/ux,tb=Math.abs(ux)<1e-8?span:(right-ax)/ux;
    const low=Math.max(0,Math.min(ta,tb)),high=Math.min(span,Math.max(ta,tb)),run=high-low;if(run<1e-8)continue;
    for(let n=0;n<Math.ceil(run);n++){
     const distance=low+(run<1?run/2:Math.min(n+.5,run-.5)),x=ax+ux*distance,y=ay+uy*distance;
     put('deck-rail',Math.round(x*1e6)/1e6,Math.round(y*1e6)/1e6,DECK_LEVELS[1],Math.atan2(dy,dx)*180/Math.PI,{side:i===0?'port':i===3?'starboard':i===4?'stern':y<0?'port':'starboard',deck:1});
    }
   }
  }
  for(const stair of stairs)put('deck-stairs',stair.x,stair.y,DECK_LEVELS[0],stair.rotation,{access:true,accessId:stair.id});
  for(let x=-hx+1;x<hx-1;x+=3)if(raised(x))put('deck-post',x,0,DECK_LEVELS[0],0,{access:true});
 }
 const freeze=value=>{if(value&&typeof value==='object'){Object.values(value).forEach(freeze);Object.freeze(value);}return value;};
 const result=freeze({structures,construction});if(hullCache.size>=48)hullCache.delete(hullCache.keys().next().value);hullCache.set(key,result);return result;
}
export function constructionArea(length,width,mode='open'){
 return constructionHull(length,width,mode).structures.filter(p=>p.kind==='deck').reduce((n,p)=>n+(p.area??1),0);
}
export function constructionDeck(ship){return ship?.layout?.construction?.mode!=='open'?ship?.layout?.construction:null;}
/** Derive immutable structural geometry locally instead of sending hundreds of identical cells. */
export function hydrateConstructionLayout(layout){
 if(layout?.construction&&!Object.hasOwn(layout,'structures'))Object.defineProperty(layout,'structures',{configurable:true,get(){const c=this.construction;return constructionHull(c.length,c.width,c.mode).structures;}});
 return layout;
}
export function compactConstructionLayout(layout){
 if(!layout?.construction)return layout?structuredClone(layout):null;
 const {structures,...rest}=layout;return hydrateConstructionLayout(structuredClone(rest));
}
export const deckNumber=z=>Math.abs(z-DECK_LEVELS[1])<.3?1:0;
export function stairCoordinates(point,stair){
 const a=stair.rotation*Math.PI/180,c=Math.cos(a),s=Math.sin(a),x=point.x-stair.x,y=point.y-stair.y;
 return {u:x*c+y*s,v:-x*s+y*c};
}
export function stairHeight(point,stair){const {u}=stairCoordinates(point,stair);return stair.lower+(stair.upper-stair.lower)*Math.max(0,Math.min(1,(u+stair.run/2)/stair.run));}
export function stairContains(point,stair,margin=0){const {u,v}=stairCoordinates(point,stair);return Math.abs(u)<=stair.run/2+margin&&Math.abs(v)<=stair.width/2+margin;}

/** Continuous floor resolution is shared by the server and local prediction. */
export function constructionStep(start,next,ship){
 const decks=constructionDeck(ship);if(!decks)return next;
 const z=start.z??DECK_LEVELS[0];
 const active=decks.stairs.find(s=>s.id===start.rampId);
 const stair=active??decks.stairs.find(s=>{
  if(!stairContains(next,s))return false;const {u}=stairCoordinates(start,s);
  return Math.abs(z-s.lower)<.2&&u<=-s.run/2+.15||Math.abs(z-s.upper)<.2&&u>=s.run/2-.15;
 });
 if(stair){
  const {u,v}=stairCoordinates(next,stair);
  if(active&&Math.abs(v)>stair.width/2-.2&&u>-stair.run/2+.1&&u<stair.run/2-.1){
   const a=stair.rotation*Math.PI/180,side=Math.max(-stair.width/2+.2,Math.min(stair.width/2-.2,v));
   const point={...next,x:stair.x+u*Math.cos(a)-side*Math.sin(a),y:stair.y+u*Math.sin(a)+side*Math.cos(a)};
   return {...point,z:stairHeight(point,stair),rampId:stair.id};
  }
  if(stairContains(next,stair,.08))return {...next,z:stairHeight(next,stair),rampId:stair.id};
  const floor=u<0?stair.lower:stair.upper;const result={...next,z:floor};delete result.rampId;return result;
 }
 // The low part of a flight is solid. Its high end has room to walk below.
 if(z<DECK_LEVELS[1]-.3&&decks.stairs.some(s=>stairContains(next,s)&&stairHeight(next,s)-z<2.4))return {...start};
 return {...next,z};
}
