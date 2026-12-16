import {routeKey} from './planning-metrics.mjs';
import {navigationRevision} from './navigation-revision.mjs';
const failures=new WeakMap();
export function failedRoute(actor,goal,objects,ship){
 const revision=navigationRevision(ship,objects),query=routeKey(actor.local,goal),old=failures.get(actor);
 return {cached:old?.revision===revision&&old.query===query,remember(){failures.set(actor,{revision,query});},clear(){failures.delete(actor);}};
}
export const clearFailedRoute=actor=>failures.delete(actor);
