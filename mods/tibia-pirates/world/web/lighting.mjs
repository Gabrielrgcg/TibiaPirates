import {heldHands} from './held-hands.mjs';
export {isTorchStage} from './held-hands.mjs';
const handheld=new Set([2051,2053,2055]);
export const isLitTorch=type=>handheld.has(type);
const wall=new Set([2038,2040,2059,2061,2067,2069,3944,3946]);
const fire=new Set([1423,1424,1425,1428,1481,1482,1483,1484,1486,2601,2602,2603,2604,1487,1488,1489,1492,1493,1494]);
const candle=new Set([2042,2045,2057]);
const streetLampPoles=new Set([1479,1480,9575,9576,9577,9578,9579,9580,9581,9582,9768,9769]);
export function castsWorldShadow(ref){
 if(!ref?.startsWith('prop:'))return true;
 const type=Number(ref.slice(ref.lastIndexOf(':')+1));
 return !streetLampPoles.has(type);
}
export function fixtureProfile(type){
 if(type===1480)return 'lamp';
 if(wall.has(type))return 'wall';
 if(fire.has(type))return 'fire';
 if(handheld.has(type)||candle.has(type))return 'torch';
}
export function visibleLight(character,now,hands=heldHands(character?.items??[])){
 for(const side of ['left','right','back'])if(handheld.has(hands[side]))return side;
 if(character?.conditions.some(c=>c.kind==='light'&&c.until>now))return 'aura';
}
export function handPosition(p,heading=0,hand){
 if(hand==='back')return {x:p.x-.23*Math.cos(heading),y:p.y-.23*Math.sin(heading),z:p.z+1.24};
 const side=hand==='left'?.28:hand==='right'?-.28:0;
 return {x:p.x-Math.sin(heading)*side,y:p.y+Math.cos(heading)*side,z:p.z+(side?.95:1.15)};
}
export const fixedLightKey=([x,y,floor,type])=>['light','fixed',x,y,floor,type].join(':');
export function* indexedFixtures(rows){
 const counts=new Map();
 for(const row of rows){
  const base=fixedLightKey(row),number=(counts.get(base)??0)+1;
  counts.set(base,number);yield [number===1?base:base+':'+number,row];
 }
}
const fixtureHeights={lamp:1.6,wall:1.2,fire:.65,torch:.95};
export const fixtureHeight=type=>fixtureHeights[fixtureProfile(type)];
export const modelLightKey=type=>'light:model:'+type;
export function fixtureModels(rows){
 const models=new Map();
 for(const [,,floor,type] of rows){
  const key=modelLightKey(type);
  if(!models.has(key))models.set(key,{count:0,minFloor:floor,maxFloor:floor});
  const model=models.get(key);model.count++;model.minFloor=Math.min(model.minFloor,floor);model.maxFloor=Math.max(model.maxFloor,floor);
 }
 return models;
}
export function checkModelLightFloor(model,shift){
 if(model.minFloor+shift<0||model.maxFloor+shift>15)throw Error('That floor change would move another instance outside floors 0â€“15.');
}
export function fixtureOverride(row,key,lights){
 const shared=lights?.[modelLightKey(row[3])];
 if(!shared)return lights?.[key];
 return {...shared,x:row[0]+shared.x,y:row[1]+shared.y,floor:row[2]+shared.floor};
}
export function projectFixtures(rows=[],lights={}){
 if(!Object.keys(lights).length)return nearbyFixtures(rows);
 const sources=[];
 for(const [key,row] of indexedFixtures(rows)){
  const light=fixtureOverride(row,key,lights);
  if(!light)sources.push(row);
  else if(light.strength)sources.push([light.x,light.y,light.floor,row[3],light.height,light.strength,key]);
 }
 for(const [key,light] of Object.entries(lights))if(key.startsWith('light:new:')&&light.strength)
  sources.push([light.x,light.y,light.floor,1480,light.height,light.strength,key]);
 return nearbyFixtures(sources);
}
export function nearbyFixtures(rows=[]){
 const sectors=new Map(),cache=new Map(),key=(x,y,f)=>x+':'+y+':'+f;
 for(const row of rows){
  const [x,y,f]=row,k=key(Math.floor(x/32),Math.floor(y/32),f);
  if(!sectors.has(k))sectors.set(k,[]);sectors.get(k).push(row);
 }
 return (point,floor,last=floor)=>{
  const x=Math.floor(point.x/32),y=Math.floor(point.y/32),sector=key(x,y,floor)+':'+last;
  if(cache.has(sector))return cache.get(sector);
  const cx=x*32+16,cy=y*32+16;
  const byFloor=[];
  for(let f=floor;f<=last;f++){
   const near=[];for(let dx=-1;dx<=1;dx++)for(let dy=-1;dy<=1;dy++)near.push(...(sectors.get(key(x+dx,y+dy,f))??[]));
   if(near.length)byFloor.push(near.sort((a,b)=>Math.hypot(a[0]-cx,a[1]-cy)-Math.hypot(b[0]-cx,b[1]-cy)));
  }
  const lights=[];for(let i=0;byFloor.some(rows=>i<rows.length)&&lights.length<128;i++)
   for(const rows of byFloor)if(rows[i]&&lights.length<128)lights.push(rows[i]);
  if(cache.size>=64)cache.delete(cache.keys().next().value);cache.set(sector,lights);return lights;
 };
}
export const sunShadowStrength=sun=>sun.sunY>0?sun.day*(1-.7*sun.storm):0;
export const sunOffset=(sun,height)=>{
 const scale=height/Math.max(.18,sun.sunY);
 return [-sun.sunX*scale,sun.sunZ*scale];
};
// Select a single incident light. Its visible intensity comes from the same occluded footprint as the floor lighting.
export function actorProjection(point,sun,sunlight,fixtures,intensityAt,player=false){
 let strength=sunlight,source=null;
 for(const fixture of fixtures){
  const dx=point.x-fixture.x,dy=point.y-fixture.y;
  if(dx*dx+dy*dy>=fixture.radius**2)continue;
  const intensity=intensityAt(fixture,point);
  if(intensity>strength){source=fixture;strength=intensity;}
 }
 if(strength<.025)return null;
 const height=1.3;
 let dx,dy;
 if(source){
  const scale=height/Math.max(.2,source.z-point.z-height);
  dx=(point.x-source.x)*scale;dy=(point.y-source.y)*scale;
  const reach=Math.max(0,source.radius-Math.hypot(point.x-source.x,point.y-source.y));
  const limit=Math.min(1,reach/Math.max(.001,Math.hypot(dx,dy)));dx*=limit;dy*=limit;
 }else [dx,dy]=sunOffset(sun,height);
 const limit=Math.min(1,3/Math.max(.001,Math.hypot(dx,dy)));
 const incident=Math.min(1,strength);
 const opacity=player&&source ? .92*Math.sqrt(incident) : .46*incident;
 return {dx:dx*limit,dy:dy*limit,opacity};
}
export function corners(r){const [x,y,w,h]=r;return [[x,y],[x+w,y],[x+w,y+h],[x,y+h]];}
export function hull(points){
 const sorted=points.sort((a,b)=>a[0]-b[0]||a[1]-b[1]),cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
 function half(list){const out=[];for(const p of list){while(out.length>=2&&cross(out.at(-2),out.at(-1),p)<=0)out.pop();out.push(p);}out.pop();return out;}
 return [...half(sorted),...half(sorted.reverse())];
}
// Ground projection of an upright box. A caster reaching flame height blocks to the edge of the light.
export function shadowHull(box,light,ground,radius){
 if(box[5]<=ground||box[4]>light.z)return [];
 const points=corners(box),height=light.z-ground;
 const projected=points.map(([x,y])=>{
  const dx=x-light.x,dy=y-light.y,far=1+2*radius/Math.max(.01,Math.hypot(dx,dy));
  const scale=box[5]>=light.z?far:Math.min(far,height/(light.z-box[5]));
  return [light.x+scale*dx,light.y+scale*dy];
 });
 return hull([...points,...projected]);
}
