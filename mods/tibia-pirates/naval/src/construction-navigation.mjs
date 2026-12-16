import {finishPlanning} from './planning-work.mjs';
import {planningMetrics,routeKey,rememberFailure} from './planning-metrics.mjs';
import {navigationRevision} from './navigation-revision.mjs';
import {shipBarriers,clearOfShipBarriers,sweepShipBarriers} from './ship-barriers.mjs';
import {deckContains} from './deck-geometry.mjs';
import {clearance,sweepObject} from './deck-collision.mjs';
import {DECK_LEVELS,stairContains,stairHeight} from './ship-construction.mjs';

const cache=new WeakMap(),building=new WeakMap(),floorCache=new Map(),distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,(a.z??0)-(b.z??0));
export function constructionWalkable(p,objects,ship,barriers=true){
 if(![[-.2,-.2],[.2,-.2],[.2,.2],[-.2,.2]].every(([x,y])=>deckContains({...p,x:p.x+x,y:p.y+y},ship)))return false;
 if(!p.rampId&&(p.z??DECK_LEVELS[0])<DECK_LEVELS[1]-.3&&ship.layout.construction.stairs.some(s=>stairContains(p,s,.15)&&stairHeight(p,s)-(p.z??DECK_LEVELS[0])<2.4))return false;
 return (!barriers||clearOfShipBarriers(p,ship))&&objects.every(o=>clearance(p,o)>=-1e-7);
}
function clear(a,b,objects,ship){
 if(Math.abs(a.z-b.z)>.05)return false;
 const steps=Math.ceil(Math.hypot(b.x-a.x,b.y-a.y)/.2);
 for(let i=0;i<=steps;i++){const t=i/Math.max(1,steps),p={...a,x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t};if(!constructionWalkable(p,objects,ship))return false;}
 return objects.every(o=>!sweepObject(a,{x:b.x-a.x,y:b.y-a.y},o,.215));
}
function* buildGraph(objects,ship){
 const revision=navigationRevision(ship,objects),barriers=shipBarriers(ship),prior=cache.get(objects);if(prior?.structures===ship.layout.structures&&prior.revision===revision&&prior.barriers===barriers)return prior;
 const nodes=new Map(),deck=ship.layout.construction,key=`${deck.length}:${deck.width}:${deck.mode}:${JSON.stringify(deck.stairs)}:${JSON.stringify((ship.deckHoles??[]).map(h=>[h.x,h.y,h.z]))}`;
 let floor=floorCache.get(key);
 if(!floor){floor=[];for(let level=0;level<=1;level++)for(let x=Math.ceil(-deck.length*2);x<=deck.length*2;x++)for(let y=Math.ceil(-deck.width*2);y<=deck.width*2;y++){
  const p={x:x/4,y:y/4,z:DECK_LEVELS[level]};if(constructionWalkable(p,[],ship,false))floor.push({...p,key:`${level}:${x}:${y}`,level});yield;
 }if(floorCache.size>=16)floorCache.delete(floorCache.keys().next().value);floorCache.set(key,floor);}
 for(const p of floor){if(clearOfShipBarriers(p,ship)&&objects.every(o=>clearance(p,o)>=-1e-7))nodes.set(p.key,{...p,edges:null});yield;}
 const ramps=[];
 for(const stair of deck.stairs){
  const a=stair.rotation*Math.PI/180,c=Math.cos(a),s=Math.sin(a),flight=[];
  for(let i=0;i<=10;i++){
   const u=-stair.run/2+stair.run*i/10,p={x:stair.x+u*c,y:stair.y+u*s,rampId:stair.id};p.z=stairHeight(p,stair);
   const node={...p,key:`${stair.id}:${i}`,edges:[]};nodes.set(node.key,node);flight.push(node);ramps.push(node);
   if(i){node.edges.push(flight[i-1].key);flight[i-1].edges.push(node.key);}yield;
  }
  for(const [node,level,sign]of [[flight[0],0,-1],[flight[10],1,1]]){
   const x=Math.round((node.x+sign*c*.25)*4),y=Math.round((node.y+sign*s*.25)*4),neighbor=nodes.get(`${level}:${x}:${y}`);
   if(neighbor){node.edges.push(neighbor.key);neighbor.portals??=[];neighbor.portals.push(node.key);}
  }
 }
 const result={nodes,ramps,barriers,structures:ship.layout.structures,revision,unreachable:new Set()};cache.set(objects,result);const metrics=planningMetrics(objects);metrics.graphBuilds++;metrics.graphNodes+=nodes.size;return result;
}
function* graphWork(objects,ship){
 const revision=navigationRevision(ship,objects),ready=cache.get(objects);
 if(ready?.revision===revision)return ready;
 let pending=building.get(objects);
 if(!pending||pending.revision!==revision){pending={revision,work:buildGraph(objects,ship)};building.set(objects,pending);}
 while(!pending.done){const step=pending.work.next();if(step.done){pending.done=true;pending.value=step.value;building.delete(objects);}else yield;}
 return pending.value;
}
function nearest(point,g,objects,ship){
 const level=Math.abs((point.z??DECK_LEVELS[0])-DECK_LEVELS[1])<.3?1:0,candidates=[];
 if(point.rampId){for(const node of g.ramps)if(node.rampId===point.rampId&&distance(node,point)<.6)candidates.push(node);}
 else for(let x=Math.floor(point.x*4)-1;x<=Math.ceil(point.x*4)+1;x++)for(let y=Math.floor(point.y*4)-1;y<=Math.ceil(point.y*4)+1;y++){
  const node=g.nodes.get(`${level}:${x}:${y}`);if(node&&clear({...point,z:DECK_LEVELS[level]},node,objects,ship))candidates.push(node);
 }
 return candidates;
}
class Heap{
 data=[];
 push(value){const a=this.data;a.push(value);let i=a.length-1;while(i){const p=(i-1)>>1;if(a[p].score<=value.score)break;a[i]=a[p];i=p;}a[i]=value;}
 pop(){const a=this.data,first=a[0],last=a.pop();if(a.length){let i=0;while(i*2+1<a.length){let c=i*2+1;if(c+1<a.length&&a[c+1].score<a[c].score)c++;if(a[c].score>=last.score)break;a[i]=a[c];i=c;}a[i]=last;}return first;}
}
export function planConstructionPath(start,goal,objects,ship){return finishPlanning(planConstructionWork(start,goal,objects,ship));}
export function* planConstructionWork(start,goal,objects,ship){
 start={...start,z:start.z??DECK_LEVELS[0]};goal={...goal,z:goal.z??start.z};
 if(clear(start,goal,objects,ship))return [goal];
 const g=yield* graphWork(objects,ship);
 const query=routeKey(start,goal),metrics=planningMetrics(objects);
 if(g.unreachable.has(query)){metrics.failureHits++;return [];}
 metrics.searches++;
 const heuristic=p=>{
  if(p.rampId||Math.abs(p.z-goal.z)<.3)return distance(p,goal);
  return Math.min(...ship.layout.construction.stairs.map(stair=>{
   const a=stair.rotation*Math.PI/180,c=Math.cos(a)*stair.run/2,s=Math.sin(a)*stair.run/2;
   const low={x:stair.x-c,y:stair.y-s,z:stair.lower},high={x:stair.x+c,y:stair.y+s,z:stair.upper};
   return p.z<goal.z?distance(p,low)+distance(low,high)+distance(high,goal):distance(p,high)+distance(high,low)+distance(low,goal);
  }));
 },targets=new Set(nearest(goal,g,objects,ship).map(p=>p.key)),costs=new Map(),previous=new Map(),closed=new Set(),open=new Heap();
 for(const node of nearest(start,g,objects,ship)){const cost=distance(start,node);costs.set(node.key,cost);open.push({key:node.key,score:cost+heuristic(node)});}
 if(!targets.size||!open.data.length)return rememberFailure(g.unreachable,query);
 let end;
 while(open.data.length){
  const {key}=open.pop();if(closed.has(key))continue;if(targets.has(key)){end=key;break;}closed.add(key);metrics.expansions++;
  const p=g.nodes.get(key);
  if(!p.edges){p.edges=[];for(const [dx,dy]of [[1,0],[-1,0],[0,1],[0,-1],[1,1],[-1,1],[1,-1],[-1,-1]]){
   const neighbor=g.nodes.get(`${p.level}:${Math.round(p.x*4)+dx}:${Math.round(p.y*4)+dy}`);if(neighbor&&(!dx||!dy||g.nodes.has(`${p.level}:${Math.round(p.x*4)+dx}:${Math.round(p.y*4)}`)&&g.nodes.has(`${p.level}:${Math.round(p.x*4)}:${Math.round(p.y*4)+dy}`))&&!sweepShipBarriers(p,{x:dx/4,y:dy/4},ship,.215)&&objects.every(o=>!sweepObject(p,{x:dx/4,y:dy/4},o,.215)))p.edges.push(neighbor.key);
  }p.edges.push(...(p.portals??[]));}
  for(const next of p.edges){if(closed.has(next))continue;const n=g.nodes.get(next),cost=costs.get(key)+distance(p,n);if(cost<(costs.get(next)??Infinity)){costs.set(next,cost);previous.set(next,key);open.push({key:next,score:cost+heuristic(n)});}}yield;
 }
 if(!end)return rememberFailure(g.unreachable,query);
 const path=[goal];for(let key=end;key;key=previous.get(key)){const p=g.nodes.get(key);path.unshift({x:p.x,y:p.y,z:p.z,...(p.rampId?{rampId:p.rampId}:{})});}return path;
}
