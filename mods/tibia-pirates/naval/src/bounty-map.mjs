import {shoalModels} from './shoal-models.mjs';
import {floatingIceModels,iceProfiles,icePlacement,ICE_BUOYANCY} from './iceberg-models.mjs';
import {BOUNTY_ACTS,DIFFICULTIES} from './bounty-rules.mjs';
import {convexHull,transformPolygon} from './convex-geometry.mjs';
import {voyageRoute,BOSS_SPAWN_X} from './arcade-rules.mjs';
import {seaProfile} from './arcade-seas.mjs';
import {growCluster,seededTerrainRandom,radialReach} from './terrain-clusters.mjs';

const geometry=new Map();
function modelGeometry(id){
  if(geometry.has(id))return geometry.get(id);
  const model=shoalModels[id]??floatingIceModels[id];if(!model)throw new RangeError('Unknown shoal model.');
  const points=[],r=Math.PI/180;
  for(const p of model.scene.parts){
    const cx=Math.cos(p.rx*r),sx=Math.sin(p.rx*r),cy=Math.cos(p.ry*r),sy=Math.sin(p.ry*r),cz=Math.cos(p.rz*r),sz=Math.sin(p.rz*r);
    const rotate=(x,y,z)=>{const yy=y*cx-z*sx,zz=y*sx+z*cx,xx=x*cy+zz*sy;return {x:(p.x+xx*cz-yy*sz)/32,y:(p.y+xx*sz+yy*cz)/32};};
    // Project the same authored solids into the water plane. Convex islands use
    // the same outer-envelope convention as ordinary ship collision profiles.
    if(p.kind==='Cube'){
      for(const x of [-.5,.5])for(const y of [-.5,.5])for(const z of [-.5,.5])points.push(rotate(x*p.sx,y*p.sy,z*p.sz));
    }else{
      const origin=rotate(0,0,0),axes=[rotate(1,0,0),rotate(0,1,0),rotate(0,0,1)].map(q=>({x:(q.x-origin.x)*32,y:(q.y-origin.y)*32}));
      for(let i=0;i<32;i++){
        const angle=i*Math.PI/16,nx=Math.cos(angle),ny=Math.sin(angle),d=axes.map(a=>nx*a.x+ny*a.y),half=[p.sx/2,p.sy/2,p.sz/2];
        const denominator=Math.hypot(...d.map((v,j)=>p.kind==='Cylinder'&&j===2?0:v*half[j]));
        const support=d.map((v,j)=>p.kind==='Cylinder'&&j===2?Math.sign(v)*half[j]:denominator>1e-12?v*half[j]**2/denominator:0);
        points.push(rotate(...support));
      }
    }
  }
  const polygon=convexHull(points),value={polygons:[polygon],bowTips:[],radius:Math.max(...polygon.map(p=>Math.hypot(p.x,p.y)))};
  geometry.set(id,value);return value;
}
export function terrainBody(island){
  const source=modelGeometry(island.model);
  const floating=island.kind==='iceberg',profile=iceProfiles[island.model],mass=floating?ICE_BUOYANCY.iceDensity*profile.volumeM3*island.scale**3:undefined;
  const polygons=source.polygons.map(poly=>poly.map(p=>({x:p.x*island.scale,y:p.y*island.scale})));
  const points=polygons.flat(),width=Math.max(...points.map(p=>p.x))-Math.min(...points.map(p=>p.x)),height=Math.max(...points.map(p=>p.y))-Math.min(...points.map(p=>p.y));
  return {...island,radius:source.radius*island.scale,fixed:!floating,vx:0,vy:0,turnRate:0,...(floating?{sizeM:profile.horizontalSizeM*island.scale,exposedFraction:ICE_BUOYANCY.exposedFraction,mass,inertia:mass*(width**2+height**2)/12,centerOfMass:{x:0,y:0},phase:'sailing'}:{}),geometry:{polygons,bowTips:[],radius:source.radius*island.scale}};
}
export function distanceToSegment(p,a,b){const dx=b.x-a.x,dy=b.y-a.y,length=dx*dx+dy*dy,t=length?Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/length)):0;return Math.hypot(p.x-a.x-t*dx,p.y-a.y-t*dy);}

