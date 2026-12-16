import {surfaceHeight,landFloorHeight,floorAtHeight,triangleSurface} from './land-surfaces.mjs';
import {subtractPolygonRect} from './shore-banks.mjs';

/** Subtract one tile opening while retaining the surrounding compiled floor. */
function cutSurface(surface,voids){
 const bounds=surface.r;
 let parts;
 for(const v of voids){
  if(bounds[0]>=v[0]+v[2]||bounds[0]+bounds[2]<=v[0]||bounds[1]>=v[1]+v[3]||bounds[1]+bounds[3]<=v[1])continue;
  const next=[];
  for(const s of parts??[surface]){
   const r=s.r,left=Math.max(r[0],v[0]),bottom=Math.max(r[1],v[1]),right=Math.min(r[0]+r[2],v[0]+v[2]),top=Math.min(r[1]+r[3],v[1]+v[3]);
   if(left>=right||bottom>=top||Math.min(Math.abs(r[4]-v[4]),s.shore?Math.abs(landFloorHeight(r[9])-v[4]):Infinity,s.shore?Math.abs(surfaceHeight(r,v[0]+v[2]/2,v[1]+v[3]/2)-v[4]):Infinity)>=.08){next.push(s);continue;}
   if(r.triangle){for(const polygon of subtractPolygonRect(r.triangle,v))for(let i=1;i<polygon.length-1;i++)next.push({...s,...triangleSurface([polygon[0],polygon[i],polygon[i+1]],r[9],s.id,s.itemId)});continue;}
   for(const [x,y,w,h]of [[r[0],r[1],left-r[0],r[3]],[right,r[1],r[0]+r[2]-right,r[3]],[left,r[1],right-left,bottom-r[1]],[left,top,right-left,r[1]+r[3]-top]]){
    if(w<=0||h<=0)continue;
    next.push({...s,r:[x,y,w,h,r[4],surfaceHeight(r,x,y)-r[4],surfaceHeight(r,x+w,y)-r[4],surfaceHeight(r,x+w,y+h)-r[4],surfaceHeight(r,x,y+h)-r[4],r[9]]});
   }
  }
  parts=next;
 }
 return parts??surface;
}

