import {compose} from '../../naval/vendor/tibiaweb/tibia-sprites.mjs';
import {fogAmount} from '../../fishing/src/render-distance.mjs';

// TFS combatGetTypeInfo uses the 6 × 6 × 6 protocol palette.
const elements={
 physical:[180,1],energy:[154,12],earth:[66,9],poison:[66,9],fire:[192,16],ice:[143,44],
 holy:[210,40],death:[108,39],drown:[89,2],lifedrain:[180,14],healing:[30,13],mana:[5,13],manadrain:[5,2]
};
const races={venom:[66,17],undead:[129,10],fire:[192,1],energy:[154,12]};
const spellEffects={explosionarea:7,magicblue:13,magicgreen:15,magicred:14,fireattack:37,firearea:7,energyarea:38,energyhit:12,iceattack:44,holyarea:50,holydamage:40,mortarea:18,stones:45,carniphila:47,blueshimmer:13};
const missiles='spear bolt arrow fire energy poisonarrow burstarrow throwingstar throwingknife smallstone death largerock snowball powerbolt poison infernalbolt huntingspear enchantedspear redstar greenstar royalspear sniperarrow onyxarrow piercingbolt whirlwindsword whirlwindaxe whirlwindclub etherealspear ice earth holy suddendeath flasharrow flammingarrow shiverarrow energyball smallice smallholy smallearth eartharrow explosion cake'.split(' ');

export function hitPresentation(event){
 const type=event.element??'physical';
 const [index,impact]=(type==='physical'&&races[event.race])||elements[type]||elements.physical;
 const color='#'+[Math.floor(index/36),Math.floor(index/6)%6,index%6].map(v=>(v*51).toString(16).padStart(2,'0')).join('');
 const effect=event.block==='armor'?4:event.block?3:impact;
 return {effect,color,text:event.amount>0?String(event.amount):''};
}
export function healthColor(hp,max){
 const percent=100*hp/max;
 return percent>92?'#00bc00':percent>60?'#50a150':percent>30?'#a1a100':percent>8?'#bf0a0a':percent>3?'#910f0f':'#850c0c';
}
export function setCreatureHealth(node,hp,max){
 if(!max)return;
 const percent=Math.min(100,Math.max(0,Math.ceil(100*hp/max)));
 if(node.dataset.health===String(percent))return;
 node.dataset.health=String(percent);node.style.setProperty('--health',percent+'%');node.style.setProperty('--health-color',healthColor(hp,max));
}

const sightByLayer=new WeakMap();
function labelSight(labels,world,origin){
 const geometry=world.geometry,revision=geometry?.collisionRevision,items=geometry?.itemCollisionState;
 let sight=sightByLayer.get(labels);
 if(!sight||sight.geometry!==geometry||sight.revision!==revision||sight.items!==items
   ||sight.doors!==world.doors||sight.doorRevision!==world.doorRevision||sight.mechanisms!==world.mechanismState
   ||sight.x!==origin.x||sight.y!==origin.y||sight.z!==origin.z||sight.floor!==origin.floor){
  sight={geometry,revision,items,doors:world.doors,doorRevision:world.doorRevision,mechanisms:world.mechanismState,
   x:origin.x,y:origin.y,z:origin.z,floor:origin.floor,actors:new Map()};
  sightByLayer.set(labels,sight);
 }
 return sight.actors;
}

export function updateCreatureLabels(labels,layer,crew,picker,origin){
 const r=picker.renderer,active=new Set();
 const world=r.landClient.world,sight=world&&origin&&!r.overview?labelSight(labels,world,origin):null;
 const examined=new Set();
 if(origin&&!r.overview)for(const actor of crew){
  const anchor=r.crewAnchors.get(actor.id),p=anchor?.world;
  if(!p||actor.dead||Math.abs(origin.z-p.z)>=1.2)continue;
  if(r.perspectiveActive&&r.floorVisibility?.floor<=7&&(actor.groundSurface?.floor??p.floor??8)>7&&!actor.water&&r.perspective.caveSeabed?.covers(p))continue;
  const {foot,scale}=anchor;
  if(!Number.isFinite(scale)||scale<=0)continue;
  // Position the label above the same sprite anchor used for painting and picking.
  const height=actor.nativeLooktype?Math.min(picker.creatureSprite(actor)?.y??32,32):32;
  const model=r.perspectiveActive&&r.outfitPainter?.creatureModels?.instances.get(actor.id);
  const {x,y}=model?r.perspective.project({...p,z:p.z+model.asset.top}):{x:foot.x,y:foot.y-height*scale};
  if(x<0||y<0||x>r.width||y>r.height)continue;
  const view=r.perspectiveActive?r.perspective:null,cam=view?.camera.position;
  const fog=cam?fogAmount(Math.hypot(cam.x-p.x,cam.z+p.y),view.scene.fog.near,view.scene.fog.far):0;
  if(fog>=1)continue;
  if(sight){
   examined.add(actor.id);
   let ray=sight.get(actor.id);
   if(!ray||ray.x!==p.x||ray.y!==p.y||ray.z!==p.z){
    ray={x:p.x,y:p.y,z:p.z,blocked:Boolean(world.ray({...origin,z:origin.z+.8},{...p,z:p.z+.8}))};
    sight.set(actor.id,ray);
   }
   if(ray.blocked)continue;
  }
  active.add(actor.id);let label=labels.get(actor.id);
  if(!label){label=document.createElement('span');label.className='world-name';layer.append(label);labels.set(actor.id,label);}
  if(label.textContent!==actor.name)label.textContent=actor.name;
  label.style.left=x+'px';label.style.top=y+'px';label.style.opacity=String(1-fog);
  setCreatureHealth(label,actor.hp,actor.maxHp);
 }
 for(const [id,label] of labels)if(!active.has(id)){label.remove();labels.delete(id);}
 if(sight)for(const id of sight.keys())if(!examined.has(id))sight.delete(id);
}

export class CombatFrames{
 constructor(native){this.native=native;this.cache=new Map();}
 async frames(group,id,x=0,y=0){
  const key=[group,id,x,y].join(':');if(this.cache.has(key))return this.cache.get(key);
  const pending=this.load(group,id,x,y);this.cache.set(key,pending);
  if(this.cache.size>128)this.cache.delete(this.cache.keys().next().value);
  return pending;
 }
 async load(group,id,x,y){
  this.native.ready??=this.native.sprites.open();
  await this.native.ready;const sprites=this.native.sprites,t=sprites.dat[group].get(id);
  if(!t)return [];
  await sprites.spr.load(t.sprites);
  return Array.from({length:t.phases},(_,a)=>{
   const canvas=document.createElement('canvas');canvas.width=t.width*32;canvas.height=t.height*32;
   const ctx=canvas.getContext('2d'),frame=ctx.createImageData(canvas.width,canvas.height);
   compose(frame.data,canvas.width,t,sprites.spr,{layer:0,x:Math.min(x,t.patternX-1),y:Math.min(y,t.patternY-1),z:0,a});
   ctx.putImageData(frame,0,0);return canvas;
  });
 }
 async prepare(event){
  if(event.type==='rpg-projectile'){
   const id=missiles.indexOf(event.shot)+1;
   return id?this.frames('missiles',id,1+Math.sign(event.x-event.origin.x),1-Math.sign(event.y-event.origin.y)):[];
  }
  if(event.type==='rpg-effect'){const id=spellEffects[event.effect];return id?this.frames('effects',id):[];}
  return this.frames('effects',hitPresentation(event).effect);
 }
}