/** Generate bounded formations once. Moving ice has its own small, independent budget. */
export function generateBountyMap({index=0,difficulty='standard',seed=860}={}){
  if(!Number.isInteger(index)||!BOUNTY_ACTS[index]||!Object.hasOwn(DIFFICULTIES,difficulty)||!Number.isSafeInteger(seed))throw new RangeError('Unknown act, difficulty or map seed.');
  const width=768,height=192,profile=seaProfile(index),factor={story:.75,standard:1,nightmare:1.15}[difficulty];
  const rng=seededTerrainRandom(seed+index*104729),islands=[],clusters=[],iceFields=[],landmarks=[];
  const counts=profile.counts.map(n=>Math.ceil(n*factor));counts[3]=Math.min(8,counts[3]);
  while(counts.reduce((a,b)=>a+b,0)>50)counts[counts.indexOf(Math.max(...counts.slice(0,3)))]--;
  const sailingRoute=[...voyageRoute(index).map(({x,y})=>({x,y})),{x:BOSS_SPAWN_X,y:108}],routeHalfWidth=profile.routeHalfWidth;
  const requests=[];
  for(const [type,kind]of ['rock','coral','icebank','iceberg'].entries()){
    let remaining=counts[type],group=0;
    while(remaining){
      const count=Math.min(remaining,index===0||kind==='iceberg'?1:3+Math.floor(rng()*5)),shape=profile.shapes[group%profile.shapes.length];
      const clusterId=`${kind}-cluster-${group++}`,base=kind.startsWith('ice')?9+rng()*4:2.7+rng()*.7,pieces=[];
      for(let i=0;i<count;i++){
        const id=`${clusterId}-${i}`,size=base*(.85+rng()*.3),heading=rng()*Math.PI*2;
        let piece;
        if(kind.startsWith('ice')){
          const model=kind==='icebank'?(i%2===0?'ice-path-1':`ice-plate-${1+Math.floor(rng()*2)}`):`iceberg-${1+Math.floor(rng()*5)}`;
          piece={...icePlacement({id,model,sizeM:size,heading}),kind};
        }else piece={id,kind,model:`${kind}-${1+Math.floor(rng()*5)}`,scale:size,z:i===0?.25:(rng()-.5)*.3,heading};
        pieces.push({...piece,clusterId,radius:piece.scale*modelGeometry(piece.model).radius});
      }
      const footprints=new Map(pieces.map(p=>[p.id,transformPolygon(modelGeometry(p.model).polygons[0],{x:0,y:0,heading:p.heading},p.scale)]));
      requests.push({id:clusterId,kind,shape,pieces:growCluster({pieces,shape,seed:Math.floor(rng()*4294967296),reach:(p,angle)=>radialReach(footprints.get(p.id),angle)})});remaining-=count;
    }
  }
  // Large formations claim space first; seed-selected rigid rotations keep failed attempts bounded.
  requests.sort((a,b)=>b.pieces.length-a.pieces.length);
  for(const [formationIndex,request]of requests.entries()){
    let placed;
    for(let attempt=0;attempt<96&&!placed;attempt++){
      const rotation=rng()*Math.PI*2,co=Math.cos(rotation),si=Math.sin(rotation);
      let x,y;
      if(attempt<72){
        const segment=formationIndex%(sailingRoute.length-2),a=sailingRoute[segment],b=sailingRoute[segment+1],length=Math.hypot(b.x-a.x,b.y-a.y),nx=-(b.y-a.y)/length,ny=(b.x-a.x)/length;
        const side=rng()<.5?-1:1,t=.2+rng()*.6;
        const reach=Math.max(...request.pieces.map(p=>p.radius-side*((p.x*co-p.y*si)*nx+(p.x*si+p.y*co)*ny)));
        const offset=side*(routeHalfWidth+reach+2+rng()*6);x=a.x+(b.x-a.x)*t+nx*offset;y=a.y+(b.y-a.y)*t+ny*offset;
      }else{x=20+rng()*(width-40);y=12+rng()*(height-24);}
      const candidates=request.pieces.map(p=>({...p,x:x+p.x*co-p.y*si,y:y+p.x*si+p.y*co,heading:p.heading+rotation}));
      const blocked=candidates.some(p=>p.x-p.radius<0||p.x+p.radius>width||p.y-p.radius<0||p.y+p.radius>height
        ||Math.hypot(p.x-56,p.y-96)<p.radius+32||Math.hypot(p.x-BOSS_SPAWN_X,p.y-108)<p.radius+48
        ||sailingRoute.slice(1).some((b,i)=>distanceToSegment(p,sailingRoute[i],b)<p.radius+routeHalfWidth)
        ||islands.some(o=>Math.hypot(p.x-o.x,p.y-o.y)<=p.radius+o.radius+2));
      if(!blocked)placed=candidates;
    }
    if(!placed)throw Error(`Unable to place Arcade formation ${request.id}.`);
    islands.push(...placed);const x=placed.reduce((n,p)=>n+p.x,0)/placed.length,y=placed.reduce((n,p)=>n+p.y,0)/placed.length;
    clusters.push({id:request.id,kind:request.kind,shape:request.shape,x,y,pieces:placed.length});
    if(!landmarks.length||landmarks.length<3&&request.kind!==clusters[0].kind)landmarks.push({id:request.id,x,y,label:placed.length===1?'Lonely spire':request.shape==='crescent'?'Sheltered crescent':request.shape==='ridge'?'Broken ridge':request.kind.startsWith('ice')?'Frozen bank':'Twin reefs'});
    if(request.kind.startsWith('ice')){
      const field={id:`field-${request.id}`,x,y,radiusX:Math.max(...placed.map(p=>Math.abs(p.x-x)+p.radius))*Math.SQRT2,radiusY:Math.max(...placed.map(p=>Math.abs(p.y-y)+p.radius))*Math.SQRT2};
      iceFields.push(field);for(const p of placed)p.fieldId=field.id;
    }
  }
  const shortcuts=[];
  for(let i=0;i+2<sailingRoute.length;i++){
    const from=sailingRoute[i],via=sailingRoute[i+1],to=sailingRoute[i+2];
    const saved=Math.hypot(via.x-from.x,via.y-from.y)+Math.hypot(to.x-via.x,to.y-via.y)-Math.hypot(to.x-from.x,to.y-from.y);
    if(saved>2&&islands.every(o=>distanceToSegment(o,from,to)>=o.radius+8))shortcuts.push({from,to,clearance:8,label:'Small-ship shortcut'});
  }
  return {id:`bounty-${BOUNTY_ACTS[index].id}`,generationVersion:4,name:BOUNTY_ACTS[index].title,width,height,waterOnly:false,seed,index,difficulty,sea:profile,islands,clusters,landmarks,iceFields,sailingRoute,routeHalfWidth,shortcuts};
}
