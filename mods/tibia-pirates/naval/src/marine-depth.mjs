export const MARINE_SURFACE_SECONDS=2;
// Bounds measured from the original editable recipes; tests keep this contract in sync.
const bounds={
  'hammerhead-shark':[151,37.5], 'great-white-shark':[151,37.5], 'tiger-shark':[151,37.5], 'whale-shark':[151,37.5],
  megalodon:[194.375,46.875], 'blue-whale':[162,24], 'humpback-whale':[162,24], 'sperm-whale':[171.5,24],
  orca:[162,52.5], narwhal:[212.68,17], 'bottlenose-dolphin':[172.5,29.5], 'manta-ray':[137.5,33],
  swordfish:[181,42], 'bluefin-tuna':[143,37.5], 'ocean-sunfish':[75.5,65.5],
  'giant-squid':[200.5,26.081378188659972], 'giant-pacific-octopus':[123.96,29.5],
  'moby-dick':[171.5,28.90046727951635], kraken:[200.5,26.081378188659972], leviathan:[220.5,36.87261628933256],
};
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const profiles=new Map();
export function depthProfile(s){
  if(profiles.has(s.id))return profiles.get(s.id);
  const [extent,height]=bounds[s.id.slice(4)],top=height*s.length/extent;
  const surfaces=/shark|whale|orca|narwhal|dolphin|moby-dick|kraken|leviathan/.test(s.id);
  const cruise=-top-(s.habitat==='deep'?3:s.habitat==='open'?1.8:1.1),surface=surfaces?-top*.65:-top-.15;
  const p=Object.freeze({top,cruise,surface,surfaces,speed:Math.max(.6,s.length*.18,(surface-cruise)/MARINE_SURFACE_SECONDS)});profiles.set(s.id,p);return p;
}
export const initialDepth=s=>depthProfile(s).cruise;
export function stepVertical(c,s,time,dt,encounter=null){
  const p=depthProfile(s);
  if(encounter&&['hidden','darkening','tentacles'].includes(encounter.phase)){c.z=p.cruise;c.vz=0;return;}
  if(encounter?.phase==='emerging'){
    const t=clamp((time-encounter.phaseAt)/MARINE_SURFACE_SECONDS,0,1);c.z=p.cruise+(p.surface-p.cruise)*t;c.vz=t<1?(p.surface-p.cruise)/MARINE_SURFACE_SECONDS:0;return;
  }
  const wave=(Math.sin(time*.3+(c.swimSeed??0)*Math.PI*2)+1)/2;
  const rise=clamp((wave-.5)/.35,0,1),surfaceCycle=rise*rise*(3-2*rise);
  const resting=['exhausted','secured'].includes(c.state)||encounter?.phase==='revealed';
  const target=resting?p.surface:p.surfaces?p.cruise+(p.surface-p.cruise)*surfaceCycle:p.cruise+Math.sin(time*.4+(c.swimSeed??0)*7)*.22;
  const delta=target-c.z,desired=clamp(delta*2,-p.speed,p.speed),dv=p.speed*3*dt;
  c.vz+=clamp(desired-c.vz,-dv,dv);
  const move=c.vz*dt;
  if(Math.sign(move)===Math.sign(delta)&&Math.abs(move)>Math.abs(delta)){c.z=target;c.vz=0;}else c.z+=move;
}
export function interpolateCreature(old,c,alpha){
  const heading=old.heading+Math.atan2(Math.sin(c.heading-old.heading),Math.cos(c.heading-old.heading))*alpha;
  return {...c,x:old.x+(c.x-old.x)*alpha,y:old.y+(c.y-old.y)*alpha,z:old.z+(c.z-old.z)*alpha,
    ...(c.bodyPath?{bodyPath:c.bodyPath.map((p,i)=>{const a=old.bodyPath?.[i]??p;return {x:a.x+(p.x-a.x)*alpha,y:a.y+(p.y-a.y)*alpha,z:a.z+(p.z-a.z)*alpha};})}:{}),
    heading,swimPhase:(old.swimPhase??0)+((c.swimPhase??0)-(old.swimPhase??0))*alpha};
}
