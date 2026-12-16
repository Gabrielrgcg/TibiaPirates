import {validateShoreProfile,profileHeight,profileLevels} from './shore-profile.mjs';
import {landFloorHeight,LAND_SURFACE_FLOOR} from './land-surfaces.mjs';

export const SHORE_BANK=Object.freeze({version:2,angle:45,depth:.5,channelRun:.25});
export function validShoreStandard(value){if(!value)return false;try{return (value.waterScope===undefined||value.waterScope==='surface')&&Object.entries(SHORE_BANK).every(([key,n])=>key==='version'?value.version===(value.profile?4:2):value[key]===n)&&(!value.profile||Boolean(validateShoreProfile(value.profile)));}catch{return false;}}
export const shoreStandard=profile=>profile?{...SHORE_BANK,version:4,waterScope:'surface',profile:validateShoreProfile(profile)}:SHORE_BANK;
export const SHORE_WET=256;
export const SHORE_NARROW=512,SHORE_TIGHT=1024,SHORE_FLAGS=SHORE_NARROW|SHORE_TIGHT;
export const shoreSlope=(mask,floor)=>mask&SHORE_FLAGS?Math.max(1,(landFloorHeight(floor)-shoreWaterHeight(floor)+SHORE_BANK.depth)/SHORE_BANK.channelRun):1;
export const SHORE_NEIGHBOURS=Object.freeze([[-1,-1],[0,-1],[1,-1],[-1,0],[1,0],[-1,1],[0,1],[1,1]]);
export const shoreMask=neighbour=>SHORE_NEIGHBOURS.reduce((mask,[x,y],i)=>mask|(neighbour(x,y)?1<<i:0),0);
export const surfaceSeaOffset=(floor,profile)=>floor===LAND_SURFACE_FLOOR?(profile?.seaLevel??0):0;
export const shoreWaterHeight=(floor,profile)=>(floor===LAND_SURFACE_FLOOR?0:landFloorHeight(floor)-.1)+surfaceSeaOffset(floor,profile);

