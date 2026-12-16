import {drawCoastalP45} from './coastal-view.mjs';
import {cableAttachment} from './cables.mjs';
import {creatureFrameKey} from '../../naval/src/feeding-visuals.mjs';
import {SternNetVisuals,netLineStyle} from './stern-net-visuals.mjs';
import {CanvasRopePatterns} from './rope-pattern.mjs';
import {MythicMarineRenderer} from '../../naval/src/mythic-renderer.mjs';
export {creatureRenderModels} from '../../naval/src/mythic-renderer.mjs';
import {localToWorld,worldToLocal,createCaravelBlueprint} from '../../naval/src/naval-core.mjs';
import {deckContains} from '../../naval/src/deck-geometry.mjs';
import spiral from '../assets/kraken-tentacles/spiral.json' with {type:'json'};
import serpent from '../assets/kraken-tentacles/serpent.json' with {type:'json'};
import hook from '../assets/kraken-tentacles/hook.json' with {type:'json'};
import {tentacleRadius,TENTACLE_LENGTH} from './tentacle-animation.mjs';
import {strikePath,KRAKEN_ENCOUNTER as K} from './kraken-encounter.mjs';
import {depthProfile} from './creature-depth.mjs';
import {speciesById} from './catalog.mjs';
import {waterAppearance,WATER_VISIBILITY} from '../../naval/src/water-material.mjs';
import {LEVIATHAN_MODEL_EXTENT,leviathanRadius,creatureAnchorPoint} from './leviathan.mjs';
const tentacles={spiral,serpent,hook};
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));

