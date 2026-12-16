import {characterOutfit} from '../../naval/src/outfit-catalog.mjs';

export function editorEntry(point,outfit){
 const o=characterOutfit({outfit});
 return '/world-editor#'+new URLSearchParams({...(point?{x:point.x,y:point.y,z:point.z}:{}),...(o?{outfit:[o.looktype,o.head,o.body,o.legs,o.feet,o.addons].join(':')}: {})});
}
export function editorOutfit(params){
 const values=(params.get('outfit')??'').split(':').map(Number),[looktype,head,body,legs,feet,addons]=values;
 return values.length===6&&values.every(Number.isInteger)&&values.slice(1,5).every(v=>v>=0&&v<=132)&&addons>=0&&addons<=3&&characterOutfit({outfit:{looktype,head,body,legs,feet,addons}})||{looktype:128,head:0,body:0,legs:0,feet:0,addons:0};
}
export function flightCamera(p,distance=3.2){
 const target={x:p.x,y:p.y,z:p.z+.9},c=Math.cos(p.pitch);
 return {target,eye:{x:target.x+Math.sin(p.yaw)*c*distance,y:target.y-Math.cos(p.yaw)*c*distance,z:target.z+Math.sin(p.pitch)*distance}};
}
export function flyStep(p,keys,elapsed){
 const f=Number(keys.has('w'))-Number(keys.has('s')),r=Number(keys.has('d'))-Number(keys.has('a')),up=Number(keys.has('e'))-Number(keys.has('q'));
 const x=-Math.sin(p.yaw)*Math.cos(p.pitch)*f+Math.cos(p.yaw)*r,y=Math.cos(p.yaw)*Math.cos(p.pitch)*f+Math.sin(p.yaw)*r,z=-Math.sin(p.pitch)*f+up;
 const scale=Math.min(.05,Math.max(0,elapsed))*(keys.has('shift')?24:6)/Math.max(1,Math.hypot(x,y,z));
 return {...p,x:Math.max(0,Math.min(2048,p.x+x*scale)),y:Math.max(0,Math.min(2048,p.y+y*scale)),z:Math.max(-35,Math.min(35,p.z+z*scale))};
}
export function recordAtFace(ranges,face){let result=null;for(const [start,index]of ranges??[]){if(start>face)break;result=index;}return result;}
export const snapped=(value,step)=>Math.round(Math.round(value/step)*step*10000)/10000;