function minimalShoreMask(mask){for(let i=0;i<8;i++){const [x,y]=SHORE_NEIGHBOURS[i];if(x&&y&&mask&((x<0?8:16)|(y<0?2:64)))mask&=~(1<<i);}return mask;}
const cell=(x,y,z)=>x+':'+y+':'+z;
export const nativeWater=name=>/^(shallow water|water|sea|ocean)$/.test(name);
export const nativeWaterItems=catalog=>[...catalog].filter(([,value])=>nativeWater(value.name)).map(([id])=>id).sort((a,b)=>a-b);
export const shoreTerrain=name=>/\b(dirt|earth|grass|gravel|ice|muddy|mud|mould|soil|rock|rocks|sand|snow|swamp|flowers)\b|loose stone pile/.test(name);
// Native 8.60 shoreline families are named "shallow water", including their earth/grass banks.
// Plain animated water (4608–4619, 4664–4666) must remain a liquid plane.
export const shoreConnection=(id,name)=>name==='shallow water'&&[[4620,4625],[4632,4663],[4820,4825],[4828,4831],[6627,6682],[6687,6694],[7943,7954],[11030,11042]].some(([a,b])=>id>=a&&id<=b);
/** Shape the original connection layers, leaving complete inland tiles untouched. */
export function applyShoreBanks(records,catalog,profile){
 const water=new Map(),ground=new Map(),connections=new Map(),built=new Set(),original=[...records];
 const native=r=>shoreConnection(r.id,catalog.get(r.id)?.name??'');
 for(const r of records){
  const def=catalog.get(r.id),name=def?.name??'',k=cell(r.x,r.y,r.z);
  if(r.kind==='liquid'&&!native(r)&&nativeWater(name))water.set(k,r);
  if(r.kind==='floor'&&((def?.flags??0)&1)&&!shoreTerrain(name)||r.tile.houseId||r.tile.items.some(i=>/\b(stairs?|ramp|ladder|hole|trapdoor|drawbridge|platform|dock)\b/.test(catalog.get(i.id)?.name??'')))built.add(k);
  if(r.kind==='floor'&&shoreTerrain(name)&&((def?.flags??0)&1))ground.set(k,r);
  if(shoreConnection(r.id,name)||r.kind==='floor'&&shoreTerrain(name)&&((def?.flags??0)&2)){if(!connections.has(k))connections.set(k,[]);connections.get(k).push(r);}
 }
 for(const [k,group]of connections)if(!ground.has(k)){const r=group.find(r=>native(r)&&((catalog.get(r.id)?.flags??0)&1));if(r)water.set(k,r);}
 const dry=new Map([...ground].filter(([k])=>!water.has(k))),banks=new Map(),wet=new Map(),outside=new Map();
 const convert=r=>{if(r.kind==='liquid'){if(water.get(cell(r.x,r.y,r.z))===r)records.push({...r});r.kind='floor';r.height=landFloorHeight(r.z);}};
 for(const [k,group]of connections){
  const r=group[0];
  if(built.has(k)||dry.has(k)||!water.has(k))continue;
  const mask=shoreMask((x,y)=>dry.has(cell(r.x+x,r.y+y,r.z)));if(!mask)continue;
  banks.set(k,r);
  for(const layer of group){convert(layer);layer.shore=mask;layer.shoreAnchor=r.id;}
 }
 // Native shore art often overlays a full grass tile. Attach it beyond that tile's
 // edge instead of placing a sloping face beneath its unchanged flat ground.
 for(const [k,group]of connections){if(!dry.has(k)||built.has(k))continue;const layers=group.filter(native);if(!layers.length)continue;const source=layers[0];let attached=false;
  for(const [dx,dy]of SHORE_NEIGHBOURS){const target=cell(source.x+dx,source.y+dy,source.z),w=water.get(target);if(!w||banks.has(target)||built.has(target)||dry.has(target))continue;const score=Math.abs(dx)+Math.abs(dy),old=outside.get(target);if(!old||score<old.score)outside.set(target,{water:w,layers,score});attached=true;}
  if(attached)for(const layer of layers)layer.shoreArt=true;
 }
 for(const [k,{water:w,layers}]of outside){const mask=shoreMask((x,y)=>dry.has(cell(w.x+x,w.y+y,w.z)));for(const layer of layers){const r={...layer,kind:'floor',height:landFloorHeight(w.z),x:w.x,y:w.y,z:w.z,tile:{...w.tile,items:[layer.item]},textureTile:layer.tile,shoreArt:false,shore:mask,shoreAnchor:layers[0].id};records.push(r);if(!banks.has(k))banks.set(k,r);}}
 // Complete the first water-side ring so corners use the same distance field.
 const queue=[...banks.values()];for(let i=0;i<queue.length;i++){const source=queue[i];for(const [dx,dy]of SHORE_NEIGHBOURS){const k=cell(source.x+dx,source.y+dy,source.z),w=water.get(k);if(!w||banks.has(k)||built.has(k))continue;const mask=shoreMask((x,y)=>dry.has(cell(w.x+x,w.y+y,w.z)));if(!mask)continue;const r={...source,x:w.x,y:w.y,z:w.z,tile:{...w.tile,items:[source.item]},textureTile:source.textureTile??source.tile,shore:mask,shoreAnchor:source.shoreAnchor??source.id,shoreVirtual:true};records.push(r);banks.set(k,r);queue.push(r);}}
 if(!profile){
 const profiles=new Map(),vectors=new Map();for(const [k,r]of banks){const minimal=minimalShoreMask(r.shore),directions=SHORE_NEIGHBOURS.filter((_,i)=>minimal&(1<<i));vectors.set(k,directions.reduce(([x,y],[a,b])=>[x+a,y+b],[0,0]));if(landFloorHeight(r.z)-shoreWaterHeight(r.z)>.5&&directions.some(([x,y],i)=>directions.slice(i+1).some(([a,b])=>x*a+y*b<0)))profiles.set(k,SHORE_TIGHT);}
 for(const [k,r]of banks){if(landFloorHeight(r.z)-shoreWaterHeight(r.z)<=.5)continue;const [x,y]=vectors.get(k);for(let dx=-2;dx<=2;dx++)for(let dy=-2;dy<=2;dy++){if(!dx&&!dy)continue;const other=cell(r.x+dx,r.y+dy,r.z),v=vectors.get(other);if(v&&x*v[0]+y*v[1]<0&&x*dx+y*dy<0&&v[0]*dx+v[1]*dy>0){if(!profiles.has(k))profiles.set(k,SHORE_NARROW);if(!profiles.has(other))profiles.set(other,SHORE_NARROW);}}}
 for(const r of records)if(r.shore)r.shore|=profiles.get(cell(r.x,r.y,r.z))??0;
 }
 for(const r of banks.values())if(!(r.shore&SHORE_FLAGS))for(const [dx,dy]of SHORE_NEIGHBOURS){const k=cell(r.x+dx,r.y+dy,r.z);if(water.has(k)&&!banks.has(k)&&!built.has(k)&&!connections.has(k)&&!wet.has(k))wet.set(k,{water:water.get(k),source:r});}
 const primary=new Set(banks.keys());
 for(const {water:w,source}of wet.values()){
  const mask=SHORE_WET|shoreMask((x,y)=>primary.has(cell(w.x+x,w.y+y,w.z))),r={...source,x:w.x,y:w.y,z:w.z,tile:{...w.tile,items:[source.item]},textureTile:source.textureTile??source.tile,shore:mask,shoreAnchor:source.id,shoreVirtual:true};records.push(r);banks.set(cell(r.x,r.y,r.z),r);
 }
 for(const r of original)if(native(r)&&!r.shoreArt)convert(r);
 if(profile){
  let frontier=[...banks.values()].filter(r=>r.shore&SHORE_WET);
  for(let ring=2;ring<=Math.ceil(profile.reach);ring++){
   const next=new Map(),frontierCells=new Set(frontier.map(r=>cell(r.x,r.y,r.z)));for(const source of frontier)for(const [dx,dy]of SHORE_NEIGHBOURS){const k=cell(source.x+dx,source.y+dy,source.z),w=water.get(k);if(!w||banks.has(k)||built.has(k)||connections.has(k)||next.has(k))continue;
    const mask=shoreMask((x,y)=>frontierCells.has(cell(w.x+x,w.y+y,w.z)));if(!mask)continue;
    next.set(k,{...source,x:w.x,y:w.y,tile:{...w.tile,items:[source.item]},shore:(mask|SHORE_WET|((ring-1)<<11)),shoreNeighbours:undefined,shoreVirtual:true});
   }frontier=[...next.values()];for(const [k,r]of next){records.push(r);banks.set(k,r);}if(!frontier.length)break;
  }
 }
 const heights=new Map();for(const r of records)if(r.kind==='floor'&&r.shore){const neighbours=SHORE_NEIGHBOURS.map(([x,y])=>banks.get(cell(r.x+x,r.y+y,r.z))?.shore??0);if(r.shore&SHORE_FLAGS||neighbours.some(m=>m&SHORE_FLAGS))r.shoreNeighbours=neighbours;heights.set(cell(r.x,r.y,r.z),Math.min(...shoreTriangles(r.shore,r.z,r.shoreNeighbours,profile).flatMap(t=>t.map(p=>p[2]))));}
 for(const r of records)if(r.kind==='solid-ground'){const top=heights.get(cell(r.x,r.y,r.z-1));if(top!==undefined)r.corners[0]=Math.max(.01,Math.min(r.corners[0],top-r.height));}
 return records;
}

