import {sharkFormCreatures} from './shark-form-visual.mjs';
import {MarineRenderer,marineRenderModels} from './marine-renderer.mjs';
import {animateCreatureModel} from './surface-compat.mjs';
import {creatureFrameKey} from './feeding-visuals.mjs';
import spiral from '../../fishing/assets/kraken-tentacles/spiral.json' with {type:'json'};
import serpent from '../../fishing/assets/kraken-tentacles/serpent.json' with {type:'json'};
import hook from '../../fishing/assets/kraken-tentacles/hook.json' with {type:'json'};
import {tentacleSkeleton,tentacleRadius,TENTACLE_LENGTH} from '../../fishing/src/tentacle-animation.mjs';
import {animatedArmPose,animatedArmPoints,KRAKEN_ENCOUNTER as K} from '../../fishing/src/kraken-encounter.mjs';
import {LINKED_KRAKEN,linkedArmRoot,tentacleRoot,linkedArmPoints,linkedArmPickGeometry} from '../../fishing/src/linked-kraken.mjs';
import {krakenBodyModel} from '../../fishing/src/rig-models.mjs';
import {leviathanModel} from '../../fishing/src/leviathan-model.mjs';
import {LEVIATHAN,LEVIATHAN_MODEL_EXTENT} from '../../fishing/src/leviathan.mjs';
import {interpolateCreature,depthProfile} from './marine-depth.mjs';
import {speciesById} from './marine-species.mjs';
import {waterAppearance,WATER_VISIBILITY} from './water-material.mjs';
import {prepareCapsule3D,sweepPreparedCapsule3D} from './ballistics.mjs';
import {worldBoxVisible,worldRadiusVisible} from './render-visibility.mjs';
const tentacles={spiral,serpent,hook},clamp=(n,a,b)=>Math.max(a,Math.min(b,n));

export function creatureRenderModels(models){
 const result=marineRenderModels(models);
 if(models['sea-kraken'])for(let phase=0;phase<4;phase++)result['sea-kraken-linked:'+phase]=animateCreatureModel(krakenBodyModel(models['sea-kraken']),phase);
 if(models['sea-leviathan'])result['sea-leviathan-chain']=leviathanModel(models['sea-leviathan']);
 return result;
}

/** One articulated creature pipeline for battle summons, expeditions and competitions. */
export class MythicMarineRenderer extends MarineRenderer{
 constructor(canvas,ships,creatures,options={}){
  super(canvas,{...ships,...creatureRenderModels(creatures),...Object.fromEntries(Object.entries(tentacles).map(([id,m])=>['kraken-arm:'+id,m]))},creatures,options);
  this.armPoses=new Map();this.creaturePoses=new Map();this.viewArms=[];this.viewEncounters=[];
 }

  dynamicArm(arm){return arm.rigged||Boolean(arm.target)||this.encounterTime<(arm.returnUntil??0);}
  armP45Visible(arm){
    const root=tentacleRoot(arm.encounter,arm),radius=(arm.reach??K.reach)*3+10;
    return worldRadiusVisible(this,root,radius)||Boolean(arm.tip&&worldRadiusVisible(this,arm.tip,radius));
  }
  creatureP45Visible(c){
    if(!c.serpentine)return worldRadiusVisible(this,c,Math.max(5,c.length*2));
    // The head can leave the view while the tail still crosses it; never reject by head alone.
    const min={x:Infinity,y:Infinity,z:Infinity},max={x:-Infinity,y:-Infinity,z:-Infinity},radius=Math.max(c.width??0,5);
    for(const p of c.bodyPath)for(const axis of ['x','y','z']){min[axis]=Math.min(min[axis],p[axis]-radius);max[axis]=Math.max(max[axis],p[axis]+radius);}
    return worldBoxVisible(this,min,max);
  }

  crewPosition(crew,ship,alpha){
    const motion=crew?.krakenMotion;
    if(motion?.kind==='carried'){
      const arm=this.viewArms.find(a=>a.id===motion.armId&&a.target?.actorId===crew.id&&a.hp>0);
      if(arm){
        const tip=this.tentaclePose(arm,{smooth:true}).pose.points.at(-1),root=tentacleRoot(arm.encounter,arm),scale=arm.reach/TENTACLE_LENGTH;
        return {x:root.x+tip.x*scale,y:root.y+tip.y*scale,z:root.z+tip.z*scale,angle:motion.angle??0};
      }
    }
    return super.crewPosition(crew,ship,alpha);
  }