/** Dynamic surfaces are per world; immutable native chunks remain shared. */
export function mechanismGeometry(base,state){const geometry=Object.create(base);let revision=-1,index,portals,passages,holes,sectorCuts;
 const node=(p,floor)=>base.nodeAt?.(p,floor)??Math.floor(p.x/32)+':'+Math.floor(p.y/32)+'/'+floor;
 // These operations change residency or placement revisions on the shared chunk cache.
 for(const name of ['get','warmChunk','doorsNear','setPlacements','currentPlacements','placementState']){
  if(base[name])geometry[name]=base[name].bind(base);
 }
 const refresh=()=>{const current=state();if(revision===current?.revision)return;revision=current?.revision;geometry.reversePortals=null;index={...base.index,passages:[...(base.index.passages??[]),...(current?.passages??[])]};holes=new Set(base.holes??[]);sectorCuts=new Map();
  const extra=[];
  for(const v of current?.voids??[]){
   const floor=floorAtHeight(v[4]);
   for(let x=Math.ceil(v[0]);x+1<=v[0]+v[2];x++)for(let y=Math.ceil(v[1]);y+1<=v[1]+v[3];y++){
    const tile=[x,y,floor],id=tile.join(':');if(!holes.has(id)){holes.add(id);extra.push(tile);}
   }
   for(let x=Math.floor(v[0]/32);x<=Math.floor((v[0]+v[2]-1e-7)/32);x++)for(let y=Math.floor(v[1]/32);y<=Math.floor((v[1]+v[3]-1e-7)/32);y++){
    const key=x+':'+y;if(!sectorCuts.has(key))sectorCuts.set(key,[]);sectorCuts.get(key).push(v);
   }
  }
  if(extra.length)index.holes=[...(base.index.holes??[]),...extra];
  portals=new Map([...(base.portals??[])].map(([key,edges])=>[key,[...edges]]));passages=new Map([...(base.passages??[])].map(([key,values])=>[key,[...values]]));
  const add=(a,b,from,to,passage)=>{if(a===b)return;if(!portals.has(a))portals.set(a,[]);portals.get(a).push({node:b,from,to,...(passage?{passage}:{})});};
  for(const p of current?.passages??[]){const key=Math.floor(p[1]/32)+':'+Math.floor(p[2]/32);if(!passages.has(key))passages.set(key,[]);passages.get(key).push(p);add(node({x:p[1],y:p[2]},p[4]),node({x:p[5],y:p[6]},p[8]),p.slice(1,4),p.slice(5,8),p[0]);}
  const surfaces=current?.surfaces??[];if(surfaces.length){const floor=surfaces[0].r[9],z=surfaces[0].r[4],x1=Math.min(...surfaces.map(s=>s.r[0])),x2=Math.max(...surfaces.map(s=>s.r[0]+s.r[2])),y1=Math.min(...surfaces.map(s=>s.r[1])),y2=Math.max(...surfaces.map(s=>s.r[1]+s.r[3])),points=[[x1-.5,(y1+y2)/2],[x2+.5,(y1+y2)/2],[(x1+x2)/2,y1-.5],[(x1+x2)/2,y2+.5]].map(([x,y])=>({x,y,z}));for(const a of points)for(const b of points)if(a!==b)add(node(a,floor),node(b,floor),[a.x,a.y,z],[b.x,b.y,z]);}
 };
 Object.defineProperties(geometry,{holes:{get(){refresh();return holes;}},index:{get(){refresh();return index;}},portals:{get(){refresh();return portals;}},passages:{get(){refresh();return passages;}}});
 geometry.query=(left,bottom,right,top,minZ=-Infinity,maxZ=Infinity,viewFloor,bankFootprint)=>{refresh();const data=base.query(left,bottom,right,top,minZ,maxZ,viewFloor,bankFootprint),current=state();const sx=Math.floor(left/32),sy=Math.floor(bottom/32),cuts=sx===Math.floor(right/32)&&sy===Math.floor(top/32)?sectorCuts.get(sx+':'+sy):current?.voids;if(cuts?.length)data.surfaces=data.surfaces.flatMap(surface=>cutSurface(surface,cuts));for(const surface of current?.surfaces??[]){const r=surface.r;if(r[0]<=right&&r[0]+r[2]>=left&&r[1]<=top&&r[1]+r[3]>=bottom&&r[4]>=minZ&&r[4]<=maxZ)data.surfaces.push(surface);}return data;};return geometry;}
export function validMechanisms(state){return state&&Number.isSafeInteger(state.revision)&&state.revision>=0&&(!state.voids||Array.isArray(state.voids)&&state.voids.length<=512&&state.voids.every(v=>Array.isArray(v)&&v.length===5&&v.every(Number.isFinite)&&v[0]>=0&&v[1]>=0&&v[0]<2048&&v[1]<2048&&v[2]>0&&v[2]<=4&&v[3]>0&&v[3]<=4&&v[4]>-40&&v[4]<30))&&(!state.passages||Array.isArray(state.passages)&&state.passages.length<=512&&state.passages.every(p=>Array.isArray(p)&&p.length===11&&/^passage:\d+:\d+:(?:[0-9]|1[0-5])$/.test(p[0])&&p.slice(1,9).every(Number.isFinite)&&[p[4],p[8]].every(f=>Number.isInteger(f)&&f>=0&&f<=15)&&p[8]===p[4]+1&&p[9]==='descend'&&p[10]===0))&&Array.isArray(state.surfaces)&&state.surfaces.length<=128&&state.surfaces.every(s=>/^mechanism:[a-z-]+\/\d+$/.test(s.id)&&Array.isArray(s.r)&&s.r.length===10&&s.r.every(Number.isFinite)&&s.r[0]>=0&&s.r[1]>=0&&s.r[0]<2048&&s.r[1]<2048&&s.r[2]>0&&s.r[2]<=4&&s.r[3]>0&&s.r[3]<=4&&s.r[4]>-40&&s.r[4]<30&&Number.isInteger(s.r[9])&&s.r[9]>=0&&s.r[9]<=15);}
