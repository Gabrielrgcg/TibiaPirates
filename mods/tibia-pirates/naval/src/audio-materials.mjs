const METAL_ROLES=new Set(['cannon','mortar','harpoon','anchor','anchor-body']);
export const isMetalBreak=event=>METAL_ROLES.has(event.role??event.kind)||(event.role==='anchor-cable'&&event.model==='anchor-chain');

export class MaterialAudioState{
 constructor(){this.seen=new Set();this.recent=[];this.initialized=false;}
 update(state,{baseline=false}={}){
  const entering=baseline||!this.initialized;this.initialized=true;
  const seen=new Set(),events=[];this.recent=this.recent.filter(hit=>state.time-hit.time<.2);
  for(const effect of state.effects??[]){
   if(effect.kind!=='material-hit'||effect.material!=='metal'||effect.id==null)continue;seen.add(effect.id);
   if(entering||this.seen.has(effect.id)||(effect.age??0)>.3)continue;
   const time=state.time-(effect.age??0),near=point=>Math.hypot(point.x-effect.x,point.y-effect.y);
   if((state.events??[]).some(e=>e.type==='component-break'&&isMetalBreak(e)&&Math.abs(e.time-time)<.2&&near(e)<3))continue;
   if(this.recent.some(hit=>Math.abs(time-hit.time)<.12&&near(hit)<1.5))continue;
   this.recent.push({time,x:effect.x,y:effect.y});
   events.push({cue:'impact.metal',position:{x:effect.x,y:effect.y,z:effect.z??1},sourceId:'metal:'+Math.round(effect.x/2)+':'+Math.round(effect.y/2)});
  }
  this.seen=new Set([...this.seen,...seen].slice(-256));this.recent=this.recent.slice(-32);return events;
 }
}
