import {finishPlanning} from './planning-work.mjs';
import {StableFrontier} from './stable-frontier.mjs';
import {planningMetrics,routeKey,rememberFailure} from './planning-metrics.mjs';
import {navigationRevision} from './navigation-revision.mjs';
import {deckCells} from './deck-index.mjs';
import { deckContains } from './deck-geometry.mjs';
import {constructionDeck,DECK_LEVELS} from './ship-construction.mjs';
import {constructionWalkable,planConstructionWork} from './construction-navigation.mjs';
// Visibility-graph waypoints around physical fittings. Character positions never snap to a grid.
const cache = new WeakMap(),visibilityBuilding=new WeakMap();
import { classScale } from './ship-classes.mjs';
import { clearance, navigationNodes, sweepObject, PLAYER_RADIUS } from './deck-collision.mjs';
export const onDeck = (value, ship) => { if (ship?.classId || ship?.deckHoles?.length) return [[-.2,-.2],[.2,-.2],[.2,.2],[-.2,.2]].every(([dx,dy]) => deckContains({...value,x:value.x+dx,y:value.y+dy},ship)); const scale = classScale(ship), point = { x: value.x / scale.x, y: value.y / scale.y }; return point.x >= -5.25 && point.x <= 5.25 && Math.abs(point.y) <= Math.max(.55, 2.28 - Math.max(0, point.x - 3.1) * .8); };
export const walkable = (point, objects, ship) => constructionDeck(ship)?constructionWalkable(point,objects,ship):onDeck(point, ship) && objects.every(o => clearance(point, o) >= -1e-7);
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const gridCache=new WeakMap(),gridBuilding=new WeakMap();
function* gridWork(objects,ship){
  const revision=navigationRevision(ship,objects),metrics=planningMetrics(objects);
  let entry=gridCache.get(objects),grid=entry?.revision===revision?entry.grid:null;
  if(!grid){
    grid=new Map();
    const deck=deckCells(ship),minX=Math.floor((Math.min(...deck.map(p=>p.x))-.5)*4),maxX=Math.ceil((Math.max(...deck.map(p=>p.x))+.5)*4),minY=Math.floor((Math.min(...deck.map(p=>p.y))-.5)*4),maxY=Math.ceil((Math.max(...deck.map(p=>p.y))+.5)*4);
    for(let x=minX;x<=maxX;x++)for(let y=minY;y<=maxY;y++){const p={x:x/4,y:y/4};if(walkable(p,objects,ship))grid.set(`${x},${y}`,{...p,ix:x,iy:y});yield;}
    entry={grid,revision,unreachable:new Set()};gridCache.set(objects,entry);metrics.graphBuilds++;metrics.graphNodes+=grid.size;
  }
  return entry;
}
function* sharedGrid(objects,ship){
 const revision=navigationRevision(ship,objects),ready=gridCache.get(objects);
 if(ready?.revision===revision)return ready;
 let pending=gridBuilding.get(objects);
 if(!pending||pending.revision!==revision){pending={revision,work:gridWork(objects,ship)};gridBuilding.set(objects,pending);}
 while(!pending.done){const step=pending.work.next();if(step.done){pending.done=true;pending.value=step.value;gridBuilding.delete(objects);}else yield;}
 return pending.value;
}
function* customPath(start,goal,objects,ship){
  const entry=yield* sharedGrid(objects,ship),grid=entry.grid,metrics=planningMetrics(objects);
  const query=routeKey(start,goal);
  if(entry.unreachable.has(query)){metrics.failureHits++;return [];}
  metrics.searches++;
  const unreachable=()=>rememberFailure(entry.unreachable,query);
  const nearby=p=>{const result=[];for(let x=Math.floor(p.x*4)-1;x<=Math.ceil(p.x*4)+1;x++)for(let y=Math.floor(p.y*4)-1;y<=Math.ceil(p.y*4)+1;y++){const key=`${x},${y}`,v=grid.get(key);if(v&&clear(p,v,objects,ship))result.push(key);}return result;};
  const targets=new Set(nearby(goal)),starts=nearby(start),open=new StableFrontier(),costs=new Map(starts.map(k=>[k,distance(start,grid.get(k))])),previous=new Map();
  for(const key of starts)open.push(key,costs.get(key)+distance(grid.get(key),goal),costs.get(key));
  if(!targets.size||!starts.length)return unreachable();
  const closed=new Set();let end;
  while(open.data.length){
    const {key,cost:queued}=open.pop();if(closed.has(key)||queued!==costs.get(key))continue;
    if(targets.has(key)){end=key;break;}closed.add(key);metrics.expansions++;const p=grid.get(key);
    // Fittings and holes are fixed for this grid revision, including blocked edges.
    p.edges??=[[1,0],[-1,0],[0,1],[0,-1],[1,1],[-1,1],[1,-1],[-1,-1]].map(([dx,dy])=>`${p.ix+dx},${p.iy+dy}`).filter(k=>grid.has(k)&&clear(p,grid.get(k),objects,ship));
    for(const next of p.edges){
      const v=grid.get(next);if(closed.has(next))continue;
      const cost=costs.get(key)+distance(p,v);if(cost<(costs.get(next)??Infinity)){costs.set(next,cost);previous.set(next,key);open.push(next,cost+distance(v,goal),cost);}
    }yield;
  }
  if(!end)return unreachable();const path=[goal];for(let key=end;key;key=previous.get(key))path.unshift({x:grid.get(key).x,y:grid.get(key).y});
  // Keep only visible turns; walking stays continuous between these waypoints.
  const simplified=[];let from=start;
  for(let n=0;n<path.length;){let last=n;while(last+1<path.length&&clear(from,path[last+1],objects,ship))last++;simplified.push(path[last]);from=path[last];n=last+1;}
  return simplified;
}
function clear(a, b, objects, ship) {
  if (ship?.classId || ship?.deckHoles?.length) { const steps = Math.ceil(Math.hypot(b.x-a.x,b.y-a.y)/.25); for(let n=0;n<=steps;n++) if(!onDeck({x:a.x+(b.x-a.x)*n/Math.max(1,steps),y:a.y+(b.y-a.y)*n/Math.max(1,steps)},ship)) return false; }
  const delta = { x: b.x - a.x, y: b.y - a.y };
  return objects.every(o => !sweepObject(a, delta, o, PLAYER_RADIUS + .015));
}
export function deckGoal(value, objects, ship) {return finishPlanning(deckGoalWork(value,objects,ship));}
export function* deckGoalWork(value, objects, ship) {
  if(constructionDeck(ship)){
    value={...value,z:value.z??DECK_LEVELS[value.deck??0]};if(walkable(value,objects,ship))return value;
    return yield* nearestDeckGoal(value,objects,ship,[[0,0],[.25,.25],[-.25,-.25]],true);
  }
  if(ship?.layout?.version===2||ship?.deckHoles?.length){
    if(walkable(value,objects,ship))return {...value};
    return yield* nearestDeckGoal(value,objects,ship,[[0,0],[.25,.25],[-.25,-.25],[.25,-.25],[-.25,.25]],false);
  }
  const scale = classScale(ship);
  const p = { x: Math.max(-5.25 * scale.x, Math.min(5.25 * scale.x, value.x)), y: value.y };
  for (let n = 0; n < 3; n++) {
    const beam = Math.max(.55, 2.28 - Math.max(0, p.x / scale.x - 3.1) * .8) * scale.y; p.y = Math.max(-beam, Math.min(beam, p.y));
    for (const o of objects) if (clearance(p, o) < .025) {
      const candidates = navigationNodes(o).filter(candidate => walkable(candidate, objects, ship));
      candidates.sort((a, b) => distance(a, p) - distance(b, p));
      if (candidates[0]) Object.assign(p, candidates[0]);
    }
  }
  return walkable(p, objects, ship) ? p : null;
}
function* nearestDeckGoal(value,objects,ship,offsets,construction){
 let best=null,nearest=Infinity;
 for(const p of deckCells(ship)){
  if(construction&&Math.abs(p.z-value.z)>=.3)continue;
  for(const [x,y]of offsets){const candidate={x:p.x+x,y:p.y+y,...(construction?{z:p.z}:{})};
   if(walkable(candidate,objects,ship)){const d=distance(candidate,value);if(d<nearest){nearest=d;best=candidate;}}yield;
  }
 }
 return best;
}
function* buildVisibilityGraph(objects, ship) {
  if (cache.has(objects)) return cache.get(objects);
  const nodes=[];for(const p of objects.flatMap(navigationNodes)){if(walkable(p,objects,ship))nodes.push(p);yield;}
  const edges = nodes.map(() => []);
  for (let a = 0; a < nodes.length; a++) for (let b = a + 1; b < nodes.length; b++){if (clear(nodes[a], nodes[b], objects, ship)) {
    const weight = distance(nodes[a], nodes[b]); edges[a].push([b, weight]); edges[b].push([a, weight]);
  }yield;}
  const value = { nodes, edges }; cache.set(objects, value); return value;
}
function* visibilityGraph(objects,ship){
 if(cache.has(objects))return cache.get(objects);
 let pending=visibilityBuilding.get(objects);
 if(!pending){pending={work:buildVisibilityGraph(objects,ship)};visibilityBuilding.set(objects,pending);}
 while(!pending.done){const step=pending.work.next();if(step.done){pending.done=true;pending.value=step.value;visibilityBuilding.delete(objects);}else yield;}
 return pending.value;
}
export function planDeckPath(start, goal, objects, ship) {
  const at=performance.now();try{return finishPlanning(planDeckWork(start,goal,objects,ship));}finally{const m=planningMetrics(objects);m.longestSliceMs=Math.max(m.longestSliceMs,performance.now()-at);}
}
export function* planDeckWork(start, goal, objects, ship) {
  if(constructionDeck(ship))return yield* planConstructionWork(start,goal,objects,ship);
  if (clear(start, goal, objects, ship)) return [{ ...goal }];
  if(ship?.layout?.version===2||ship?.deckHoles?.length)return yield* customPath(start,goal,objects,ship);
  const base = yield* visibilityGraph(objects,ship);
  const nodes = [...base.nodes, start, goal], edges = base.edges.map(e => [...e]), from = nodes.length - 2, to = nodes.length - 1;
  edges.push([], []);
  for (const index of [from, to]) for (let n = 0; n < from; n++){if (clear(nodes[index], nodes[n], objects, ship)) {
    const weight = distance(nodes[index], nodes[n]); edges[index].push([n, weight]); edges[n].push([index, weight]);
  }yield;}
  const costs = nodes.map(() => Infinity), previous = nodes.map(() => -1), visited = new Set(); costs[from] = 0;
  while (visited.size < nodes.length) {
    let nearest = -1;
    for (let n = 0; n < nodes.length; n++) if (!visited.has(n) && (nearest < 0 || costs[n] < costs[nearest])) nearest = n;
    if (nearest === to || !Number.isFinite(costs[nearest])) break;
    visited.add(nearest);
    for (const [next, weight] of edges[nearest]) if (costs[nearest] + weight < costs[next]) { costs[next] = costs[nearest] + weight; previous[next] = nearest; }yield;
  }
  if (!Number.isFinite(costs[to])) return [];
  const path = []; for (let node = to; node !== from; node = previous[node]) path.unshift({ ...nodes[node] }); return path;
}
