import {validShoreStandard} from './shore-banks.mjs';
import {coastalBoxes,coastalCandidates} from './coastal-geometry.mjs';
import {hullGeometry,resolveHullCollision,collisionSubsteps} from './ship-collision.mjs';
import {attachLand} from './land-world.mjs';
import {LAND_VERTICAL_LAYOUT} from './land-surfaces.mjs';

/** Greedy rectangles retain holes/channels; the original tile objects are discarded. */
export function compactCoastGrid(grid,scale=1,maxSpan=8){
 const height=grid.length,width=grid[0]?.length??0,used=new Uint8Array(width*height),rects=[];
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  const kind=grid[y][x];if(!kind||used[y*width+x])continue;
  let w=1,h=1;while(w<maxSpan&&x+w<width&&grid[y][x+w]===kind&&!used[y*width+x+w])w++;
  outer:while(h<maxSpan&&y+h<height){for(let i=0;i<w;i++)if(grid[y+h][x+i]!==kind||used[(y+h)*width+x+i])break outer;h++;}
  for(let j=0;j<h;j++)for(let i=0;i<w;i++)used[(y+j)*width+x+i]=1;
  rects.push([x*scale,y*scale,w*scale,h*scale,kind-1]);
 }
 return rects;
}
const finite=(n,min,max)=>Number.isFinite(n)&&n>=min&&n<=max;
const validatedMaps=new WeakSet();
function freeze(value){if(value&&typeof value==='object'){for(const item of Object.values(value))freeze(item);Object.freeze(value);}return value;}
export function validateCoastalMap(input){
 if(input&&validatedMaps.has(input))return input;
 if(!input||JSON.stringify(input).length>96000||input.version!==1||!finite(input.width,128,2048)||!finite(input.height,128,2048)||!finite(input.cellSize,1,32)||!/^[a-z0-9-]{1,48}$/.test(input.id??'')||typeof input.name!=='string'||input.name.length>64||!Array.isArray(input.rects)||input.rects.length>2048||!Array.isArray(input.props)||input.props.length>96||!Array.isArray(input.ports)||input.ports.length!==1)throw Error('Invalid or unbounded coastal map.');
 if(input.shoreline&&!validShoreStandard(input.shoreline))throw Error('Invalid shoreline profile descriptor.');
 const {width,height}=input;
 for(const [list,size]of [[input.rects,5],[input.props,7]])for(const r of list){
  if(!Array.isArray(r)||r.length!==size||r.some(n=>!Number.isFinite(n))||r[0]<0||r[1]<0||r[2]<=0||r[3]<=0||r[0]+r[2]>width||r[1]+r[3]>height||!Number.isInteger(r.at(-1))||!finite(r.at(-1),0,size===5?3:6)||size===7&&(!finite(r[4],0,20)||r[5]<=r[4]||r[5]>30))throw Error('Invalid coastal rectangle.');
 }
 const p=input.ports[0];if(!/^[a-z0-9-]{1,48}$/.test(p.id??'')||typeof p.name!=='string'||p.name.length>64||!finite(p.x,30,width-30)||!finite(p.y,30,height-30)||p.radius!==20||!finite(p.heading,-Math.PI,Math.PI))throw Error('Invalid coastal port.');
 if(input.raster&&(!/^(?:\/(?:pirates|fishing|lantern))?\/coastal-native\/[a-z0-9-]{1,48}\/manifest\.json$/.test(input.raster.url??'')||Object.keys(input.raster).some(k=>!['url','stream'].includes(k))||input.raster.stream!==undefined&&input.raster.stream!==true))throw Error('Invalid native coastal raster.');
 if(input.land&&(input.land.oceanRise!==undefined&&!finite(input.land.oceanRise,0,1)||input.land.oceanDepth!==undefined&&(input.land.oceanDepth!==1||input.land.surfaceModels!==1)||input.land.layout!==undefined&&input.land.layout!==LAND_VERTICAL_LAYOUT.version||input.land.surfaceModels!==undefined&&input.land.surfaceModels!==1||(input.land.surfaceModels===1?!/^[a-f0-9]{64}$/.test(input.land.surfaceRevision??''):input.land.surfaceRevision!==undefined)||!/^(?:\/(?:pirates|fishing|lantern))?\/coastal-native\/mainland\/land-index\.json$/.test(input.land.url??'')||!/^[a-f0-9]{64}$/.test(input.land.revision??'')||Object.keys(input.land).some(k=>!['url','revision','layout','surfaceModels','surfaceRevision','oceanDepth','oceanRise'].includes(k))))throw Error('Invalid land collision descriptor.');
 const coast=structuredClone({version:1,id:input.id,name:input.name,width,height,cellSize:input.cellSize,rects:input.rects,props:input.props,ports:input.ports,...(input.shoreline?{shoreline:input.shoreline}:{}),...(input.raster?{raster:input.raster}:{}),...(input.land?{land:input.land}:{})});
 if(coastalBoxes(coast).some(b=>b.land&&p.x+23>b.x&&p.x-23<b.x+b.w&&p.y+23>b.y&&p.y-23<b.y+b.h))throw Error('Port needs open water clearance.');
 freeze(coast);validatedMaps.add(coast);return coast;
}
const collider=box=>{const w=box.w/2,h=box.h/2;return {x:box.x+w,y:box.y+h,heading:0,vx:0,vy:0,turnRate:0,mass:Infinity,inertia:Infinity,fixed:true,centerOfMass:{x:0,y:0},geometry:{radius:Math.hypot(w,h),polygons:[[{x:-w,y:-h},{x:w,y:-h},{x:w,y:h},{x:-w,y:h}]],bowTips:[]}};};

