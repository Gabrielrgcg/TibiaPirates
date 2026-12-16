import {actorProjection,castsWorldShadow,corners,fixtureProfile,fixtureHeight,hull,modelLightKey,handPosition,shadowHull,sunOffset,sunShadowStrength} from './lighting.mjs';
import {layoutDeckIndex,shipClass} from '../../naval/src/ship-classes.mjs';
import {deckContains} from '../../naval/src/deck-geometry.mjs';
import {shipEntityLayer} from '../../naval/src/construction-view.mjs';
import {floorAtHeight,landFloorHeight,LAND_LAST_FLOOR,LAND_SLAB_THICKNESS,LAND_STOREY_HEIGHT} from '../../naval/src/land-surfaces.mjs';

const SIZE=32,PIXELS=4,PERIOD=1000/12;
export const PLAYER_SHADE_SIZE=8; // metres, including a margin around the longest projection
const styles={
 lamp:[5,'255,203,123'],wall:[4.5,'255,154,64'],fire:[4,'255,115,40'],torch:[4,'255,177,88'],
 aura:[4,'209,225,255'],energy:[3,'157,133,255'],ice:[3,'110,207,255'],
};
function canvas(size,willReadFrequently=false){const c=document.createElement('canvas');c.width=c.height=size;c.getContext('2d',{willReadFrequently});return c;}
// Cross-body distance in metres and fractional height, from boots to head.
const figure=[[-.18,0],[-.04,0],[0,.39],[.07,0],[.19,0],[.14,.5],[.21,.44],[.25,.49],[.20,.76],[.10,.80],[.10,.94],[.06,1],[-.06,1],[-.10,.94],[-.10,.80],[-.20,.76],[-.25,.49],[-.21,.44],[-.14,.5]];
function fixtureIntensity({x,y,radius,weight,entry},point){
 const image=entry.image;
 entry.pixels??=image.getContext('2d').getImageData(0,0,image.width,image.height).data;
 const col=Math.floor((point.x-x+radius)*PIXELS),row=Math.floor((point.y-y+radius)*PIXELS);
 return entry.pixels[(row*image.width+col)*4+3]/255*weight;
}
function path(ctx,points){if(!points.length)return;ctx.moveTo(...points[0]);for(let i=1;i<points.length;i++)ctx.lineTo(...points[i]);ctx.closePath();}
function sunPath(ctx,r,sun,base){
 const [dx,dy]=sunOffset(sun,r[5]-base),x=r[0]+(dx<0?r[2]:0),y=r[1]+(dy<0?r[3]:0);
 const endX=x+(dx<0?-r[2]:r[2]),endY=y+(dy<0?-r[3]:r[3]);
 ctx.moveTo(x,y);
 if((dx<0)===(dy<0)){ctx.lineTo(endX,y);ctx.lineTo(endX+dx,y+dy);ctx.lineTo(endX+dx,endY+dy);ctx.lineTo(x+dx,endY+dy);ctx.lineTo(x,endY);}
 else{ctx.lineTo(x,endY);ctx.lineTo(x+dx,endY+dy);ctx.lineTo(endX+dx,endY+dy);ctx.lineTo(endX+dx,y+dy);ctx.lineTo(endX,y);}
 ctx.closePath();
}
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const fits=(r,x,y,d)=>r[0]<=x+d&&r[0]+r[2]>=x-d&&r[1]<=y+d&&r[1]+r[3]>=y-d;
const magic=kind=>kind==='ice'||kind==='energy'?kind:'fire';
function worldEmitters(state,player,getPosition,lights){
 const result=[];
 function fixture(x,y,base,floor,type,key,height=fixtureHeight(type),weight=1){
  const kind=fixtureProfile(type);if(kind&&weight>0)result.push({x,y,base,floor,z:base+height,kind,key,weight:Math.min(2,weight*(1+fixtureHeight(type)**2)/(1+height**2))});
 }
 for(const [x,y,f,type,height,strength,id] of state.fixedLights??[])fixture(x,y,landFloorHeight(f),f,type,id??'wall:'+x+':'+y+':'+f+':'+type,height,strength);
 for(const o of state.worldItems??[])if(o.count>0&&fixtureProfile(o.type)){
  const m=lights?.[modelLightKey(o.type)],p=o.position,base=p.z-(m?.floor??0)*LAND_STOREY_HEIGHT;
  fixture(p.x+(m?.x??0),p.y+(m?.y??0),base,floorAtHeight(base),o.type,o.id,m?.height,m?.strength);
 }
 for(const f of state.fields??[])if(f.type==='firefield')fixture(f.x,f.y,f.z,floorAtHeight(f.z),1423,f.id);
 for(const actor of state.crew){
  if(!actor.light||actor.dead)continue;
  const p=getPosition(actor);if(!p)continue;
  result.push({...handPosition(p,actor.facing,actor.light),base:p.z,floor:actor.groundSurface?.floor??floorAtHeight(p.z),kind:actor.light==='aura'?'aura':'torch',key:actor.id,hand:actor.light,actor,local:actor.id===player.id});
 }
 for(const e of state.events??[]){
  const age=state.time-e.time;if(e.type!=='spell-light'||age<0||age>.55)continue;
  const t=e.element==='fireball'?Math.min(1,age/.18):1,x=e.origin.x+(e.position.x-e.origin.x)*t,y=e.origin.y+(e.position.y-e.origin.y)*t;
  const base=e.origin.z+(e.position.z-e.origin.z)*t,kind=magic(e.element),floor=floorAtHeight(base);
  result.push({x,y,z:base+.6,base,floor,kind,plain:true,weight:1-age/.55,key:kind+Math.floor(x)+':'+Math.floor(y)+':'+floor});
 }
 return result;
}