  prepareViewEntities({state,before,alpha}){
    this.encounterTime=before.time+(state.time-before.time)*alpha;
    this.viewEncounters=(state.encounters??[]).map(e=>{
      const old=before.encounters?.find(o=>o.id===e.id)??e;
      const lerp=(a,b)=>a+(b-a)*alpha;
      return {...e,waterStrength:lerp(old.waterStrength,e.waterStrength),x:lerp(old.x,e.x),y:lerp(old.y,e.y),z:lerp(old.z??e.z,e.z),heading:old.heading+Math.atan2(Math.sin(e.heading-old.heading),Math.cos(e.heading-old.heading))*alpha,
        arms:e.arms.map(a=>{const prev=old.arms.find(p=>p.id===a.id)??a;return {...a,x:lerp(prev.x,a.x),y:lerp(prev.y,a.y),tip:a.tip?{x:lerp(prev.tip?.x??a.tip.x,a.tip.x),y:lerp(prev.tip?.y??a.tip.y,a.tip.y),z:lerp(prev.tip?.z??a.tip.z,a.tip.z)}:undefined};})};
    });
    this.viewArms=this.viewEncounters.filter(e=>['tentacles','emerging'].includes(e.phase)||e.rigged&&(e.phase==='revealed'||e.phase==='ended'&&this.encounterTime-e.phaseAt<K.retract)).flatMap(e=>e.arms.filter(a=>a.hp>0||a.retractedAt!==null&&this.encounterTime-a.retractedAt<K.retract).map(a=>({...a,...(e.rigged?linkedArmRoot(e,a):{}),encounter:e})));
    const active=new Set(this.viewArms.flatMap(a=>['arm:'+a.id,'arm:'+a.id+':smooth']));
    for(const key of this.armPoses.keys())if(!active.has(key))this.armPoses.delete(key);
    for(const map of [this.painter.fallbacks,this.painter.latest,this.painter.pending])for(const key of map.keys())if(key.startsWith('arm:')&&!active.has(key))map.delete(key);
    this.viewCreatures=[...(state.creatures??[]),...sharkFormCreatures(state)].filter(c=>!['cargo','lost','dead'].includes(c.state)).map(c=>{
      const old=before.creatures?.find(o=>o.id===c.id)??c;
      return interpolateCreature(old,c,alpha);
    });
    for(const e of this.viewEncounters)if(e.phase==='emerging'){
      const species=speciesById('sea-kraken'),old=before.encounters?.find(o=>o.id===e.id)??e;
      this.viewCreatures.push({...species,id:e.creatureId,speciesId:species.id,x:e.x,y:e.y,z:(old.z??depthProfile(species).cruise)+((e.z??depthProfile(species).surface)-(old.z??depthProfile(species).cruise))*alpha,heading:e.heading,vx:0,vy:0,swimPhase:0,state:'emerging',attackAt:null});
    }
    const living=new Set(this.viewCreatures.map(c=>c.id));for(const id of this.creaturePoses.keys())if(!living.has(id))this.creaturePoses.delete(id);
  }

  leviathanPose(c){
    const time=Math.floor(this.encounterTime*LEVIATHAN.rasterHz)/LEVIATHAN.rasterHz,revision=c.id+':'+c.pathEpoch+':'+time;
    let stored=this.creaturePoses.get(c.id);if(stored?.revision!==revision){const scale=c.length/LEVIATHAN_MODEL_EXTENT;stored={kind:'chain',clip:'leviathan',time,revision,points:c.bodyPath.map(p=>({x:(p.x-c.x)/scale,y:(p.y-c.y)/scale,z:(p.z-c.z)/scale}))};this.creaturePoses.set(c.id,stored);}return stored;
  }

