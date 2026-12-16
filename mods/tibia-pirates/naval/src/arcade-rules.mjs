import {SEA_STATES} from './ocean-effects.mjs';
import {MORTAR} from './weapon-profile.mjs';
import {seaProfile} from './arcade-seas.mjs';
const clamp=n=>Math.max(0,Math.min(1,n));
const stages=['calm','rippled','wavy','rough','storm'];
export const BOSS_INTRO_SECONDS=8;
export const BOSS_SPAWN_X=650;
export const BOSS_INTRO_STANDOFF=MORTAR.range+40;
export const BOSS_DEFEAT=Object.freeze({travelSeconds:3,holdSeconds:1.2});
export const ARCADE_LIMIT_SECONDS=900;
export const CHART_NODES=Object.freeze([{x:19,y:70},{x:42,y:63},{x:73,y:69},{x:79,y:36},{x:51,y:27},{x:24,y:31}].map(Object.freeze));

/** Interpolated physical wave amplitudes, wind, current and water appearance use one server clock. */
export function arcadeWeather(progress,actIndex=0){
  if(!Number.isFinite(progress))throw new RangeError('Invalid weather progress.');
  const profile=seaProfile(actIndex),p=clamp(progress),scaled=p*profile.weatherCeiling*4,index=Math.min(3,Math.floor(scaled)),t=scaled-index;
  const blend=t*t*(3-2*t),from=SEA_STATES[stages[index]],to=SEA_STATES[stages[index+1]];
  const waves=[...from.waves.map(w=>({...w,amplitude:w.amplitude*(1-blend)})),...to.waves.map(w=>({...w,amplitude:w.amplitude*blend}))].filter(w=>w.amplitude>1e-8);
  const name=stages[Math.min(4,Math.floor(scaled+.5))],label=SEA_STATES[name].label;
  return {progress:p,waves,vortex:null,weatherLabel:label,palette:profile.palette,currentOffset:{x:0,y:profile.currentY*p},windScale:.12+.48*p*profile.weatherCeiling,currentScale:.15+.55*p*profile.weatherCeiling,
    weather:{automatic:false,darkness:from.darkness+(to.darkness-from.darkness)*blend,foam:from.foam+(to.foam-from.foam)*blend,label}};
}
// Height and radius guide steering and obstacle clearance; checkpoints use the eastward crossing coordinate.
export function voyageRoute(index){
  const side=index%2?-1:1,{routeBend:bend,routeLabels:labels}=seaProfile(index);
  return [{x:56,y:96,radius:6,label:'Leave the sheltered anchorage'},
    {x:128,y:96-bend*side,radius:8,label:labels[0]},
    {x:288,y:96+bend*side,radius:8,label:labels[1]},
    {x:448,y:96-bend*side,radius:8,label:labels[2]},
    {x:BOSS_SPAWN_X-BOSS_INTRO_STANDOFF,y:96,radius:7,label:labels[3]}];
}
export function routeProgress(route,next,position){
  if(next>=route.length-1&&position.x>=route.at(-1).x)return 1;
  if(next<=0)return 0;
  const a=route[next-1],b=route[next];
  const fraction=clamp((position.x-a.x)/(b.x-a.x));
  return clamp((next-1+fraction)/(route.length-1));
}
/** A run rating, never an extra client-supplied currency multiplier. */
export function actGrade({seconds,integrity}){return Math.max(1,Math.round(10000*clamp(integrity)+Math.max(0,ARCADE_LIMIT_SECONDS-seconds)*10));}