export class FishingRenderer extends MythicMarineRenderer{
  constructor(canvas,ships,creatures,options={}){
    super(canvas,ships,creatures,{...options,cameraDeckOffset:options.cameraDeckOffset??0});
    this.sternNetVisuals=new SternNetVisuals();this.netRopePatterns=new CanvasRopePatterns();this.netSea=p=>this.seaLevelAt(p);
    this.creatureModels=creatures;this.selectedCreature=null;this.waterOccluders=new Map();
  }
  prepareViewEntities(frame){super.prepareViewEntities(frame);this.sternNetVisuals.retain(frame.state.ships);}
  dispose(){this.sternNetVisuals.dispose();this.netRopePatterns.dispose();super.dispose();}
  drawWaterEntities({state,u}){
    const ctx=this.ctx;
    this.waterInstances.clear();
    if(!this.overview){
      this.collectWaterTerrain(state,u);
      for(const c of this.viewCreatures){
        if(!this.creatureP45Visible(c))continue;
        const extent=this.creatureExtents.get(c.speciesId);if(!extent)continue;
        const height=(c.serpentine?Math.max(...c.bodyPath.map(p=>p.z)):c.z)+depthProfile(speciesById(c.speciesId)).top-this.seaLevelAt(c);
        c.waterVisible=waterAppearance(height).alpha>=WATER_VISIBILITY;if(!c.waterVisible)continue;
        const body=c.serpentine?this.waterBody('creature:'+c.id,'sea-leviathan-chain',{...c,heading:0},c.z,c.length*u/(LEVIATHAN_MODEL_EXTENT*.65),1,this.leviathanPose(c)):this.waterBody('creature:'+c.id,creatureFrameKey(c,c.speciesId==='sea-kraken'?'sea-kraken-linked':c.speciesId),c,c.z,c.length*u/extent);
        if(body)this.waterInstances.set(body.id,body);
      }
      for(const arm of this.viewArms){
        if(!this.armP45Visible(arm))continue;
        const render=this.tentaclePose(arm),pose={...render.pose};delete pose.waterline;
        const armScale=(arm.reach??K.reach)/TENTACLE_LENGTH;
        const body=this.waterBody('arm:'+arm.id,'kraken-arm:'+arm.variant,{...arm,heading:render.heading},this.seaLevelAt(arm)+render.offset,armScale*u/tentacles[arm.variant].options.scale,render.opacity,pose);
        if(body)this.waterInstances.set(body.id,body);
      }
      for(const body of this.waterInstances.values())this.waterBodies.request(this.painter,ctx,body);
      const reflection=this.waterReflection(state);
      const owners=this.waterOwners();
      this.waterBodies.prepare([...this.waterInstances.values()],reflection,this.encounterTime,owners);
    }else this.waterBodies.prepare([],null,this.encounterTime);
    // Sea bodies, their shadows, ink and wakes all precede the boat's floor.
    // Screen-depth sorting with deck fittings would put submerged fish on deck.
    ctx.save();if(!this.overview)this.clipAboveWaterHulls();
    for(const body of this.waterInstances.values())if(body.id.startsWith('island:'))this.waterBodies.draw(ctx,body,'under');
    this.drawEncounterWater(state,u);
    for(const c of this.viewCreatures){
      const p=this.project(c.x,c.y,c.z);
      if(this.overview){ctx.fillStyle=c.mythic?'#f2ca77':'#72d3bd';ctx.beginPath();ctx.arc(p.x,p.y,c.mythic?4:2,0,Math.PI*2);ctx.fill();continue;}
      if(p.x+c.length*u<0||p.x-c.length*u>this.width||p.y+c.length*u<0||p.y-c.length*u>this.height)continue;
      const extent=this.creatureExtents.get(c.speciesId);if(!extent||!c.waterVisible)continue;
      ctx.save();ctx.fillStyle=`rgba(0,8,18,${.15*waterAppearance(c.z-this.seaLevelAt(c)).alpha})`;ctx.beginPath();ctx.ellipse(p.x,p.y+7,c.length*u*.4,Math.max(3,c.width*u*.25),-c.heading,0,Math.PI*2);ctx.fill();ctx.restore();
      if(Math.hypot(c.vx,c.vy)>.7&&c.state!=='secured'&&Math.abs(c.z-this.seaLevelAt(c))<depthProfile(speciesById(c.speciesId)).top){
        const tail=this.project(c.x-Math.cos(c.heading)*c.length*.48,c.y-Math.sin(c.heading)*c.length*.48,this.seaLevelAt(c));
        ctx.save();ctx.translate(tail.x,tail.y);ctx.rotate(-c.heading);ctx.strokeStyle='rgba(148,217,214,.18)';ctx.lineWidth=1;
        ctx.beginPath();ctx.moveTo(-u*.8,-u*.25);ctx.lineTo(0,0);ctx.lineTo(-u*.8,u*.25);ctx.stroke();ctx.restore();
      }
      const body=this.waterInstances.get('creature:'+c.id);if(body)this.waterBodies.draw(ctx,body,'under');
      const profile=depthProfile(speciesById(c.speciesId)),level=this.seaLevelAt(c);
      if(c.z+profile.top>level&&c.z-profile.top<level){
        const contact=this.project(c.x,c.y,level),r=c.width*u*(.3+.08*Math.sin(this.encounterTime*2+(c.swimSeed??0)*6));
        ctx.save();ctx.strokeStyle='rgba(174,224,218,.18)';ctx.lineWidth=1;ctx.beginPath();ctx.ellipse(contact.x,contact.y,r,Math.max(2,r*.3),-c.heading,0,Math.PI*2);ctx.stroke();ctx.restore();
      }
      if(c.inkUntil>state.time){ctx.fillStyle='rgba(15,10,35,.5)';ctx.beginPath();ctx.ellipse(p.x,p.y,c.length*u*.8,c.length*u*.45,0,0,Math.PI*2);ctx.fill();}
    }
    for(const arm of this.viewArms){const body=this.waterInstances.get('arm:'+arm.id);if(body)this.waterBodies.draw(ctx,body,'under');}
    ctx.restore();
  }
  drawEncounterWater(state,u){
    const ctx=this.ctx,own=this.viewShips.find(s=>s.team===state.crew.find(a=>a.id===this.selected)?.team)??this.viewShips[0];
    for(const e of this.viewEncounters){
      if(this.overview&&e.phase==='tentacles')for(const arm of e.arms.filter(a=>a.hp>0)){const point=this.project(arm.x,arm.y);ctx.fillStyle='#c39cda';ctx.beginPath();ctx.arc(point.x,point.y,3,0,Math.PI*2);ctx.fill();}
      const p=this.project(e.anchor.x,e.anchor.y),radius=K.waterRadius*u;
      if(!this.overview&&e.waterStrength>0){
        const gradient=ctx.createRadialGradient(p.x,p.y,0,p.x,p.y,radius);
        gradient.addColorStop(0,`rgba(2,15,54,${.77*e.waterStrength})`);gradient.addColorStop(.55,`rgba(3,24,65,${.6*e.waterStrength})`);gradient.addColorStop(1,'rgba(3,24,65,0)');
        ctx.fillStyle=gradient;ctx.fillRect(p.x-radius,p.y-radius,radius*2,radius*2);
      }
      if(['hidden','darkening','tentacles'].includes(e.phase)&&own&&Math.hypot(e.x-own.x,e.y-own.y)<=K.blurDistance){
        const blur=this.project(e.x,e.y),r=12*u;
        if(this.overview){ctx.fillStyle='#0b1729';ctx.beginPath();ctx.arc(blur.x,blur.y,4,0,Math.PI*2);ctx.fill();continue;}
        ctx.save();ctx.translate(blur.x,blur.y);ctx.scale(1,.55);
        const gradient=ctx.createRadialGradient(0,0,r*.1,0,0,r);
        gradient.addColorStop(0,'rgba(2,7,25,.4)');gradient.addColorStop(.5,'rgba(2,9,25,.23)');gradient.addColorStop(1,'rgba(2,9,25,0)');
        ctx.fillStyle=gradient;ctx.fillRect(-r,-r,r*2,r*2);ctx.restore();
      }
      if(!this.overview)for(const arm of e.arms){
        const age=arm.attack?this.encounterTime-arm.attack.impactAt:-1;if(age<0||age>.72)continue;
        ctx.save();ctx.globalAlpha=1-age/.72;ctx.strokeStyle='#c3e8e4';ctx.lineWidth=1.8;
        const path=strikePath(arm);
        for(let i=7;i<path.length;i+=6){const point=this.project(path[i].x,path[i].y,this.seaLevelAt(path[i]));const r=(.3+age*2.5)*u;
          ctx.beginPath();ctx.ellipse(point.x,point.y,r,r*.35,0,0,Math.PI*2);ctx.stroke();
          for(let n=0;n<5;n++){const angle=n*2.4,travel=age*u*(1+n*.4);ctx.fillStyle='#cdecea';ctx.fillRect(point.x+Math.cos(angle)*travel,point.y+Math.sin(angle)*travel*.25-Math.sin(age/.72*Math.PI)*u*(.3+n*.15),2,4);}
        }ctx.restore();
      }
    }
  }
  drawWorldEntities({state,alpha,items,u}){
    if(!state.map?.coast?.raster)drawCoastalP45(this,state,items);
    if(this.overview)return;
    const ctx=this.ctx,ship=this.viewShips[0];
    for(const body of this.waterInstances.values())if(this.waterBodies.hasAbove(body)){
      const arm=this.viewArms.find(a=>this.dynamicArm(a)&&body.id==='arm:'+a.id),serpent=this.viewCreatures.find(c=>c.serpentine&&body.id==='creature:'+c.id);
      items.push({depth:arm?this.project(arm.tip.x,arm.tip.y).y:serpent?this.project(serpent.x,serpent.y).y:body.y,draw:()=>{
        ctx.save();if(!arm&&!serpent)this.clipAboveWaterHulls();this.waterBodies.draw(ctx,body,'above');ctx.restore();
      }});
    }
    for(const arm of this.viewArms){
      const root=this.dynamicArm(arm)?this.project(arm.tip.x,arm.tip.y,arm.tip.z):this.project(arm.x,arm.y),margin=((arm.reach??K.reach)+7)*u;
      if(root.x+margin<0||root.x-margin>this.width||root.y+margin<0||root.y-margin>this.height)continue;
      items.push({depth:Infinity,draw:()=>{
        if(this.dynamicArm(arm)){
          const warning=arm.state==='warning',holding=['holding','carrying','whipping'].includes(arm.state);ctx.save();ctx.strokeStyle=holding?'#ff927f':warning?'#f4cd79':'#ad91c3';ctx.globalAlpha=warning||holding?.9:.35;ctx.lineWidth=warning||holding?2:1;ctx.beginPath();ctx.arc(root.x,root.y,(warning?.6:.3)*u,0,Math.PI*2);ctx.stroke();
          if(arm.id===this.selectedCreature){ctx.fillStyle='#311e39';ctx.fillRect(root.x-20,root.y+12,40,4);ctx.fillStyle='#c7a2db';ctx.fillRect(root.x-20,root.y+12,40*arm.hp/arm.maxHp,4);ctx.font='11px sans-serif';ctx.fillText(holding?'GRIPPING '+arm.target.kind.toUpperCase():warning?'INCOMING GRAB':arm.name,root.x+9,root.y-10);}ctx.restore();return;
        }
        ctx.save();ctx.strokeStyle='#96d1cc';ctx.globalAlpha=.6;ctx.lineWidth=1;ctx.beginPath();ctx.ellipse(root.x,root.y,1.15*u,.35*u,0,0,Math.PI*2);ctx.stroke();ctx.restore();
        if(arm.hp>0){ctx.fillStyle='#28142f';ctx.fillRect(root.x-20,root.y+12,40,4);ctx.fillStyle='#c7a2db';ctx.fillRect(root.x-20,root.y+12,40*arm.hp/arm.maxHp,4);}
        const attack=arm.attack;
        if(attack&&this.encounterTime<attack.impactAt){const path=strikePath(arm,attack.heading);ctx.save();ctx.strokeStyle='#ffa47e';ctx.globalAlpha=.35;ctx.lineCap='round';
          for(let i=1;i<path.length;i++){const a=this.project(path[i-1].x,path[i-1].y),b=this.project(path[i].x,path[i].y);ctx.lineWidth=Math.max(2,Math.max(path[i-1].radius,path[i].radius)*2*u);ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();}
          ctx.globalAlpha=1;ctx.fillStyle='#ffbe92';ctx.font='bold 11px sans-serif';ctx.fillText('INCOMING STRIKE',root.x-48,root.y-18);ctx.restore();
        }
      }});
    }
    this.drawLeviathanSignals(items,u);
    for(const c of this.viewCreatures){
      const p=this.project(c.x,c.y,c.z);
      if(p.x+c.length*u<0||p.x-c.length*u>this.width||p.y+c.length*u<0||p.y-c.length*u>this.height)continue;
      if(!c.serpentine&&c.attackAt!==null){items.push({depth:Infinity,draw:()=>{
        const a=this.project(c.attackPoint.x,c.attackPoint.y);ctx.strokeStyle='#ff8a67';ctx.lineWidth=2;ctx.setLineDash([6,4]);ctx.beginPath();ctx.arc(a.x,a.y,c.attack.range*u,0,Math.PI*2);ctx.stroke();ctx.setLineDash([]);ctx.fillStyle='#ffbf80';ctx.font='bold 12px sans-serif';ctx.fillText('INCOMING '+c.behavior.toUpperCase(),p.x-55,p.y-30);
      }});}
      const underDeck=!c.serpentine&&this.viewShips.some(s=>s.phase!=='sinking'&&deckContains(worldToLocal(s,c),s));
      if(c.waterVisible&&!underDeck&&(c.id===this.selectedCreature||['hooked','exhausted','secured'].includes(c.state)))items.push({depth:Infinity,draw:()=>{
        const y=p.y-Math.max(20,c.width*u*.5),width=94;
        ctx.fillStyle='#09242e';ctx.fillRect(p.x-width/2-4,y-23,width+8,44);ctx.font='11px sans-serif';ctx.textAlign='center';ctx.fillStyle=c.mythic?'#f4cd79':'#e6f0e8';ctx.fillText(c.name,p.x,y-10);
        ctx.fillStyle='#401d24';ctx.fillRect(p.x-width/2,y,width,5);ctx.fillStyle='#de746f';ctx.fillRect(p.x-width/2,y,width*c.hp/c.maxHp,5);
        ctx.fillStyle='#183d43';ctx.fillRect(p.x-width/2,y+8,width,6);ctx.fillStyle='#66dfbc';ctx.fillRect(p.x-width/2,y+8,width*c.stamina/c.maxStamina,6);ctx.textAlign='left';
      }});
    }
    for(const cable of state.cables??[]){
      const c=this.viewCreatures.find(c=>c.id===cable.targetId);if(!c)continue;
      items.push({depth:Infinity,draw:()=>{
        const owner=this.viewShips.find(s=>s.id===cable.shipId)??ship;const {a,b}=cableAttachment(owner,c,cable),p=this.project(a.x,a.y,cable.depthAware?a.z:1+(owner.heave??0)),q=this.project(b.x,b.y,b.z);
        const ratio=cable.tension/cable.breakingForce,chain=cable.material.includes('chain');
        ctx.strokeStyle=ratio>.9?'#ff695b':ratio>.7?'#f3c66c':chain?'#c2d5db':'#d4b184';ctx.lineWidth=chain?2.5:1.6;if(chain)ctx.setLineDash([4,2]);
        ctx.beginPath();ctx.moveTo(p.x,p.y);ctx.quadraticCurveTo((p.x+q.x)/2,(p.y+q.y)/2+(cable.tension>1?0:12),q.x,q.y);ctx.stroke();ctx.setLineDash([]);
        if(cable.secureProgress>0)this.drawInteractionProgress(q.x,q.y-12,cable.secureProgress/2);
      }});
    }
    if(state.forcePrototype&&ship.extraction&&ship.phase==='sailing'){const home=ship.extraction;items.push({depth:Infinity,draw:()=>{ctx.save();ctx.strokeStyle=home.ready>=2?'#66dfbc':'#ddbb7b';ctx.lineWidth=1.5;ctx.setLineDash([5,5]);ctx.beginPath();for(let i=0;i<=48;i++){const angle=i*Math.PI/24,x=home.x+Math.cos(angle)*20,y=home.y+Math.sin(angle)*20,p=this.project(x,y,this.seaLevelAt({x,y})+.04);if(i)ctx.lineTo(p.x,p.y);else ctx.moveTo(p.x,p.y);}ctx.stroke();ctx.restore();}});}
    for(const owner of this.viewShips){
      const stations=this.sternNetVisuals.stations(owner),lines=this.sternNetVisuals.geometry(owner,this.encounterTime,{previous:this.frameBeforeShips.get(owner.id)?.sternNet,alpha,sea:this.netSea});
      if(stations.length||lines.length)items.push({depth:Infinity,draw:()=>{ctx.save();this.drawNetLines(stations);this.drawNetLines(lines,true);ctx.restore();}});
    }
  }
  drawNetLines(lines,patterned=false){
    const ctx=this.ctx;
    for(const l of lines){const {a,b,kind,ratio}=l,p=this.project(a.x,a.y,a.z),q=this.project(b.x,b.y,b.z),style=netLineStyle(kind,ratio);if(patterned){this.netRopePatterns.draw(ctx,l,p,q,style,this.unit*this.camera.zoom);continue;}ctx.strokeStyle=style.css;ctx.globalAlpha=style.alpha;ctx.lineWidth=style.width;ctx.beginPath();ctx.moveTo(p.x,p.y);ctx.lineTo(q.x,q.y);ctx.stroke();}
  }
  pickCreature(x,y){
    if(this.underground)return null;
    if(this.perspectiveActive){const hit=this.perspective.pick(x,y);return hit?.type==='creature'?{...hit.creature,aim:hit.point}:null;}
    for(const arm of this.viewArms??[]){
      if(arm.hp<=0)continue;
      const u=this.unit*this.camera.zoom,render=this.tentaclePose(arm);

      const cos=Math.cos(render.heading),sin=Math.sin(render.heading);
      const scale=(arm.reach??K.reach)/TENTACLE_LENGTH;
      const seaHeight=this.seaLevelAt(arm);
      for(const [i,p] of render.pose.points.entries()){
        if(p.z<render.pose.waterline)continue;
        const point={x:arm.x+(p.x*cos-p.y*sin)*scale,y:arm.y+(p.x*sin+p.y*cos)*scale,z:seaHeight+p.z*scale+render.offset};
        const projected=this.project(point.x,point.y,point.z);
        if(Math.hypot(x-projected.x,y-projected.y)<Math.max(5,tentacleRadius(i/(render.pose.points.length-1))*scale*u+3))return {...arm,aim:point};
      }
    }
    for(const c of this.viewCreatures??[])if(c.serpentine&&c.waterVisible)for(let i=0;i<c.bodyPath.length-1;i++){
      const a=c.bodyPath[i],b=c.bodyPath[i+1],p=this.project(a.x,a.y,a.z),q=this.project(b.x,b.y,b.z),dx=q.x-p.x,dy=q.y-p.y,t=clamp(((x-p.x)*dx+(y-p.y)*dy)/(dx*dx+dy*dy||1),0,1),z=a.z+(b.z-a.z)*t;
      if(waterAppearance(z-this.seaLevelAt(a)).alpha>=WATER_VISIBILITY&&Math.hypot(x-p.x-t*dx,y-p.y-t*dy)<Math.max(5,leviathanRadius(c,i)*this.unit*this.camera.zoom))return {...c,aim:{x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t,z}};
    }
    return (this.viewCreatures??[]).filter(c=>!c.serpentine).filter(c=>c.waterVisible&&c.state!=='emerging'&&!(this.viewShips??[]).some(s=>s.phase!=='sinking'&&deckContains(worldToLocal(s,c),s)))
      .map(c=>{const p=this.project(c.x,c.y,c.z);return {c,d:Math.hypot(x-p.x,y-p.y)/(this.unit*this.camera.zoom*Math.max(1,c.length/2))};}).filter(v=>v.d<1.15).sort((a,b)=>a.d-b.d)[0]?.c??null;
  }
  aimAtCreature(x,y,target=this.pickCreature(x,y)){
    if(this.perspectiveActive)return this.aimAt(x,y);
    if(target?.aim)return target.aim;
    if(target?.kind==='tentacle')return target.tip?{...target.tip}:{x:target.x,y:target.y,z:target.z??this.seaLevelAt(target)};
    if(target){const p=this.unproject(x,y);return {x:p.x+target.z*.5,y:p.y-target.z*.5,z:target.z};}
    return this.aimAt(x,y);
  }
  pickObject(x,y){if(this.perspectiveActive){const hit=this.perspective.pick(x,y);return hit?.type==='object'&&hit.shipId===this.viewShips.find(s=>s.team===this.state.crew.find(a=>a.id===this.selected)?.team)?.id?hit.object:null;}return super.pickObject(x,y);}
  unproject(x,y){return this.perspectiveActive?this.perspective.ground(x,y):super.unproject(x,y);}
}