  tentaclePose(arm,{smooth=false}={}){
    if(this.dynamicArm(arm)){
      // A carried body and its camera follow the render clock, never the raster worker's 12Hz clock.
      smooth=smooth&&Boolean(arm.target?.actorId)&&['carrying','whipping'].includes(arm.state);
      const time=smooth?this.encounterTime:Math.floor(this.encounterTime*12)/12,root=tentacleRoot(arm.encounter,arm);
      const key=smooth?['linked',arm.id,time,arm.state,arm.grabSerial,arm.tip.x,arm.tip.y,arm.tip.z,root.x,root.y,root.z,arm.whipAt,arm.throwPlan?.velocity.x,arm.throwPlan?.velocity.y].join(':'):`linked:${arm.id}:${time}:${arm.state}`;
      const slot='arm:'+arm.id+(smooth?':smooth':''),scale=(arm.reach??LINKED_KRAKEN.reach)/TENTACLE_LENGTH;
      let stored=this.armPoses.get(slot);if(stored?.key!==key){stored={key,pose:{kind:'tentacle',clip:'linked',time,revision:key,points:linkedArmPoints(arm.encounter,arm,time).map(p=>({x:(p.x-root.x)/scale,y:(p.y-root.y)/scale,z:(p.z-root.z)/scale}))}};this.armPoses.set(slot,stored);}
      const retract=arm.retractedAt===null?0:clamp((this.encounterTime-arm.retractedAt)/K.retract,0,1);
      return {pose:stored.pose,heading:0,offset:root.z-this.seaLevelAt(arm)-retract*3,opacity:1-retract};
    }
    const sample=animatedArmPose(arm,this.encounterTime),{clip,time,waterline}=sample;
    const key=[arm.variant,clip,time,waterline].join(':'),slot='arm:'+arm.id;
    let stored=this.armPoses.get(slot);
    if(stored?.key!==key){stored={key,pose:{kind:'tentacle',clip,time,waterline,points:tentacleSkeleton(arm.variant,clip,time)}};this.armPoses.set(slot,stored);}
    return {pose:stored.pose,heading:sample.heading,offset:sample.offset,opacity:sample.opacity};
  }


