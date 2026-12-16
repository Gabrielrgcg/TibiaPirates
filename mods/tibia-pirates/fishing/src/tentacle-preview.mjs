import {TENTACLE_CLIPS} from './tentacle-animation.mjs';

export function tentaclePreviewState(mode,time){
  if(!Number.isFinite(time))throw Error('Preview time must be finite.');
  const t=Math.max(0,time);
  if(mode==='idle')return {clip:'idle',time:t,bodyOpacity:0,impactAge:null,label:'Idle / rattle'};
  const {duration,impact}=TENTACLE_CLIPS.attack;
  if(mode==='attack')return {clip:t<=duration?'attack':'idle',time:t<=duration?t:t-duration,bodyOpacity:0,impactAge:t>=impact&&t<duration?t-impact:null,label:t<=duration?'Directional strike':'Idle / recovered'};
  if(mode!=='entrance')throw Error('Unknown preview mode.');
  if(t<2.8)return {clip:'idle',time:t,bodyOpacity:0,impactAge:null,label:'01 / Tentacles surface'};
  if(t<2.8+duration)return {clip:'attack',time:t-2.8,bodyOpacity:0,impactAge:t>=2.8+impact?t-2.8-impact:null,label:'02 / Warning strike'};
  return {clip:'idle',time:t-4.6,bodyOpacity:Math.max(0,Math.min(1,(t-5.2)/1.2)),impactAge:null,label:t<5.2?'03 / Something below':'04 / Kraken rises'};
}
