export function bloodPuffs(cloud){
 const fade=(1-Math.min(1,cloud.age/cloud.life))**1.5,cos=Math.cos(cloud.heading),sin=Math.sin(cloud.heading);
 return Array.from({length:7},(_,i)=>{
  const angle=i*2.399+cloud.seed*9,spread=i?cloud.radius*.55:0,dx=Math.cos(angle)*spread*cloud.stretch,dy=Math.sin(angle)*spread;
  return {x:cloud.x+dx*cos-dy*sin,y:cloud.y+dx*sin+dy*cos,rx:cloud.radius*(i?.58:.8)*cloud.stretch,ry:cloud.radius*(i?.58:.8),heading:cloud.heading,alpha:fade*(i?.34:.6)};
 });
}
export const creatureFrameKey=(c,base=c.speciesId)=>base+(c.feeding?.phase==='carry'&&Math.sin(c.feeding.age*14)>.1?':bite:':':')+(c.state==='secured'?0:Math.floor(c.swimPhase*4)%4);

/** A lowered jaw and dark mouth extend the original snout; the source recipe is untouched. */
export function bitingCreatureModel(model){
 const names=new Map(model.scene.groups.map(g=>[g.id,g.name]));
 const head=model.scene.parts.find(p=>names.get(p.group)==='Head');if(!head)return model;
 const lower=model.scene.parts.find(p=>/Massive lower jaw/i.test(p.name)),jaw=lower??{...head,id:head.id+'-feeding-jaw',name:'Feeding lower jaw',sx:head.sx*.85,sz:head.sz*.28,z:head.z-head.sz*.55};
 const extra=[{...head,id:head.id+'-feeding-mouth',name:'Feeding mouth',kind:'Cube',color:0xff121224,x:head.x+head.sx*.18,z:head.z-head.sz*.4,sx:head.sx*.5,sy:head.sy*.73,sz:head.sz*.4},
  {...jaw,ry:(jaw.ry??0)+22,z:jaw.z-head.sz*.13}];
 return {...model,scene:{...model.scene,parts:[...model.scene.parts.filter(p=>p!==lower),...extra]}};
}

export const bodyOpacity=actor=>actor.water?.consumed?0:actor.water?.carrierId?Math.max(0,1-Math.max(0,(actor.water.biteAge??0)-1.4)):1;
