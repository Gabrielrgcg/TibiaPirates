import models from '../assets/ship-construction/models.json' with {type:'json'};
import {hullStructure} from './hull-structure.mjs';
import {convexHull,transformPolygon} from './convex-geometry.mjs';
import {pieceDamageId} from './piece-identity.mjs';
import {slideOnDeck,PLAYER_RADIUS} from './deck-collision.mjs';
import {deckElevation} from './deck-geometry.mjs';

const geometry=new WeakMap(),profiles=new Map(),damage=new WeakMap(),spatial=new WeakMap(),EMPTY=Object.freeze([]),EPS=1e-7;
const barrierKind=kind=>/^construction-(hull-|deck-rail)/.test(kind);
function profile(kind){
 if(profiles.has(kind))return profiles.get(kind);
 const points=[];let low=Infinity,high=-Infinity;
 for(const p of models[kind]?.scene.parts??[])if(p.visible!==false&&p.operation!=='Subtract'&&!['shutter','hinges','seams'].includes(p.group)){
  const [a,b,c]=[p.rx,p.ry,p.rz].map(v=>v*Math.PI/180),ca=Math.cos(a),sa=Math.sin(a),cb=Math.cos(b),sb=Math.sin(b),cc=Math.cos(c),sc=Math.sin(c);
  for(const X of [-p.sx/2,p.sx/2])for(const Y of [-p.sy/2,p.sy/2])for(const Z of [-p.sz/2,p.sz/2]){
   const y=Y*ca-Z*sa,z=Y*sa+Z*ca,x=X*cb+z*sb,zz=-X*sb+z*cb;
   points.push({x:(p.x+x*cc-y*sc)/32,y:(p.y+x*sc+y*cc)/32});low=Math.min(low,(p.z+zz)/32);high=Math.max(high,(p.z+zz)/32);
  }
 }
 const result={polygon:convexHull(points),low,high};profiles.set(kind,result);return result;
}
/** Player guard envelopes retain the native outline/height; cannon apertures remain projectile geometry. */
export function shipBarriers(ship){
 if(!ship?.layout?.construction)return EMPTY;
 const parts=hullStructure(ship);let cached=geometry.get(parts);
 if(!cached||cached.count!==parts.length){
  const all=parts.filter(p=>barrierKind(p.kind)).map(p=>{
   const shape=profile(p.kind),polygon=transformPolygon(shape.polygon,{x:p.x,y:p.y,heading:(p.rotation??0)*Math.PI/180});
   return {id:pieceDamageId(p),polygon,low:p.z+shape.low,high:p.z+shape.high,left:Math.min(...polygon.map(v=>v.x)),right:Math.max(...polygon.map(v=>v.x)),bottom:Math.min(...polygon.map(v=>v.y)),top:Math.max(...polygon.map(v=>v.y))};
  });cached={count:parts.length,all,states:new Map()};geometry.set(parts,cached);
 }
 const components=ship.components??EMPTY;if(cached.componentSource===components&&cached.revision===ship.damageRevision)return cached.active;
 cached.componentSource=components;cached.revision=ship.damageRevision;let state=damage.get(components);
 if(!state||state.revision!==ship.damageRevision){state={revision:ship.damageRevision,broken:new Set(components.filter(c=>c.destroyed||c.hp<=0).map(c=>c.id))};damage.set(components,state);}
 const broken=cached.all.filter(p=>state.broken.has(p.id+':hull')),key=broken.map(p=>p.id).join('|');if(!key)return cached.active=cached.all;
 if(!cached.states.has(key)){if(cached.states.size>=8)cached.states.delete(cached.states.keys().next().value);const removed=new Set(broken);cached.states.set(key,cached.all.filter(p=>!removed.has(p)));}
 return cached.active=cached.states.get(key);
}
function bodyOverlap(p,barrier,t=0){const z=p.bodyZ??p.z??.85,end=p.bodyEndZ??z,feet=z+(end-z)*t;return feet<barrier.high-EPS&&feet+(p.bodyHeight??1.1)>barrier.low+EPS;}
function candidates(barriers,p,q=p,radius=PLAYER_RADIUS){
 if(!barriers.length||radius>.5)return barriers;
 let grid=spatial.get(barriers);if(!grid){
  grid=new Map();for(const b of barriers)for(let x=Math.floor(b.left-.5);x<=Math.floor(b.right+.5);x++)for(let y=Math.floor(b.bottom-.5);y<=Math.floor(b.top+.5);y++){
   const key=`${x}:${y}`;if(!grid.has(key))grid.set(key,[]);grid.get(key).push(b);
  }spatial.set(barriers,grid);
 }
 const x0=Math.floor(Math.min(p.x,q.x)),x1=Math.floor(Math.max(p.x,q.x)),y0=Math.floor(Math.min(p.y,q.y)),y1=Math.floor(Math.max(p.y,q.y));
 if(x0===x1&&y0===y1)return grid.get(`${x0}:${y0}`)??EMPTY;
 const result=new Set();for(let x=x0;x<=x1;x++)for(let y=y0;y<=y1;y++)for(const b of grid.get(`${x}:${y}`)??EMPTY)result.add(b);return result;
}
function contact(point,barrier){
 let squared=Infinity,closest,normal,inside=true;
 const polygon=barrier.polygon;
 for(let i=0;i<polygon.length;i++){
  const a=polygon[i],b=polygon[(i+1)%polygon.length],dx=b.x-a.x,dy=b.y-a.y,len2=dx*dx+dy*dy;
  if(dx*(point.y-a.y)-dy*(point.x-a.x)<-EPS)inside=false;
  const t=Math.max(0,Math.min(1,((point.x-a.x)*dx+(point.y-a.y)*dy)/len2)),q={x:a.x+dx*t,y:a.y+dy*t},d=(point.x-q.x)**2+(point.y-q.y)**2;
  if(d<squared){squared=d;closest=q;const length=Math.sqrt(len2);normal={x:dy/length,y:-dx/length};}
 }
 const distance=Math.sqrt(squared);if(distance>EPS)normal=inside?{x:(closest.x-point.x)/distance,y:(closest.y-point.y)/distance}:{x:(point.x-closest.x)/distance,y:(point.y-closest.y)/distance};
 return {distance:inside?-distance:distance,normal};
}
export function clearOfShipBarriers(point,ship,radius=PLAYER_RADIUS){
 for(const b of candidates(shipBarriers(ship),point,point,radius))if(point.x>=b.left-radius&&point.x<=b.right+radius&&point.y>=b.bottom-radius&&point.y<=b.top+radius&&bodyOverlap(point,b)&&contact(point,b).distance<radius-EPS)return false;return true;
}
function sweepBarrier(start,delta,b,radius){
 if(Math.max(start.x,start.x+delta.x)<b.left-radius||Math.min(start.x,start.x+delta.x)>b.right+radius||Math.max(start.y,start.y+delta.y)<b.bottom-radius||Math.min(start.y,start.y+delta.y)>b.top+radius)return null;
 const initial=contact(start,b);
 if(initial.distance<radius-EPS&&bodyOverlap(start,b))return delta.x*initial.normal.x+delta.y*initial.normal.y>=-EPS?null:{t:0,normal:initial.normal,id:b.id};
 let hit=null;
 const accept=(t,normal)=>{if(t>=-EPS&&t<=1&&bodyOverlap(start,b,Math.max(0,t))&&(!hit||t<hit.t))hit={t:Math.max(0,t),normal,id:b.id};};
 for(let i=0;i<b.polygon.length;i++){
  const a=b.polygon[i],q=b.polygon[(i+1)%b.polygon.length],ex=q.x-a.x,ey=q.y-a.y,len=Math.hypot(ex,ey),normal={x:ey/len,y:-ex/len},speed=delta.x*normal.x+delta.y*normal.y;
  if(speed<-EPS){const t=(radius-(start.x-a.x)*normal.x-(start.y-a.y)*normal.y)/speed,along=((start.x+delta.x*t-a.x)*ex+(start.y+delta.y*t-a.y)*ey)/(len*len);if(along>=0&&along<=1)accept(t,normal);}
  const px=start.x-a.x,py=start.y-a.y,A=delta.x**2+delta.y**2,B=px*delta.x+py*delta.y,C=px*px+py*py-radius*radius,D=B*B-A*C;
  if(A>EPS&&B<0&&D>=0){const t=(-B-Math.sqrt(D))/A,x=px+delta.x*t,y=py+delta.y*t,l=Math.hypot(x,y);if(l>EPS)accept(t,{x:x/l,y:y/l});}
 }
 return hit;
}
export function sweepShipBarriers(start,delta,ship,radius=PLAYER_RADIUS){
 return firstContact(shipBarriers(ship),start,delta,radius);
}
function firstContact(barriers,start,delta,radius){let first=null;for(const b of candidates(barriers,start,{x:start.x+delta.x,y:start.y+delta.y},radius)){const hit=sweepBarrier(start,delta,b,radius);if(hit&&(!first||hit.t<first.t))first=hit;}return first;}
export function slideOnShip(start,delta,objects,ship,{radius=PLAYER_RADIUS,height=1.1,lift=0,endLift=lift,onContact}={}){
 const barriers=shipBarriers(ship);if(!barriers.length)return slideOnDeck(start,delta,objects,radius);
 const ground=deckElevation(start,ship),endGround=deckElevation({...start,x:start.x+delta.x,y:start.y+delta.y},ship);
 const point={...start,bodyZ:ground+lift,bodyEndZ:endGround+endLift,bodyHeight:height};
 const result=slideOnDeck(point,delta,objects,radius,{onContact,sweep:(p,d)=>firstContact(barriers,p,d,radius)});
 const {bodyZ,bodyEndZ,bodyHeight,...local}=result.local;return {...result,local};
}