/** Shared distance to land rectangles keeps straight banks and corners joined. */
function shoreDistance(mask,u,v){
 let distance=Infinity;
 for(let i=0;i<8;i++)if(mask&(1<<i)){
  const [x,y]=SHORE_NEIGHBOURS[i];
  distance=Math.min(distance,Math.max(x-u,0,u-x-1,y-v,0,v-y-1));
 }
 return distance;
}
const profileDistance=(mask,u,v)=>(mask&SHORE_WET?1:0)+(mask>>>11)+shoreDistance(mask,u,v);
export function shoreHeight(mask,floor,u,v,profile){
 const height=landFloorHeight(floor);
 if(profile)return profileHeight(profile,profileDistance(mask,u,v),height,shoreWaterHeight(floor));
 const distance=shoreDistance(mask,u,v);
 return Math.min(height,Math.max(shoreWaterHeight(floor)-SHORE_BANK.depth,height-shoreSlope(mask,floor)*((mask&SHORE_WET?1:0)+distance)));
}

const cache=new Map(),adaptiveCache=new Map(),epsilon=1e-10;let adaptiveBytes=0;
export function clipPolygon(polygon,a,b,c,positive=true){
 const out=[],sign=positive?1:-1,value=p=>sign*(a*p[0]+b*p[1]+c);
 for(let i=0;i<polygon.length;i++){
  const p=polygon[i],q=polygon[(i+1)%polygon.length],dp=value(p),dq=value(q);
  if(dp>=-epsilon)out.push(p);
  if(dp>epsilon&&dq<-epsilon||dp<-epsilon&&dq>epsilon){const t=dp/(dp-dq);out.push(p.map((v,j)=>v+(q[j]-v)*t));}
 }
 return out.filter((p,i)=>!i||Math.hypot(p[0]-out[i-1][0],p[1]-out[i-1][1])>epsilon);
}