// One horizontal sample per storey serves ground, standing objects and characters.
const receiverHeight=floor=>landFloorHeight(floor)+.65;
function lightOnFloor(source,floor){
 if(source.floor===floor)return source;
 const radius=styles[source.kind][0],receiver=receiverHeight(floor),dz=Math.abs(receiver-source.z);
 if(dz>=radius)return;
 return {...source,receiver,reach:Math.sqrt(radius*radius-dz*dz),weight:(source.weight??1)*(1-dz/radius)**1.5};
}
// Clip each face to the space between emitter and receiver before projecting it.
// Openings are already cut out of these collision surfaces by the world model.
function projectedFace(face,source,receiver){
 const dz=receiver-source.z;
 let vertices=face.map(([x,y,z])=>[x-source.x,y-source.y,(z-source.z)/dz]);
 for(const [edge,sign] of [[.001,1],[1,-1]]){
  const clipped=[];
  for(let i=0;i<vertices.length;i++){
   const a=vertices[i],b=vertices[(i+1)%vertices.length],inside=(a[2]-edge)*sign>=0;
   if(inside)clipped.push(a);
   if(inside!==((b[2]-edge)*sign>=0)){
    const t=(edge-a[2])/(b[2]-a[2]);
    clipped.push([a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1]),edge]);
   }
  }
  vertices=clipped;
 }
 return vertices.map(([x,y,t])=>[source.x+x/t,source.y+y/t]);
}
function crossFloorMask(ctx,source,receiver,solids,surfaces){
 const low=Math.min(source.z,receiver),high=Math.max(source.z,receiver);
 const project=(points,z)=>{
  const scale=(receiver-source.z)/(z-source.z);
  return points.map(([x,y])=>[source.x+(x-source.x)*scale,source.y+(y-source.y)*scale]);
 };
 for(const r of solids){
  const lo=Math.max(low+.001,r[4]),hi=Math.min(high-.001,r[5]);
  if(hi<=lo)continue;
  const points=corners(r);
  path(ctx,hull(project(points,lo).concat(project(points,hi))));
 }
 for(const {r} of surfaces){
  if(r.triangle){path(ctx,hull(projectedFace(r.triangle,source,receiver)));continue;}
  if(r[5]===r[6]&&r[5]===r[7]&&r[5]===r[8]){
   const z=r[4]+r[5],t=(z-source.z)/(receiver-source.z);
   if(t>=.001&&t<=1)path(ctx,project(corners(r),z));
  }else{
   const [a,b,c,d]=corners(r).map(([x,y],i)=>[x,y,r[4]+r[5+i]]);
   path(ctx,hull(projectedFace([a,b,d],source,receiver)));path(ctx,hull(projectedFace([b,c,d],source,receiver)));
  }
 }
}
function stamp(source,solids,reuse,surfaces=[]){
 let origin=source;
 if(source.kind==='wall'){
  const wall=solids.find(r=>fits(r,source.x,source.y,0)&&r[5]>source.z);
  if(wall){const [x,y,w,d]=wall,dx=source.x-x-w/2,dy=source.y-y-d/2;
   origin=w/2-Math.abs(dx)<d/2-Math.abs(dy)?{...source,x:x+(dx<0?-.02:w+.02)}:{...source,y:y+(dy<0?-.02:d+.02)};
  }
 }
 const [radius,rgb]=styles[source.kind],size=Math.ceil(radius*2*PIXELS),image=reuse??canvas(size,true),ctx=image.getContext('2d');
 ctx.resetTransform();ctx.globalCompositeOperation='source-over';ctx.clearRect(0,0,size,size);
 const gradient=ctx.createRadialGradient(size/2,size/2,0,size/2,size/2,(source.reach??radius)*PIXELS);
 gradient.addColorStop(0,'rgba('+rgb+',.93)');gradient.addColorStop(.42,'rgba('+rgb+',.48)');gradient.addColorStop(1,'rgba('+rgb+',0)');
 ctx.fillStyle=gradient;ctx.fillRect(0,0,size,size);
 ctx.setTransform(PIXELS,0,0,PIXELS,size/2-source.x*PIXELS,size/2-source.y*PIXELS);
 ctx.globalCompositeOperation='destination-out';ctx.fillStyle='#000';
 ctx.beginPath();
 if(source.receiver!==undefined&&Math.abs(source.receiver-origin.z)>.01)crossFloorMask(ctx,origin,source.receiver,solids,surfaces);
 else for(const r of solids)if(fits(r,source.x,source.y,radius)){
  path(ctx,shadowHull(r,origin,source.receiver===undefined?source.base:source.receiver-.65,radius));
 }ctx.fill();
 return image;
}
const residentIds=new WeakMap();let nextResident=1;
function environmentKey(world,state,cx,cy,radius=24){
 const g=world?.geometry,parts=[g?.placementEpoch,world?.doorRevision,state.itemGeometry?.interest,state.itemGeometry?.revision,state.mechanisms?.revision];
 if(!g?.cache)return parts.concat(g?.collisionRevision).join('/');
 const extent=radius+(g.hasPlacements?g.placementExtent+.001:0);
 for(let x=Math.floor((cx-extent)/32);x<=Math.floor((cx+extent)/32);x++)for(let y=Math.floor((cy-extent)/32);y<=Math.floor((cy+extent)/32);y++){
  const chunk=g.cache.get(x+':'+y);
  if(chunk&&!residentIds.has(chunk))residentIds.set(chunk,nextResident++);
  parts.push(chunk?residentIds.get(chunk):0);
 }
 return parts.join('/');
}
// The daylight pass samples physical geometry in world coordinates. Camera cutaways never enter this query.
function *sunCasters(world,cx,cy){
 const boxes=new Map();
 for(let x=cx-24;x<cx+24;x+=8)for(let y=cy-24;y<cy+24;y+=8){
  const data=world?.geometry.query(x,y,x+8,y+8,landFloorHeight(LAND_LAST_FLOOR)-LAND_SLAB_THICKNESS,landFloorHeight(0)+LAND_STOREY_HEIGHT);
  for(const r of data?.solids??[]){
   if(castsWorldShadow(r[7])&&world.solid(r,data,{floor:floorAtHeight(r[4]),z:r[4]}))boxes.set(r.join(','),r);
  }
  for(const {r,id} of data?.surfaces??[]){
   // Sloped banks and stairs have no rectangular horizontal lid.
   if(r.triangle||r[5]!==r[6]||r[5]!==r[7]||r[5]!==r[8])continue;
   const top=r[4]+r[5];
   boxes.set(id??r.join(','),[r[0],r[1],r[2],r[3],top-LAND_SLAB_THICKNESS,top]);
  }
  yield;
 }
 const distance=r=>Math.max(0,r[0]-cx,cx-r[0]-r[2])**2+Math.max(0,r[1]-cy,cy-r[1]-r[3])**2;
 return {x:cx,y:cy,boxes:[...boxes.values()].sort((a,b)=>distance(a)-distance(b))};
}
function *prepareRegion(world,cx,cy,floor,base,aboard,lightsOnly,cells,state){
 const receivers=canvas(SIZE*PIXELS,!lightsOnly),shade=lightsOnly?null:canvas(SIZE*PIXELS,true),ground=receivers.getContext('2d');
 ground.setTransform(PIXELS,0,0,PIXELS,(SIZE/2-cx)*PIXELS,(SIZE/2-cy)*PIXELS);ground.fillStyle='#fff';ground.beginPath();
 const blockers=new Map(),covers=new Map();
 for(let x=cx-24;x<cx+24;x+=8)for(let y=cy-24;y<cy+24;y+=8){
  const key=[x,y,floor,base,environmentKey(world,state,x+4,y+4,4)].join('/');
  let cell=cells.get(key);
  if(!cell){
   const data=world?.geometry.query(x,y,x+8,y+8,base-.1,base+3.8);
   cell={ground:[],blockers:[],roofs:[]};
   for(const r of data?.solids??[])if(r[5]>base+.13&&r[4]<base+1.7&&castsWorldShadow(r[7])&&world.solid(r,data,{z:base,floor}))cell.blockers.push([r.join(','),r]);
   for(const {r,id} of data?.surfaces??[]){
    if(r[9]===floor)cell.ground.push(r);
    else if(!lightsOnly&&r[9]<floor&&r[4]>base+.5)cell.roofs.push([id??r.join(','),r]);
   }
   if(data&&!data.missing&&cell.ground.length+cell.blockers.length+cell.roofs.length<=128){
    if(cells.size>=64)cells.delete(cells.keys().next().value);
    cells.set(key,cell);
   }
  }
  for(const [id,r] of cell.blockers)blockers.set(id,r);
  for(const [id,r] of cell.roofs)covers.set(id,r);
  for(const r of cell.ground){
   if(!r.triangle){ground.rect(r[0],r[1],r[2],r[3]);continue;}
   const [a,b,c]=r.triangle;
   // Keep all faces wound like rect(), so overlapping receiver shapes form a union.
   const clockwise=(b[0]-a[0])*(c[1]-a[1])>=(b[1]-a[1])*(c[0]-a[0]);
   ground.moveTo(a[0],a[1]);const second=clockwise?b:c,third=clockwise?c:b;ground.lineTo(second[0],second[1]);ground.lineTo(third[0],third[1]);ground.closePath();
  }
  yield;
 }
 ground.fill();
 const solidCells=new Map(),solids=[...blockers.values()];
 for(const r of solids){
  for(let x=Math.floor(Math.max(cx-24,r[0])/8);x<=Math.floor(Math.min(cx+24,r[0]+r[2])/8);x++)for(let y=Math.floor(Math.max(cy-24,r[1])/8);y<=Math.floor(Math.min(cy+24,r[1]+r[3])/8);y++){
   const key=x*4096+y;if(!solidCells.has(key))solidCells.set(key,[]);solidCells.get(key).push(r);
  }
  yield;
 }
 return {solids,solidCells,roofs:[...covers.values()],receivers,shade,aboard,sunKey:null};
}
function deckClip(ctx,ship,z){
 const localZ=z-(ship.heave??0),dx=Math.cos(ship.heading),dy=Math.sin(ship.heading);
 const rectangle=[[-.5,-.5],[.5,-.5],[.5,.5],[-.5,.5]];
 ctx.beginPath();
 function cell(x,y,outline){
  const points=(outline??rectangle).map(([a,b])=>[ship.x+(x+a)*dx-(y+b)*dy,ship.y+(x+a)*dy+(y+b)*dx]);path(ctx,points);
 }
 if(ship.layout?.version===2){for(const p of layoutDeckIndex(ship).cells)if(Math.abs((p.z??.85)-localZ)<.52&&deckContains({...p,z:localZ},ship))cell(p.x,p.y,p.outline);}
 else{const def=shipClass(ship);for(let x=-Math.ceil(def.length/2);x<=def.length/2;x++)for(let y=-Math.ceil(def.beam/2);y<=def.beam/2;y++)if(deckContains({x,y,z:localZ},ship))cell(x,y);}
 ctx.clip();
}
export class WorldLightField{
 constructor(lightsOnly=false){
  this.lightsOnly=lightsOnly;
  this.regionCells=new Map();this.cache=new Map();this.plain=new Map();this.remote=new Map();this.regions=new Map();this.version=0;this.enabled=true;this.next=0;
 }
 sunRegion(world,state,point,sunY){
  if(sunY<=0)return;
  // Overlap adjacent shadow regions so a ramp on a cell edge cannot toggle two maps.
  const anchor=(value,last)=>Math.abs(value-last)<=6?last:Math.round(value/8)*8;
  const x=anchor(point.x,this.casterX),y=anchor(point.y,this.casterY);
  const key=x+':'+y+':'+environmentKey(world,state,x,y);
  if(this.sunGeometry!==world?.geometry||this.casterKey!==key){
   this.casterX=x;this.casterY=y;this.sunGeometry=world?.geometry;this.casterKey=key;this.casterJob=sunCasters(world,x,y);
  }
  if(this.casterJob){
   const deadline=performance.now()+.65;
   do{
    const step=this.casterJob.next();
    if(step.done){this.casterRegion=step.value;this.casterJob=null;break;}
   }while(performance.now()<deadline);
  }
  return this.casterRegion;
 }
 allocate(){this.image??=canvas(SIZE*PIXELS);if(!this.lightsOnly&&this.shadowActors!==false){this.actorShade??=canvas(SIZE*PIXELS*2,true);this.playerShade??=canvas(PLAYER_SHADE_SIZE*PIXELS*2,true);}}
 projectActors(state,player,point,getPosition,sun,fixtures){
  const image=this.actorShade,ctx=image.getContext('2d'),scale=image.width/SIZE;
  if(!this.figurePath){this.figurePath=new Path2D();path(this.figurePath,figure);}
  const projections=[],daylight=this.outdoors?sunShadowStrength(sun):0;
  if(daylight&&(this.sampledShade!==this.shade||this.sampledGround!==this.receivers||this.sampledSun!==this.sunKey)){
   this.sunSamples??=new Uint8Array((SIZE*PIXELS)**2);
   this.sunSamples.fill(0);this.sampledShade=this.shade;this.sampledGround=this.receivers;this.sampledSun=this.sunKey;
  }
  const projection=(actor,p)=>{
   if(actor.dead||actor.water&&!actor.water.carrierId)return;
   if(!p||(actor.groundSurface?.floor??floorAtHeight(p.z))!==this.floor)return;
   const x=p.x-this.center.x+SIZE/2,y=p.y-this.center.y+SIZE/2;
   if(x<0||x>=SIZE||y<0||y>=SIZE)return;
   let sunlight=daylight;
   if(sunlight){
    // Both canvases retain the paths used to paint the shadow. Sample inside the
    // actor's texel without forcing the renderer to finish and read back the atlas.
    const col=Math.floor(x*PIXELS),row=Math.floor(y*PIXELS),texel=row*SIZE*PIXELS+col;
    let blocked=this.sunSamples[texel]-1;
    if(blocked<0){
     const shade=this.shade.getContext('2d'),ground=this.receivers.getContext('2d');
     blocked=0;
     for(const dx of [.25,.75])for(const dy of [.25,.75]){
      if(shade.isPointInPath(col+dx,row+dy)&&ground.isPointInPath(col+dx,row+dy))blocked++;
     }
     this.sunSamples[texel]=blocked+1;
    }
    sunlight*=1-blocked/4;
   }
   return actorProjection(p,sun,sunlight,fixtures,fixtureIntensity,actor.id===player.id);
  };
  const paint=(context,x,y,dx,dy,opacity)=>{
   const length=Math.hypot(dx,dy),nx=length?dx/length:1,ny=length?dy/length:0;
   context.setTransform(-ny*scale,nx*scale,nx*Math.max(.20*scale,length),ny*Math.max(.20*scale,length),x,y);
   context.globalAlpha=opacity;context.fill(this.figurePath);
  };
  const local=projection(player,point);
  this.playerLit=Boolean(local);
  if(local){
   const {dx,dy,opacity}=local,key=[dx*scale*2,dy*scale*2,opacity*255].map(Math.round).join(',');
   if(key!==this.playerShapeKey){
    const stamp=this.playerShade,brush=stamp.getContext('2d');
    brush.resetTransform();brush.clearRect(0,0,stamp.width,stamp.height);
    paint(brush,stamp.width/2,stamp.height/2,dx*scale,dy*scale,opacity);
    this.playerShapeKey=key;this.playerShapeVersion=(this.playerShapeVersion??0)+1;
   }
  }
  for(const actor of state.crew){
   if(projections.length>=(local?24:25))break;
   if(actor.id===player.id)continue;
   const p=getPosition(actor),shadow=projection(actor,p);if(!shadow)continue;
   projections.push([(p.x-this.center.x+SIZE/2)*scale,(p.y-this.center.y+SIZE/2)*scale,shadow.dx*scale,shadow.dy*scale,shadow.opacity]);
  }
  const key=projections.map(([x,y,dx,dy,alpha])=>[Math.round(x*2),Math.round(y*2),Math.round(dx*2),Math.round(dy*2),Math.round(alpha*255)].join(',')).join('/');
  if(key===this.actorKey)return;
  this.actorKey=key;this.actorVersion=(this.actorVersion??0)+1;
  ctx.resetTransform();ctx.clearRect(0,0,image.width,image.height);
  for(const row of projections)paint(ctx,...row);
  ctx.resetTransform();ctx.globalAlpha=1;
 }
 nearSolids(source,radius){
  const nearby=new Set();
  for(let x=Math.floor((source.x-radius)/8);x<=Math.floor((source.x+radius)/8);x++)for(let y=Math.floor((source.y-radius)/8);y<=Math.floor((source.y+radius)/8);y++){
   for(const r of this.solidCells.get(x*4096+y)??[])if(fits(r,source.x,source.y,radius))nearby.add(r);
  }
  return [...nearby];
 }
 sources(state,player,getPosition,lights,emitters=worldEmitters(state,player,getPosition,lights)){
  const p=this.center,sources=[],moving=[],flashes=new Map();
  for(const source of emitters){
   if(Math.abs(source.x-p.x)>SIZE/2+5||Math.abs(source.y-p.y)>SIZE/2+5)continue;
   const light=lightOnFloor(source,this.floor);if(!light)continue;
   if(light.actor)moving.push(light);
   else if(light.plain){if(flashes.size<8)flashes.set(light.key,light);}
   else sources.push(light);
  }
  const score=s=>distance(s,p)+Math.abs(s.floor-this.floor)*LAND_STOREY_HEIGHT;
  sources.sort((a,b)=>score(a)-score(b));sources.length=Math.min(sources.length,this.slow?16:32);
  const local=moving.find(l=>l.local),ranked=moving.filter(l=>!l.local).sort((a,b)=>score(a)-(this.remote.has(a.key)?.8:0)-score(b)+(this.remote.has(b.key)?.8:0));
  const selected=ranked.slice(0,3),wanted=new Set(selected.map(l=>l.key));
  for(const [key,entry] of this.remote){
   if(wanted.has(key))continue;
   entry.weight-=.4;if(entry.weight<=0||!ranked.some(l=>l.key===key))this.remote.delete(key);
  }
  for(const l of selected){
   const entry=this.remote.get(l.key);if(!entry&&this.remote.size>=3)continue;
   this.remote.set(l.key,{source:l,weight:Math.min(1,(entry?.weight??0)+.4)});
  }
  for(const entry of this.remote.values())sources.push({...entry.source,weight:entry.weight*(entry.source.weight??1),plain:true});
  if(local)sources.push({...local,plain:local.kind==='aura'});
  return sources.concat([...flashes.values()]);
 }
 paintFixed(ctx,now){
  for(const [i,layer] of this.layers.entries()){
   ctx.globalAlpha=.93+.06*Math.sin(now*(i?.011:.008)+i);ctx.drawImage(layer,0,0);
  }
  ctx.globalAlpha=1;
 }
 handoffFloor(floor,last,now,first=floor){
  const incoming=this.lowerFields.get(floor);
  if(this.center&&!this.aboard&&this.floor>=first&&this.floor<=last){
   const lower=new WorldLightField(!this.connectedLayers),region=this.regions.get(this.regionKey);
   // Keep the former storey lit while its moving lights and actor masks update.
   Object.assign(lower,region,{floor:this.floor,base:this.base,center:this.center,regionKey:this.regionKey,
    cache:this.cache,fixed:this.fixed,layers:this.layers,staticKey:this.staticKey});
   lower.regions.set(this.regionKey,region);
   lower.allocate();const ctx=lower.image.getContext('2d');ctx.globalCompositeOperation='lighter';
   this.paintFixed(ctx,now);lower.version++;
   this.lowerFields.set(this.floor,lower);
  }
  this.cache=incoming?.cache??new Map();this.fixed=incoming?.fixed;
  this.layers=incoming?.layers;this.staticKey=incoming?.staticKey;
  this.lowerFields.delete(floor);
 }
 update({state,player,point,getPosition,world,sun,now,getEmitters},sourceFloor,last,first){
  if(!this.enabled||!point)return;this.allocate();
  if(this.cellSource!==world?.geometry){this.cellSource=world?.geometry;this.regionCells.clear();}
  const floor=sourceFloor??player.groundSurface?.floor??floorAtHeight(point.z),cx=Math.round(point.x/8)*8,cy=Math.round(point.y/8)*8;
  const aboard=!this.lightsOnly&&floor===(player.groundSurface?.floor??floorAtHeight(point.z))&&Boolean(player.supportShipId||player.activeShipId&&!player.terrainSupport),base=aboard?point.z:landFloorHeight(floor);
  const key=[cx,cy,floor,aboard,environmentKey(world,state,cx,cy)].join(':');
  if(key!==this.regionKey){
   let region=this.regions.get(key);
   if(!region){
    if(this.jobKey!==key){this.jobKey=key;this.job=prepareRegion(world,cx,cy,floor,base,aboard,this.lightsOnly,this.regionCells,state);}
    const deadline=performance.now()+.65;let result;
    do{result=this.job.next();}while(!result.done&&performance.now()<deadline);
    if(!result.done){
     if(this.center&&floor!==this.floor&&!this.waitingOnFloor&&!this.lightsOnly){
      // Keep the static street in world space without leaving a moving torch or actor shadow behind.
      const ctx=this.image.getContext('2d');
      ctx.clearRect(0,0,this.image.width,this.image.height);this.paintFixed(ctx,now);
      this.actorShade.getContext('2d').clearRect(0,0,this.actorShade.width,this.actorShade.height);
      this.actorKey=null;this.actorVersion=(this.actorVersion??0)+1;this.playerLit=false;
      this.version++;this.waitingOnFloor=true;this.next=0;
     }
     return;
    }
    region=result.value;
   }
   if(!this.lightsOnly&&last!==undefined&&this.floor!==floor)this.handoffFloor(floor,last,now,first);
   this.jobKey=this.job=null;this.regions.delete(key);
   if(this.regions.size>=(this.lightsOnly?2:8))this.regions.delete(this.regions.keys().next().value);
   this.regions.set(key,region);
   if(this.floor!==floor)this.remote.clear();
   Object.assign(this,region);this.regionKey=key;this.center={x:cx,y:cy};this.floor=floor;this.next=0;
  }
  this.waitingOnFloor=false;
  if(this.jobKey&&this.jobKey!==key)this.jobKey=this.job=null;
  if(now<this.next)return;this.next=now+(this.slow?125:PERIOD);this.base=base;
  this.outdoors=!this.lightsOnly&&floor<=7&&sun.sunY>0;
  const sunKey=this.outdoors?[this.regionKey,Math.round(sun.sunX*16),Math.round(sun.sunY*16)].join(':'):this.regionKey+':dark';
  if(!this.lightsOnly&&this.shadowActors!==false&&sunKey!==this.sunKey){
   this.sunKey=sunKey;this.sampledShade=null;const ctx=this.shade.getContext('2d');ctx.resetTransform();ctx.clearRect(0,0,this.shade.width,this.shade.height);
   ctx.setTransform(PIXELS,0,0,PIXELS,(SIZE/2-cx)*PIXELS,(SIZE/2-cy)*PIXELS);ctx.fillStyle='#000';
   if(this.outdoors){ctx.beginPath();for(const r of this.solids){if(!fits(r,cx,cy,SIZE/2+5))continue;sunPath(ctx,r,sun,this.base);}
    for(const r of this.roofs)path(ctx,corners(r));ctx.fill();}
   const region=this.regions.get(key);region.sunKey=sunKey;
   ctx.resetTransform();ctx.globalCompositeOperation='destination-in';ctx.drawImage(this.receivers,0,0);ctx.globalCompositeOperation='source-over';
  }
  this.sunAlpha=this.outdoors?.28*sunShadowStrength(sun):0;
  const ctx=this.image.getContext('2d');ctx.clearRect(0,0,this.image.width,this.image.height);ctx.globalCompositeOperation='lighter';
  const active=new Set(),fixed=[],dynamic=[],fixtures=[];let builds=0;
  for(const s of this.sources(state,player,getPosition,world?.geometry?.placements?.lights,getEmitters?.())){
   const [radius]=styles[s.kind],at=[Math.round(s.x*PIXELS),Math.round(s.y*PIXELS),Math.round(s.base*10),s.z,s.kind,s.receiver].join('/');
   let entry=this.cache.get(s.key),image,near,signature;
   const cross=s.receiver!==undefined;
   if(s.plain&&!cross){image=this.plain.get(s.kind);if(!image){image=stamp(s,[]);this.plain.set(s.kind,image);}}
   else{
    active.add(s.key);
    const revision=entry?.region===key?entry.revision:environmentKey(world,state,s.x,s.y);
    if(entry&&entry.revision===revision)entry.region=key;
    if(cross&&entry&&entry.revision!==revision)entry=undefined;
    if(entry&&entry.region!==key){
     near=this.nearSolids(s,radius);signature=near.map(r=>r.slice(0,6).join(',')).join('|');
     if(entry.signature!==signature)entry=undefined;else{entry.region=key;entry.revision=revision;}
    }
    if((!entry||entry.at!==at)&&(s.local||builds<3)){
     let surfaces;
     if(cross){
      const d=s.reach+.1,data=world?.geometry.query(s.x-d,s.y-d,s.x+d,s.y+d,Math.min(s.z,s.receiver)-.01,Math.max(s.z,s.receiver)+.01);
      near=(data?.solids??[]).filter(r=>castsWorldShadow(r[7])&&world.solid(r,data,{floor:floorAtHeight(r[4]),z:r[4]}));
      surfaces=data?.surfaces;
     }else near??=this.nearSolids(s,radius);
     image=stamp(s,near,s.local&&entry?.image.width===radius*2*PIXELS?entry.image:undefined,surfaces);
     entry={image,at,region:key,revision,signature:cross?null:signature??near.map(r=>r.slice(0,6).join(',')).join('|')};this.cache.set(s.key,entry);builds++;
    }
    image=entry?.image;
   }
   if(!image)continue;
   const row={image,x:(s.x-radius-cx+SIZE/2)*PIXELS,y:(s.y-radius-cy+SIZE/2)*PIXELS,weight:s.weight??1};
   if(s.local||s.plain)dynamic.push(row);else{
    fixed.push(row);if(s.z>this.base)fixtures.push({x:s.x,y:s.y,z:s.z,radius,weight:row.weight,entry});
   }
  }
  const changed=this.staticKey!==key||this.fixed?.length!==fixed.length||fixed.some((s,i)=>s.image!==this.fixed[i].image||s.x!==this.fixed[i].x||s.y!==this.fixed[i].y||s.weight!==this.fixed[i].weight);
  if(changed){
   this.staticKey=key;this.fixed=fixed;this.layers??=[canvas(this.image.width),canvas(this.image.width)];
   const layers=this.layers.map(c=>c.getContext('2d'));for(const c of layers){c.clearRect(0,0,this.image.width,this.image.height);c.globalCompositeOperation='lighter';}
   for(const s of fixed){
    const layer=layers[Math.abs(Math.round(s.x)+Math.round(s.y)*7)%2];
    for(let intensity=s.weight;intensity>0;intensity-=1){layer.globalAlpha=Math.min(1,intensity);layer.drawImage(s.image,s.x,s.y);}
    layer.globalAlpha=1;
   }
  }
  this.paintFixed(ctx,now);
  for(const s of dynamic){ctx.globalAlpha=s.weight;ctx.drawImage(s.image,s.x,s.y);}
  for(const k of this.cache.keys())if(!active.has(k))this.cache.delete(k);
  if(!this.lightsOnly&&this.shadowActors!==false)this.projectActors(state,player,point,getPosition,sun,fixtures);
  ctx.globalAlpha=1;this.version++;
 }
 updateVisible(args,visibility){
  if(!this.enabled||!args.point)return;
  const floor=args.player.groundSurface?.floor??floorAtHeight(args.point.z),last=visibility?.last??floor;
  this.lowerFields??=new Map();
  this.connectedLayers=Boolean(visibility?.localCutaway);
  const first=this.connectedLayers?visibility.first:floor;
  let emitters;
  const getEmitters=()=>emitters??=worldEmitters(args.state,args.player,args.getPosition,args.world?.geometry?.placements?.lights);
  const frame={...args,getEmitters};
  this.update(frame,floor,last,first);
  // Keep the last presented textures and their world coordinates together during a floor change.
  if(!this.center||this.floor!==floor)return;
  const {state,getPosition,now}=args,{x:cx,y:cy}=this.center;
  if(this.lowerScan!==this.version||last!==this.lowerLast||first!==this.lowerFirst){
   this.lowerScan=this.version;this.lowerLast=last;this.lowerFirst=first;
   const shadowFloors=new Set();
   const floors=new Set(),add=(x,y,f)=>{
    if(f!==this.floor&&f>=first&&f<=last&&Math.abs(x-cx)<SIZE/2+5&&Math.abs(y-cy)<SIZE/2+5)floors.add(f);
   };
   if(last>this.floor||first<this.floor){
    for(const source of getEmitters()){
     add(source.x,source.y,source.floor);
     const radius=styles[source.kind][0],high=floorAtHeight(source.z+radius),low=floorAtHeight(source.z-radius)+1;
     for(let f=Math.max(first,high);f<=Math.min(last,low);f++)if(Math.abs(receiverHeight(f)-source.z)<radius)add(source.x,source.y,f);
    }
    if(this.connectedLayers)for(const actor of state.crew)if(!actor.dead){
     const p=getPosition(actor);if(!p)continue;
     const f=actor.groundSurface?.floor??floorAtHeight(p.z);add(p.x,p.y,f);shadowFloors.add(f);
    }
   }
   this.lowerMax=Math.max(this.floor,...floors);
   const atlasFloor=Math.min(this.floor,...[...floors].map(f=>f-1));
   const grid=Math.ceil(Math.sqrt(this.lowerMax-atlasFloor));
   if(this.atlasFloor!==atlasFloor||grid!==this.atlasGrid){
    if(grid!==this.atlasGrid)this.lowerAtlas=grid?canvas(SIZE*PIXELS*grid):null;
    else if(this.lowerAtlas)this.lowerAtlas.getContext('2d').clearRect(0,0,this.lowerAtlas.width,this.lowerAtlas.height);
    this.atlasFloor=atlasFloor;this.atlasGrid=grid;
    if(this.connectedLayers)this.otherShadows=grid?canvas(SIZE*PIXELS*grid):null;
    for(const layer of this.lowerFields.values())layer.presented=undefined;
    this.lowerVersion=(this.lowerVersion??0)+1;
   }
   for(const f of this.lowerFields.keys())if(!floors.has(f)){
    this.lowerFields.delete(f);if(grid&&f>atlasFloor&&f-atlasFloor<=grid*grid)this.writeLowerFloor(f,null);
   }
   for(const f of floors){
    if(!this.lowerFields.has(f))this.lowerFields.set(f,new WorldLightField(!this.connectedLayers));
    this.lowerFields.get(f).shadowActors=shadowFloors.has(f);
   }
  }
  // A streaming street can invalidate every storey at once. Keep their last
  // textures visible and resume with the next storey on the following frame.
  const deadline=performance.now()+2;
  let updated=false;
  for(let remaining=this.lowerFields.size;remaining>0;remaining--){
   if(updated&&performance.now()>=deadline)break;
   const [floor,layer]=this.lowerFields.entries().next().value;
   this.lowerFields.delete(floor);this.lowerFields.set(floor,layer);
   if(layer.presented!==undefined&&layer.atlasX===cx&&layer.atlasY===cy&&layer.center?.x===cx&&layer.center.y===cy&&!layer.job&&now<layer.next)continue;
   layer.slow=this.slow;layer.update(frame,floor);updated=true;
  }
  // Reproject or clear every atlas slot on a move, including deferred layers.
  for(const [floor,layer] of this.lowerFields){
   const version=layer.center?layer.version:0;
   if(layer.presented===version&&layer.atlasX===cx&&layer.atlasY===cy)continue;
   layer.presented=version;layer.atlasX=cx;layer.atlasY=cy;
   this.writeLowerFloor(floor,layer.center?layer.image:null,layer.center,layer.shadowActors?layer.actorShade:null);
  }
 }
 writeLowerFloor(floor,image,center,shadow){
  const size=SIZE*PIXELS,slot=floor-this.atlasFloor-1;
  const ctx=this.lowerAtlas.getContext('2d'),x=(slot%this.atlasGrid)*size,y=Math.floor(slot/this.atlasGrid)*size;
  ctx.clearRect(x,y,size,size);
  const mask=this.otherShadows?.getContext('2d');mask?.clearRect(x,y,size,size);
  if(image){
   const dx=(center.x-this.center.x)*PIXELS,dy=(center.y-this.center.y)*PIXELS;
   const w=size-Math.abs(dx),h=size-Math.abs(dy);
   if(w>0&&h>0){
    const sx=Math.max(0,-dx),sy=Math.max(0,-dy),tx=x+Math.max(0,dx),ty=y+Math.max(0,dy);
    ctx.drawImage(image,sx,sy,w,h,tx,ty,w,h);
    if(mask&&shadow){const scale=shadow.width/size;mask.drawImage(shadow,sx*scale,sy*scale,w*scale,h*scale,tx,ty,w,h);}
   }
  }
  this.lowerVersion=(this.lowerVersion??0)+1;
 }
 presentGround(host,floor,origin,unit,now,visibleCrew){
  if(!this.surface){
   this.surface=canvas(this.p45Image.width);this.surface.setAttribute('aria-hidden','true');
   this.surface.style.cssText='position:absolute;left:0;top:0;width:auto;height:auto;pointer-events:none;transform-origin:0 0;will-change:transform';
  }
  if(host.canvas.nextElementSibling!==this.surface)host.canvas.after(this.surface);
  if(this.surfaceVersion!==this.version){
   const c=this.surface.getContext('2d'),scale=this.surface.width/SIZE/unit;
   c.resetTransform();c.globalCompositeOperation='copy';c.drawImage(this.p45Image,0,0);c.globalCompositeOperation='destination-out';
   c.setTransform(scale,0,0,-scale,-origin.x*scale,origin.y*scale);
   for(const layer of host.nativeFloorItems){
    if(layer.floor<floor||layer.floor===floor&&!layer.nativeOrder?.base)layer.maskLight?.(c);
   }
   c.fillStyle='#000';
   for(const {crew,world:p,floor:actorFloor} of visibleCrew){
    if(crew.dead||actorFloor!==floor)continue;
    const q=host.project(p.x,p.y,p.z);c.fillRect(q.x-.22*unit,q.y-1.15*unit,.44*unit,1.15*unit);
   }
   c.resetTransform();c.globalCompositeOperation='source-over';this.surfaceVersion=this.version;
  }
  this.surfaceAt=now;this.surface.hidden=false;
  const scale=unit*SIZE/this.surface.width;
  this.surface.style.transform='translate3d('+origin.x.toFixed(2)+'px,'+origin.y.toFixed(2)+'px,0) scale('+scale+','+-scale+')';
 }
 drawP45(host,items,sun,player,state,getPosition,now,visibleCrew,point){
  if(!this.enabled)return;
  this.updateVisible({state,player,point,getPosition,world:host.landClient.world,sun,now},host.floorVisibility);
  if(!this.center)return;
  const {x,y}=this.center,floor=this.floor,z=this.base,u=host.unit*host.camera.zoom;
  for(const [f,layer] of this.lowerFields)if(layer.presented){
   if(layer.groundVersion!==layer.version){
    layer.groundImage??=canvas(layer.image.width);const c=layer.groundImage.getContext('2d');
    c.globalCompositeOperation='copy';c.drawImage(layer.image,0,0);c.globalCompositeOperation='destination-in';c.drawImage(layer.receivers,0,0);
    layer.groundVersion=layer.version;
   }
   items.push({floor:f,layer:0,depth:-Infinity,draw:()=>{
    const p=host.project(layer.center.x-SIZE/2,layer.center.y-SIZE/2,layer.base),c=host.ctx;c.save();
    c.translate(p.x,p.y);c.scale(u/PIXELS,-u/PIXELS);c.globalAlpha=.32;c.drawImage(layer.groundImage,0,0);c.restore();
   }});
  }
  if(this.p45Version!==this.version){
   const size=this.actorShade.width;this.p45Image??=canvas(size);const c=this.p45Image.getContext('2d');c.clearRect(0,0,size,size);
   if(this.sunAlpha){c.globalAlpha=this.sunAlpha;c.drawImage(this.shade,0,0,size,size);}
   c.globalAlpha=.32;c.drawImage(this.image,0,0,size,size);c.globalAlpha=1;c.drawImage(this.actorShade,0,0);
   if(!this.aboard){c.globalCompositeOperation='destination-in';c.drawImage(this.receivers,0,0,size,size);c.globalCompositeOperation='source-over';}
   this.p45Version=this.version;
  }
  const native=!this.aboard&&host.nativeFloorItems?.some(e=>e.floor===floor&&e.nativeOrder?.base);
  if(native){
   this.presentGround(host,floor,host.project(x-SIZE/2,y-SIZE/2,z),u,now,visibleCrew);
  }
  const local=this.playerLit&&!player.dead&&(!player.water||player.water.carrierId);
  if(native&&!local)return;
  const ship=this.aboard?state.ships.find(s=>s.id===(player.supportShipId??player.activeShipId)):null;
  items.push({floor,layer:ship?shipEntityLayer(ship,z-(ship.heave??0))-.05:0,depth:-Infinity,draw:()=>{
   const p=host.project(x-SIZE/2,y-SIZE/2,z),ctx=host.ctx;ctx.save();
   if(ship){const origin=host.project(0,0,z);ctx.translate(origin.x,origin.y);ctx.scale(u,-u);deckClip(ctx,ship,z);ctx.scale(1/u,-1/u);ctx.translate(-origin.x,-origin.y);}
   const scale=u*SIZE/this.p45Image.width;ctx.translate(p.x,p.y);ctx.scale(scale,-scale);
   if(!native)ctx.drawImage(this.p45Image,0,0);
   if(local){
    const density=this.p45Image.width/SIZE,left=(point.x-x+SIZE/2-PLAYER_SHADE_SIZE/2)*density,top=(point.y-y+SIZE/2-PLAYER_SHADE_SIZE/2)*density;
    let stamp=this.playerShade;
    if(!ship){
     // Clip just the small moving stamp against the cached walkable floor.
     const size=stamp.width;this.playerGround??=canvas(size);const brush=this.playerGround.getContext('2d');
     brush.globalCompositeOperation='copy';brush.drawImage(stamp,0,0);brush.globalCompositeOperation='destination-in';
     brush.drawImage(this.receivers,-left,-top,this.p45Image.width,this.p45Image.height);
     stamp=this.playerGround;
    }
    const foot=host.project(point.x,point.y,player.terrainSupport||ship?point.z:z);
    ctx.drawImage(stamp,(foot.x-p.x)/scale-stamp.width/2,(p.y-foot.y)/scale-stamp.height/2);
   }
   ctx.restore();
  }});
 }
}
export const LIGHT_FIELD_SIZE=SIZE;