  drawLeviathanSignals(items,u){
    for(const c of this.viewCreatures)if(c.serpentine){
      const breach=c.breach;
      if(breach&&breach.phase!=='recovering'){const p=this.project(breach.landing.x,breach.landing.y,this.seaLevelAt(breach.landing));items.push({depth:Infinity,draw:()=>{
        const ctx=this.ctx;ctx.save();ctx.fillStyle='rgba(236,100,68,.13)';ctx.strokeStyle='#ff9b69';ctx.lineWidth=2;ctx.setLineDash([7,5]);ctx.beginPath();ctx.arc(p.x,p.y,LEVIATHAN.radius*u,0,Math.PI*2);ctx.fill();ctx.stroke();ctx.setLineDash([]);ctx.fillStyle='#ffe1a5';ctx.font='bold 12px sans-serif';ctx.textAlign='center';ctx.fillText('LEVIATHAN IMPACT · '+Math.max(0,breach.impactAt-this.encounterTime).toFixed(1)+'s · MOVE OUT',p.x,p.y-LEVIATHAN.radius*u-10);ctx.restore();
      }});}
      const impact=c.lastBreachImpact,age=impact?this.encounterTime-impact.time:-1;
      if(age>=0&&age<2){const p=this.project(impact.x,impact.y,this.seaLevelAt(impact));items.push({depth:Infinity,draw:()=>{const ctx=this.ctx;ctx.save();ctx.globalAlpha=(1-age/2)*.8;ctx.strokeStyle='#c7f2ee';ctx.lineWidth=2;for(const fraction of [.5,1]){ctx.beginPath();ctx.arc(p.x,p.y,(1+age*5)*fraction*u,0,Math.PI*2);ctx.stroke();}ctx.fillStyle='#d7f6ef';for(let i=0;i<16;i++){const angle=i*2.4,r=age*(2+i%4)*u;ctx.fillRect(p.x+Math.cos(angle)*r,p.y+Math.sin(angle)*r-Math.sin(age/2*Math.PI)*u*3,3,6);}ctx.restore();}});}
    }
  }
 creatureWaterBody(c,u){
  const extent=this.creatureExtents.get(c.speciesId);if(!extent)return null;
  const height=(c.serpentine?Math.max(...c.bodyPath.map(p=>p.z)):c.z)+depthProfile(speciesById(c.speciesId)).top-this.seaLevelAt(c);
  c.waterVisible=waterAppearance(height).alpha>=WATER_VISIBILITY;if(!c.waterVisible)return null;
  if(!this.creatureP45Visible(c))return null;
  return c.serpentine?this.waterBody('creature:'+c.id,'sea-leviathan-chain',{...c,heading:0},c.z,c.length*u/(LEVIATHAN_MODEL_EXTENT*.65),1,this.leviathanPose(c))
   :this.waterBody('creature:'+c.id,creatureFrameKey(c,c.speciesId==='sea-kraken'?'sea-kraken-linked':c.speciesId),c,c.z,c.length*u/extent);
 }
 drawWaterEntities({state,u}){
  if(this.overview){super.drawWaterEntities({state,u});return;}
  this.waterInstances.clear();const ctx=this.ctx;
  this.collectWaterTerrain(state,u);
  for(const c of this.viewCreatures){const body=this.creatureWaterBody(c,u);if(body)this.waterInstances.set(body.id,body);}
  for(const arm of this.viewArms){if(!this.armP45Visible(arm))continue;const render=this.tentaclePose(arm),pose={...render.pose};delete pose.waterline;
   const body=this.waterBody('arm:'+arm.id,'kraken-arm:'+arm.variant,{...arm,heading:render.heading},this.seaLevelAt(arm)+render.offset,(arm.reach??K.reach)/TENTACLE_LENGTH*u/tentacles[arm.variant].options.scale,render.opacity,pose);
   if(body)this.waterInstances.set(body.id,body);
  }
  for(const body of this.waterInstances.values())this.waterBodies.request(this.painter,ctx,body);
  const reflection=this.waterReflection(state);
  this.waterBodies.prepare([...this.waterInstances.values()],reflection,state.time,this.waterOwners());
  if(!this.waterInstances.size)return;
  ctx.save();this.clipAboveWaterHulls();for(const body of this.waterInstances.values())this.waterBodies.draw(ctx,body,'under');ctx.restore();
 }
 drawWorldEntities({items,u}){
  if(this.overview)return;
  for(const body of this.waterInstances.values())items.push({depth:body.y,draw:()=>{this.ctx.save();if(!body.pose)this.clipAboveWaterHulls();this.waterBodies.draw(this.ctx,body,'above');this.ctx.restore();}});
  for(const arm of this.viewArms)if(['warning','holding','carrying','whipping'].includes(arm.state)){
   const p=this.project(arm.tip.x,arm.tip.y,arm.tip.z);items.push({depth:Infinity,draw:()=>{const ctx=this.ctx;ctx.save();ctx.strokeStyle=arm.state==='warning'?'#f4cd79':'#ff927f';ctx.lineWidth=2;ctx.beginPath();ctx.arc(p.x,p.y,.6*u,0,Math.PI*2);ctx.stroke();ctx.restore();}});
  }
  this.drawLeviathanSignals(items,u);
 }
 aimAt(x,y){
  const base=super.aimAt(x,y);if(this.perspectiveActive)return base;
  const zero=this.unproject(x,y);if(!zero)return base;
  const start={x:zero.x+100,y:zero.y-100,z:200},end={x:zero.x-50,y:zero.y+50,z:-100};
  let first=base?(200-base.z)/300:Infinity,result=base;
  for(const arm of this.viewArms){
   let segments;
   if(this.dynamicArm(arm))segments=linkedArmPickGeometry(arm.encounter,arm,this.encounterTime).segments;
   else{const points=animatedArmPoints(arm,this.encounterTime,this.seaLevelAt(arm));segments=points.slice(1).map((p,i)=>prepareCapsule3D(points[i],p,tentacleRadius(i/(points.length-1))*(arm.reach??K.reach)/TENTACLE_LENGTH));}
   for(const segment of segments){const t=sweepPreparedCapsule3D(start,end,segment);
    if(t!==null&&t<first){first=t;result={x:start.x+(end.x-start.x)*t,y:start.y+(end.y-start.y)*t,z:200-300*t};}
   }
  }
  return result;
 }
}