export function subtractPolygonRect(polygon,[x,y,w,h]){
 const middle=clipPolygon(clipPolygon(polygon,1,0,-x),-1,0,x+w);
 const pieces=[clipPolygon(polygon,-1,0,x),clipPolygon(polygon,1,0,-x-w),clipPolygon(middle,0,-1,y),clipPolygon(middle,0,1,-y-h)];
 return pieces.filter(p=>p.length>=3&&Math.abs(p.reduce((n,a,i)=>{const b=p[(i+1)%p.length];return n+a[0]*b[1]-b[0]*a[1];},0))>epsilon);
}

/** Split at every possible distance-field crease and water-depth clamp. */
export function shoreTriangles(mask,floor,neighbours,profile){
 if(profile){
  const vertices=profiledShoreVertices(mask,floor,neighbours,profile),ground=landFloorHeight(floor);
  return Array.from({length:vertices.length/9},(_,i)=>Array.from({length:3},(_,j)=>[vertices[i*9+j*3],vertices[i*9+j*3+1],vertices[i*9+j*3+2]+ground]));
 }
 if(neighbours?.length){
  const key=mask+':'+(floor===7)+':'+neighbours.join(','),height=landFloorHeight(floor);let entry=adaptiveCache.get(key);
  if(entry){adaptiveCache.delete(key);adaptiveCache.set(key,entry);}else{const mesh=adaptiveTriangles(mask,floor,neighbours),vertices=Float64Array.from(mesh.flatMap(t=>t.flatMap(([u,v,z])=>[u,v,z-height])));entry={vertices,bytes:vertices.byteLength+key.length*2+64};adaptiveCache.set(key,entry);adaptiveBytes+=entry.bytes;while(adaptiveBytes>256*1024&&adaptiveCache.size){const oldest=adaptiveCache.keys().next().value;adaptiveBytes-=adaptiveCache.get(oldest).bytes;adaptiveCache.delete(oldest);}}
  const result=[];for(let i=0;i<entry.vertices.length;i+=9)result.push(Array.from({length:3},(_,j)=>[entry.vertices[i+j*3],entry.vertices[i+j*3+1],entry.vertices[i+j*3+2]+height]));return result;
 }
 // A cardinal neighbor is always closer than either adjoining diagonal rectangle.
 // Removing those dominated diagonals keeps a straight bank to two faces.
 mask=minimalShoreMask(mask);
 const key=mask+':'+(floor===7),height=landFloorHeight(floor);let relative=cache.get(key);
 if(!relative){
  const axes=new Set();for(let i=0;i<8;i++)if(mask&(1<<i)){const [x,y]=SHORE_NEIGHBOURS[i];if(x)axes.add(x<0?'u':'U');if(y)axes.add(y<0?'v':'V');}
  const planes={u:[1,0,0],U:[-1,0,1],v:[0,1,0],V:[0,-1,1]},lines=[];
  for(const a of axes)for(const b of axes)if(a<b)lines.push(planes[a].map((v,i)=>v-planes[b][i]));
  const d=(height-(shoreWaterHeight(floor)-SHORE_BANK.depth))/shoreSlope(mask,floor)-(mask&SHORE_WET?1:0);
  if(d>0&&d<1)for(const axis of axes){const [a,b,c]=planes[axis];lines.push([a,b,c-d]);}
  let polygons=[[[0,0],[1,0],[1,1],[0,1]]];
  for(const [a,b,c]of lines){const next=[];for(const p of polygons){const values=p.map(q=>a*q[0]+b*q[1]+c);if(Math.min(...values)<-epsilon&&Math.max(...values)>epsilon){next.push(clipPolygon(p,a,b,c),clipPolygon(p,a,b,c,false));}else next.push(p);}polygons=next;}
  relative=[];
  for(const polygon of polygons)for(let i=1;i<polygon.length-1;i++){
   const t=[polygon[0],polygon[i],polygon[i+1]],area=(t[1][0]-t[0][0])*(t[2][1]-t[0][1])-(t[1][1]-t[0][1])*(t[2][0]-t[0][0]);
   if(Math.abs(area)>epsilon)relative.push(t.map(([u,v])=>Object.freeze([u,v,shoreHeight(mask,floor,u,v)-height])));
  }
  relative=Object.freeze(relative.map(Object.freeze));cache.set(key,relative);
 }
 return relative.map(t=>t.map(([u,v,z])=>[u,v,z+height]));
}

