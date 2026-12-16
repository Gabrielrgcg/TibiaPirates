const metrics=new WeakMap();
export function planningMetrics(objects){
 let value=metrics.get(objects);if(!value){value={searches:0,expansions:0,graphBuilds:0,graphNodes:0,failureHits:0,longestSliceMs:0};metrics.set(objects,value);}return value;
}
export const navigationStats=objects=>({...planningMetrics(objects)});
export const routeKey=(start,goal)=>JSON.stringify([start.x,start.y,start.z??null,start.deck??null,start.rampId??null,goal.x,goal.y,goal.z??null,goal.deck??null,goal.rampId??null]);
export function rememberFailure(set,key){if(set.size>=64)set.delete(set.values().next().value);set.add(key);return [];}
