import {clamp} from './audio-policy.mjs';

// One entry point for world one-shots. Menus, warnings, stingers and loops keep their authored pitch.
export function playGameplaySound(engine,id,{pitchCents=0,variationCents,random=Math.random,rate=1,...options}={}){
 const cue=engine.bank.get(id);
 let playbackRate=Number.isFinite(rate)?rate:1;
 if(cue&&['effects','creatures'].includes(cue.bus)&&!(options.loop??cue.loop)){
  const spread=clamp(variationCents??cue.pitchVariation??35,0,100),offset=spread?(clamp(random())*2-1)*spread:0;
  playbackRate*=2**((clamp(Number.isFinite(pitchCents)?pitchCents:0,-1200,1200)+offset)/1200);
 }
 return engine.play(id,{...options,rate:playbackRate});
}
