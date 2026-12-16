export const REWARD_COLORS=Object.freeze({common:'#e8e0cf',uncommon:'#7dffc4',rare:'#7cc0ff',epic:'#e59bff',legendary:'#ffc15a'});
export const reducedMotion=()=>globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches===true;

/** @param {{speed?:number,lift?:number,size?:number,g?:number}} options */
export function sampleRewardParticle(options={},random=Math.random){
 const angle=random()*Math.PI*2,speed=(options.speed??6)*(.3+random());
 return {vx:Math.cos(angle)*speed,vy:Math.sin(angle)*speed-(options.lift??0),life:1,decay:.012+random()*.02,r:1+random()*(options.size??2.6),g:options.g??.08};
}

/** The card reveal's rarity palette and outward/lifted particle motion, without card-economy dependencies. */
export function rewardBurst(host,rarity='legendary'){
 if(reducedMotion())return ()=>{};
 const particles=[];
 for(let i=0;i<24;i++){
  const particle=document.createElement('i'),motion=sampleRewardParticle({lift:1.5,size:2});
  particle.className='pirates-reward-spark';particle.style.background=REWARD_COLORS[rarity];particle.style.width=particle.style.height=motion.r+'px';host.append(particle);
  const animation=particle.animate([{transform:'translate(0,0) scale(1)',opacity:1},{transform:`translate(${motion.vx*18}px,${motion.vy*18+motion.g*100}px) scale(.2)`,opacity:0}],{duration:16/motion.decay,easing:'cubic-bezier(.15,.6,.4,1)',fill:'forwards'});
  animation.onfinish=()=>particle.remove();particles.push({particle,animation});
 }
 return ()=>particles.forEach(({particle,animation})=>{animation.cancel();particle.remove();});
}
