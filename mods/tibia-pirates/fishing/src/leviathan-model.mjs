import {LEVIATHAN_BIND,LEVIATHAN_ORIGIN,LEVIATHAN} from './leviathan.mjs';
/** Bind the original recipe to its existing body sections; preserve all source part IDs and solids. */
export function leviathanModel(source){
 const names=new Map(source.scene.groups.map(g=>[g.id,g.name]));
 const parts=source.scene.parts.map(part=>{
  const group=names.get(part.group),number=/ (\d+)$/.exec(part.name)?.[1];
  const index=['Coiled body','Belly armour','Dorsal spines'].includes(group)?Math.min(9,Number(number)):group==='Tail'?9:group==='Paddles'?2:0;
  const tail=group==='Tail';
  return {...part,x:part.x-LEVIATHAN_ORIGIN.x+(tail?1:0),y:part.y-LEVIATHAN_ORIGIN.y-(tail?14:0),z:part.z-LEVIATHAN_ORIGIN.z+(tail?15:0),group:'bone:'+index};
 });
 return {...source,width:384,height:384,options:{...source.options,x:192,y:192,scale:.65,newFps:LEVIATHAN.rasterHz},scene:{...source.scene,parts,groups:LEVIATHAN_BIND.slice(1).map((p,i)=>({id:'bone:'+i,name:i===0?'Head':'Following body '+i}))},rig:{version:1,bind:LEVIATHAN_BIND,up:{x:0,y:0,z:1}}};
}
