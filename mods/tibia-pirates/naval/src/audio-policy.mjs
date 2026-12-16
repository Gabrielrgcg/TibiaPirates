export const clamp=(v,min=0,max=1)=>Math.max(min,Math.min(max,Number.isFinite(v)?v:min));
export const audioAssetFile=(cue,variant)=>(cue.asset??cue.id)+'-'+variant+'.wav';
export function attenuation(cue,distance){
 if(!cue.radius)return cue.volume;
 const t=clamp((distance-cue.near)/(cue.radius-cue.near));
 return cue.volume*(1-t*t*(3-2*t));
}
export const audioPoint=({x=0,y=0,z=0})=>({x,y:z,z:-y});
export function terrainAudioBlockers(state){
 const moving=new Map((state.icebergs??[]).map(island=>[island.id,island]));
 return (state.map?.islands??[]).map(island=>({...island,...moving.get(island.id)}));
}
export function loadSettings(storage){
 let saved;try{saved=JSON.parse(storage?.getItem('tw.sound')??'null');}catch{saved=null;}
 const defaults={volume:.7,muted:false,effects:.75,creatures:.7,ambience:.35,ui:.55,output:'headphones',range:'normal'};
 for(const key of ['volume','effects','creatures','ambience','ui'])if(typeof saved?.[key]==='number'&&Number.isFinite(saved[key]))defaults[key]=clamp(saved[key]);
 defaults.muted=saved?.muted===true;
 if(['headphones','stereo','mono'].includes(saved?.output))defaults.output=saved.output;
 if(saved?.range==='reduced')defaults.range='reduced';
 return defaults;
}
/** null: room available; false: reject; voice: fade this lower-priority voice. */
export function chooseVictim(voices,incoming){
 const positional=voices.filter(v=>v.spatial);
 if(voices.length<32&&(!incoming.spatial||positional.length<24))return null;
 const candidates=incoming.spatial&&positional.length>=24?positional:voices;
 return candidates.filter(v=>v.priority<incoming.priority).sort((a,b)=>a.priority-b.priority||a.started-b.started)[0]??false;
}
export class CueReceiver{
 reset(){this.epoch=null;this.last=0;}
 constructor(){this.reset();}
 receive(journal,time){
  if(!journal)return [];
  const events=journal.events??[],maximum=Math.max(journal.sequence??0,...events.map(e=>e.id));
  if(this.epoch!==journal.epoch){this.epoch=journal.epoch;this.last=maximum;return [];}
  const fresh=events.filter(e=>e.id>this.last&&time-e.time<=2&&e.time<=time+.1);
  this.last=Math.max(this.last,maximum);return fresh.sort((a,b)=>a.id-b.id);
 }
}
/** Coarse existing island footprints; open ocean has no blockers. */
export function occluded(a,b,islands=[]){
 const dx=b.x-a.x,dy=b.y-a.y,length=dx*dx+dy*dy;if(!length)return false;
 return islands.some(island=>{
  const radius=island.collisionRadius??island.radius??Math.min(island.width??0,island.height??0)/2;
  if(!(radius>0))return false;
  const t=clamp(((island.x-a.x)*dx+(island.y-a.y)*dy)/length);
  return t>.02&&t<.98&&Math.hypot(a.x+t*dx-island.x,a.y+t*dy-island.y)<radius;
 });
}
