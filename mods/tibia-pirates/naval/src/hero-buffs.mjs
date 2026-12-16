export const hasBuff=(actor,type,time)=>actor.abilities?.buffs.some(buff=>buff.type===type&&buff.until>time)??false;
export const heroSpeed=(actor,time)=>(hasBuff(actor,'second-wind',time)?1.2:hasBuff(actor,'wave-companion',time)?1.1:1)*Math.max(.1,Math.min(3,actor.locomotionMultiplier??1));
