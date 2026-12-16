import {hullGeometry} from './ship-collision.mjs';
import {terrainIndex} from './terrain-index.mjs';
const courses=new WeakMap(),cell=8;
const grids=new WeakMap();
const wrap=n=>Math.atan2(Math.sin(n),Math.cos(n));
function clear(a,b,terrain,padding){
  const dx=b.x-a.x,dy=b.y-a.y,length=dx*dx+dy*dy;
  return !terrain.some(o=>{
    const t=length?Math.max(0,Math.min(1,((o.x-a.x)*dx+(o.y-a.y)*dy)/length)):0;
    // A ship already touching a guard circle must be able to steer out of it.
    if(t===0&&Math.hypot(o.x-a.x,o.y-a.y)<o.radius+padding)return false;
    return Math.hypot(o.x-a.x-dx*t,o.y-a.y-dy*t)<o.radius+padding;
  });
}
function obstacleGrid(index,map,padding){
  const cols=Math.floor((map.width-24)/cell)+1,rows=Math.floor((map.height-24)/cell)+1,count=cols*rows;
  let retained=grids.get(index);if(!retained){retained=new Map();grids.set(index,retained);}
  const key=[cols,rows,padding].join(':');let base=retained.get(key);
  function add(terrain,blocked,nearby,copy=false){for(const o of terrain){
    const r=o.radius+padding,reach=r+cell*Math.SQRT2;
    for(let y=Math.max(0,Math.ceil((o.y-reach-12)/cell));y<=Math.min(rows-1,Math.floor((o.y+reach-12)/cell));y++)
      for(let x=Math.max(0,Math.ceil((o.x-reach-12)/cell));x<=Math.min(cols-1,Math.floor((o.x+reach-12)/cell));x++){
        const distance=Math.hypot(12+x*cell-o.x,12+y*cell-o.y),i=y*cols+x;
        if(distance<reach){if(copy&&nearby[i]===base.nearby[i])nearby[i]=nearby[i].slice();nearby[i].push(o);}if(distance<r)blocked[i]=1;
      }
  }}
  if(!base){base={blocked:new Uint8Array(count),nearby:Array.from({length:count},()=>[])};add(index.fixed,base.blocked,base.nearby);index.stats.gridBuilds++;if(retained.size>=8)retained.delete(retained.keys().next().value);retained.set(key,base);}
  const blocked=base.blocked.slice(),nearby=base.nearby.slice();add(index.moving,blocked,nearby,true);
  return {cols,rows,count,blocked,nearby};
}
function route(start,target,terrain,map,padding){
  const {cols,rows,count,blocked,nearby}=obstacleGrid(terrain,map,padding);
  const point=i=>({x:12+(i%cols)*cell,y:12+Math.floor(i/cols)*cell});
  const index=p=>Math.max(0,Math.min(rows-1,Math.round((p.y-12)/cell)))*cols+Math.max(0,Math.min(cols-1,Math.round((p.x-12)/cell)));
  const from=new Int32Array(count).fill(-1),cost=new Float64Array(count).fill(Infinity),done=new Uint8Array(count);
  const first=index(start),last=index(target),open=[first];cost[first]=0;blocked[first]=0;
  while(open.length){
    let best=0,score=Infinity;
    for(let j=0;j<open.length;j++){const i=open[j],p=point(i),s=cost[i]+Math.hypot(p.x-target.x,p.y-target.y);if(s<score){best=j;score=s;}}
    const current=open.splice(best,1)[0];if(done[current])continue;done[current]=1;
    if(current===last){const path=[target];for(let i=current;i!==first;i=from[i])path.unshift(point(i));return path;}
    const p=point(current),cx=current%cols,cy=Math.floor(current/cols);
    for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
      const x=cx+dx,y=cy+dy;if((!dx&&!dy)||x<0||x>=cols||y<0||y>=rows)continue;
      const next=y*cols+x;if(blocked[next]||done[next])continue;
      const q=point(next);if(!clear(p,q,nearby[current],padding))continue;
      const candidate=cost[current]+Math.hypot(dx,dy)*cell;
      if(candidate<cost[next]){cost[next]=candidate;from[next]=current;open.push(next);}
    }
  }
  return [];
}
/** Cached water-plane routing for the supporting helmsman; manual helm input is unchanged. */
export function seaCourse(ship,target,terrain,map){
  const padding=hullGeometry(ship).radius+2,index=terrainIndex(terrain);
  const unobstructed=(a,b)=>clear(a,b,index.segment(a,b,padding),padding);
  let saved=courses.get(ship);
  if(!saved||saved.target!==target){saved={target,path:[],age:90};courses.set(ship,saved);}
  saved.age++;
  let aim=target;
  if(!unobstructed(ship,target)){
    while(saved.path.length&&Math.hypot(saved.path[0].x-ship.x,saved.path[0].y-ship.y)<8)saved.path.shift();
    if(saved.age>=90&&(!saved.path.length||!unobstructed(ship,saved.path[0]))){
      saved.path=route(ship,target,index,map,padding);saved.age=0;
    }
    if(!saved.path.length)return {turn:1,brake:true};
    aim=saved.path[0];
    for(let i=1;i<saved.path.length;i++)if(unobstructed(ship,saved.path[i]))aim=saved.path[i];else break;
  }
  return {turn:Math.max(-1,Math.min(1,wrap(Math.atan2(aim.y-ship.y,aim.x-ship.x)-ship.heading)*1.5)),brake:false};
}