/** Shared edge samples join neighboring banks without cracks. */
function adaptiveTriangles(mask,floor,neighbours,profile){
 const own=shoreTriangles(mask,floor,null,profile),edges=[],triangles=[];
 const height=(u,v)=>{let h=shoreHeight(mask,floor,u,v,profile);for(let i=0;i<8;i++){const [dx,dy]=SHORE_NEIGHBOURS[i],x=u-dx,y=v-dy;if(neighbours[i]&&x>=-epsilon&&x<=1+epsilon&&y>=-epsilon&&y<=1+epsilon)h=Math.min(h,shoreHeight(neighbours[i],floor,x,y,profile));}return h;};
 for(const [a,b,index]of[[[0,0],[1,0],1],[[1,0],[1,1],4],[[1,1],[0,1],6],[[0,1],[0,0],3]]){
  const [dx,dy]=SHORE_NEIGHBOURS[index],other=neighbours[index],samples=new Set([0,1]),point=t=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t],at=(u,v)=>Math.abs(b[0]-a[0])?(u-a[0])/(b[0]-a[0]):(v-a[1])/(b[1]-a[1]);
  for(const [mesh,x,y]of[[own,0,0],...(other?[[shoreTriangles(other,floor,null,profile),dx,dy]]:[])])for(const t of mesh)for(const p of t){const u=p[0]+x,v=p[1]+y,f=at(u,v),q=point(f);if(f>=-epsilon&&f<=1+epsilon&&Math.hypot(q[0]-u,q[1]-v)<epsilon)samples.add(Math.max(0,Math.min(1,f)));}
  let ordered=[...samples].sort((a,b)=>a-b);if(other)for(let i=0;i<ordered.length-1;i++){const lo=ordered[i],hi=ordered[i+1],difference=t=>{const[u,v]=point(t);return shoreHeight(mask,floor,u,v,profile)-shoreHeight(other,floor,u-dx,v-dy,profile);},l=difference(lo),h=difference(hi);if(l*h<-epsilon)samples.add(lo+(hi-lo)*l/(l-h));}
  edges.push({a,b,point,at,ordered:[...samples].sort((a,b)=>a-b)});
 }
 for(const t of own){const polygon=[];let changed=false;
  for(let i=0;i<3;i++){const p=t[i],q=t[(i+1)%3],h=height(p[0],p[1]);polygon.push([p[0],p[1],h]);if(Math.abs(h-p[2])>epsilon)changed=true;
   for(const edge of edges){const lo=edge.at(p[0],p[1]),hi=edge.at(q[0],q[1]),a=edge.point(lo),b=edge.point(hi);if(Math.hypot(a[0]-p[0],a[1]-p[1])>epsilon||Math.hypot(b[0]-q[0],b[1]-q[1])>epsilon)continue;const points=edge.ordered.filter(n=>n>Math.min(lo,hi)+epsilon&&n<Math.max(lo,hi)-epsilon);if(hi<lo)points.reverse();for(const n of points){const xy=edge.point(n);polygon.push([...xy,height(...xy)]);changed=true;}}
  }
  if(!changed){triangles.push(t);continue;}const u=t.reduce((n,p)=>n+p[0],0)/3,v=t.reduce((n,p)=>n+p[1],0)/3,center=[u,v,shoreHeight(mask,floor,u,v,profile)];for(let i=0;i<polygon.length;i++){const p=polygon[i],q=polygon[(i+1)%polygon.length];if(Math.abs((p[0]-u)*(q[1]-v)-(p[1]-v)*(q[0]-u))>epsilon)triangles.push([center,p,q]);}
 }return triangles;
}