export function coastBlocked(profile,point,radius=0){return [...coastalCandidates(profile,point.x-radius,point.y-radius,point.x+radius,point.y+radius)].some(b=>b.land&&point.x+radius>b.x&&point.x-radius<b.x+b.w&&point.y+radius>b.y&&point.y-radius<b.y+b.h);}
export function coastalWaterPoint(profile,point,radius=4){
  const {width,height}=profile,valid=p=>p.x>radius+10&&p.y>radius+10&&p.x<width-radius-10&&p.y<height-radius-10&&!coastBlocked(profile,p,radius);
  if(valid(point))return point;
  for(let r=6;r<Math.max(width,height);r+=6)for(let n=0;n<16;n++){const angle=n*Math.PI/8,p={x:point.x+Math.cos(angle)*r,y:point.y+Math.sin(angle)*r};if(valid(p))return p;}
  throw Error('Coastal map has no navigable water.');
 }

export function coastalSpawns(profile,count,{spacing=50,clearance=23}={}){
 const points=[],home=profile.ports[0];
 for(let radius=0;radius<Math.max(profile.width,profile.height)&&points.length<count;radius+=6)for(let n=0;n<32&&points.length<count;n++){
  const angle=n*Math.PI/16,p={x:home.x+Math.cos(angle)*radius,y:home.y+Math.sin(angle)*radius};
  if(p.x<=clearance+10||p.y<=clearance+10||p.x>=profile.width-clearance-10||p.y>=profile.height-clearance-10||coastBlocked(profile,p,clearance)||points.some(q=>Math.hypot(p.x-q.x,p.y-q.y)<spacing))continue;
  points.push({...p,heading:Math.atan2(home.y-p.y,home.x-p.x)});
 }
 if(points.length!==count)throw Error('Coast has insufficient separated ship berths.');return points;
}

export class CoastalWorld{
 constructor(world,input,{spawnShips=true}={}){
  this.world=world;this.profile=validateCoastalMap(input);this.colliders=new WeakMap();this.creatureBodies=new WeakMap();this.port=this.profile.ports[0];
  world.map={...world.map,id:this.profile.id,name:this.profile.name,width:this.profile.width,height:this.profile.height,waterOnly:false,coast:this.profile};
  attachLand(world,this.profile);
  if(this.profile.shoreline?.profile){world.environment.effects={...world.environment.effects,seaLevel:this.profile.shoreline.profile.seaLevel};}
  if(spawnShips)for(const ship of world.allShips??world.ships)Object.assign(ship,{x:this.port.x,y:this.port.y,heading:this.port.heading});
 }
 nearby(point,radius){return [...coastalCandidates(this.profile,point.x-radius,point.y-radius,point.x+radius,point.y+radius)].filter(b=>b.land).map(b=>{let body=this.colliders.get(b);if(!body){body=collider(b);this.colliders.set(b,body);}return body;});}
 blocked(point,radius=0){return coastBlocked(this.profile,point,radius);}
 waterPoint(point,radius=4){return coastalWaterPoint(this.profile,point,radius);}
 substeps(dt){return collisionSubsteps(this.world.allShips??this.world.ships,dt);}
 resolveBody(body,passes){
  const radius=hullGeometry(body).radius;
  for(let pass=0;pass<passes;pass++){
   let contact=false;for(const shore of this.nearby(body,radius))if(resolveHullCollision(body,shore))contact=true;
   // Re-query after separation moves the body; an unchanged body cannot gain a new contact.
   if(!contact)break;
  }
 }
 resolve(){
  const w=this.world;
  for(const ship of w.ships)if(ship.phase==='sailing')this.resolveBody(ship,3);
  for(const actor of w.crew)if(actor.water&&!actor.water.carrierId){
   const p=actor.water,r=.35;
   for(const b of coastalCandidates(this.profile,p.x-r,p.y-r,p.x+r,p.y+r)){
    if(!b.land||p.x+r<=b.x||p.x-r>=b.x+b.w||p.y+r<=b.y||p.y-r>=b.y+b.h)continue;
    const options=[['x',b.x-r-.001-p.x],['x',b.x+b.w+r+.001-p.x],['y',b.y-r-.001-p.y],['y',b.y+b.h+r+.001-p.y]].sort((a,b)=>Math.abs(a[1])-Math.abs(b[1]));
    const [axis,delta]=options[0];p[axis]+=delta;p[axis==='x'?'vx':'vy']=0;
   }
  }
  for(const c of w.creatures??[]){
   if(c.summon||c.escapeAt!==undefined||c.serpentine||c.breach||['cargo','dead','lost'].includes(c.state)||w.krakens?.get(c.id)&&w.krakens.get(c.id).phase!=='revealed')continue;
   let body=this.creatureBodies.get(c);if(!body){const l=Math.max(.5,c.length/2),h=Math.max(.3,c.width/2);body={geometry:{radius:Math.hypot(l,h),bowTips:[],polygons:[Array.from({length:8},(_,i)=>({x:Math.cos(i*Math.PI/4)*l,y:Math.sin(i*Math.PI/4)*h}))]},centerOfMass:{x:0,y:0}};this.creatureBodies.set(c,body);}
   Object.assign(body,{x:c.x,y:c.y,heading:c.heading,vx:c.vx,vy:c.vy,turnRate:c.turnRate,mass:c.mass,inertia:c.inertia});
   this.resolveBody(body,2);
   for(const key of ['x','y','vx','vy','turnRate'])c[key]=body[key];
  }
 }
}