const profileMeshes=new WeakMap(),profileKnots=new WeakMap();
// Shared read-only XYZ triples, relative to the tile origin and its storey's ground height.
export function profiledShoreVertices(mask,floor,neighbours,profile){
 if(!neighbours?.length)mask=minimalShoreMask(mask);
 let knots=profileKnots.get(profile);if(!knots){knots=new Map();profileKnots.set(profile,knots);}const depth=landFloorHeight(floor)-shoreWaterHeight(floor)+SHORE_BANK.depth;let levels=knots.get(depth);if(!levels){levels=profileLevels(profile,depth);knots.set(depth,levels);}
 let cache=profileMeshes.get(profile);if(!cache){cache=new Map();profileMeshes.set(profile,cache);}const key=mask+':'+(floor===7)+':'+(neighbours??[]).join(',');
 let relative=cache.get(key);const ground=landFloorHeight(floor);if(!relative){
  let triangles;
  if(neighbours?.length)triangles=adaptiveTriangles(mask,floor,neighbours,profile);
  else{
   const axes=new Set();for(let i=0;i<8;i++)if(mask&(1<<i)){const[x,y]=SHORE_NEIGHBOURS[i];if(x)axes.add(x<0?'u':'U');if(y)axes.add(y<0?'v':'V');}
   const planes={u:[1,0,0],U:[-1,0,1],v:[0,1,0],V:[0,-1,1]};
   function split(polygons,a,b,c){
    const result=[];
    for(const polygon of polygons){
     let low=Infinity,high=-Infinity;
     for(const [x,y] of polygon){const d=a*x+b*y+c;low=Math.min(low,d);high=Math.max(high,d);}
     if(low<-epsilon&&high>epsilon)result.push(clipPolygon(polygon,a,b,c),clipPolygon(polygon,a,b,c,false));
     else result.push(polygon);
    }
    return result;
   }
   let polygons=[[[0,0],[1,0],[1,1],[0,1]]];for(const a of axes)for(const b of axes)if(a<b)polygons=split(polygons,...planes[a].map((v,i)=>v-planes[b][i]));
   triangles=[];for(const polygon of polygons){
    const u=polygon.reduce((n,p)=>n+p[0],0)/polygon.length,v=polygon.reduce((n,p)=>n+p[1],0)/polygon.length,d=profileDistance(mask,u,v),h=1e-6,a=(profileDistance(mask,u+h,v)-d)/h,b=(profileDistance(mask,u,v+h)-d)/h,c=d-a*u-b*v;
    let strips=[polygon];for(const level of levels)strips=split(strips,a,b,c-level);
    for(const strip of strips)for(let i=1;i<strip.length-1;i++){const t=[strip[0],strip[i],strip[i+1]];if(Math.abs((t[1][0]-t[0][0])*(t[2][1]-t[0][1])-(t[1][1]-t[0][1])*(t[2][0]-t[0][0]))>epsilon)triangles.push(t.map(([x,y])=>[x,y,shoreHeight(mask,floor,x,y,profile)]));}
   }
  }
  relative=new Float64Array(triangles.length*9);
  let at=0;
  for(const triangle of triangles)for(const [u,v,z] of triangle){
   relative[at++]=u;relative[at++]=v;relative[at++]=z-ground;
  }
  cache.set(key,relative);if(cache.size>128)cache.delete(cache.keys().next().value);
 }return relative;
}
