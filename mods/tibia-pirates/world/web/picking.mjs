import {floorIsVisible,compareFloorDraws} from '../../naval/src/floor-visibility.mjs';
import {nativeEntityOrder,applyNativeRedraw} from '../../naval/src/native-draw-order.mjs';
import {floorAtHeight,landFloorHeight} from '../../naval/src/land-surfaces.mjs';
import {deckContains,deckElevation} from '../../naval/src/deck-geometry.mjs';
import {marineBodyHit} from '../../naval/src/marine-life.mjs';
import {itemSpritePose} from './item-sprites.mjs';
import {localToWorld,worldToLocal,shipObjects} from '../../naval/src/naval-core.mjs';
import * as THREE from '../../naval/vendor/three/three.module.min.js';

const ATTACK_PADDING=6;
const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));

export class WorldPicker{
 constructor(renderer,{appearance,visuals}={}){this.renderer=renderer;this.appearance=appearance;this.visuals=visuals;this.alpha=new WeakMap();this.samples=[];}
 frame(state,actor){const r=this.renderer,key=r.perspectiveActive?r.perspective.camera.matrixWorld.elements.join(':'):[r.camera.x,r.camera.y,r.camera.zoom].join(':');if(this.state!==state||this.cameraKey!==key||this.nativeLayers!==r.nativeFloorItems)this.cache=null;this.nativeLayers=r.nativeFloorItems;if(this.state!==state){this.entries=null;const p=actor?.worldPosition;this.cutHeight=p&&!r.floorVisibility?.localCutaway&&r.landClient.world?.ceiling(p)!=null?p.z+.3:Infinity;}this.cameraKey=key;this.state=state;this.actor=actor;}
 opaque(image,x,y,revision=0){if(!image||x<0||y<0||x>=image.width||y>=image.height)return false;let cached=this.alpha.get(image);if(!cached||cached.revision!==revision){cached={revision,pixels:image.getContext('2d',{willReadFrequently:true}).getImageData(0,0,image.width,image.height).data};this.alpha.set(image,cached);}return cached.pixels[(Math.floor(y)*image.width+Math.floor(x))*4+3]>20;}
 point(point){const r=this.renderer;return r.perspectiveActive?r.perspective.project(point):r.project(point.x,point.y,point.z);}
 candidates(){
  if(this.entries)return this.entries;const s=this.state,r=this.renderer,a=this.actor,world=r.landClient.world,p=a.worldPosition??r.crewPosition(a,s.ships.find(s=>s.id===a.activeShipId),1);if(!p)return [];
  const entries=[...s.npcs.map(n=>({...n,kind:'npc'})),...s.monsters.map(m=>({...m,kind:'creature',point:{x:m.x,y:m.y,z:m.z}})),...s.crew.filter(c=>!c.npc&&c.id!==a.id&&!c.dead).map(c=>({...c,kind:'player',point:c.worldPosition??r.crewPosition(c,s.ships.find(s=>s.id===c.activeShipId),1)})),...s.objects.map(o=>({...o,objectKind:o.kind,kind:'object'})),...s.loot.map(o=>({...o,kind:'container',point:o.position,location:{kind:'world',objectId:o.id}})),...(s.worldItems??[]).filter(o=>o.visible!==false&&o.count>0).map(o=>({...o,kind:'item',uid:o.uid,point:{...o.position,z:o.position.z+(o.visualElevation??0)},movable:true,location:{kind:'world',objectId:o.id,parent:'inventory'},revision:o.revision}))];
  if(world){for(let x=Math.floor((p.x-32)/32);x<=Math.floor((p.x+32)/32);x++)for(let y=Math.floor((p.y-32)/32);y<=Math.floor((p.y+32)/32);y++){for(const raw of world.geometry.get(x+':'+y)?.doors??[]){const d=world.geometry.door(raw[0])??raw;entries.push({id:d[0],kind:'object',objectKind:'door',name:'Door',point:{x:d[1],y:d[2],z:d[3]}});}for(const v of world.geometry.passages.get(x+':'+y)??[])entries.push({id:v[0],kind:'object',objectKind:v[9],name:v[9]==='rope'?'Rope spot':v[9]==='ladder'?'Ladder':'Passage',point:{x:v[1],y:v[2],z:v[3]}});}}
  const ship=s.ships.find(s=>s.id===a.activeShipId);if(ship&&!a.terrainSupport)for(const o of shipObjects(ship))if(o.kind!=='decoration')entries.push({...o,id:o.id,kind:'station',name:o.label??o.kind,point:{...localToWorld(ship,o),z:(o.z??.85)+(ship.heave??0)}});
  return this.entries=entries.filter(o=>o.point&&Math.abs((o.position?.z??o.point.z)-p.z)<1.1&&Math.hypot(o.point.x-p.x,o.point.y-p.y)<48&&floorIsVisible(r.floorVisibility,o.source?.floor??floorAtHeight(o.point.z)));
 }
 ownsBlock(e,id){return id===e.id||id?.startsWith('item:'+e.id+':')||e.kind==='item'&&e.source&&id==='prop:'+Math.floor(e.point.x)+':'+Math.floor(e.point.y)+':'+e.source.floor+':'+e.type;}
 nativeHit(e,raycaster){
  const rendered=this.visuals?.meshes?.get(e.id);if(rendered){rendered.updateMatrixWorld();const hit=raycaster.intersectObject(rendered,false)[0];if(!hit)return false;if(rendered.isSprite&&hit.uv){const image=this.visuals.images.get(e.art);if(image&&!this.opaque(image,hit.uv.x*image.width,(1-hit.uv.y)*image.height))return false;}return hit.point;}
  const scenery=this.renderer.perspective?.coast?.world?.scenery;if(!e.nativeSource||!scenery?.index)return null;
  if(this.modelIndex!==scenery.index){this.modelIndex=scenery.index;this.models=new Map(scenery.index.models.flatMap((m,i)=>m.variant===undefined?[[m.id,i]]:[]));}const index=this.models.get(e.type),model=scenery.index.models[index];if(!model)return null;
  const b=model.bounds,box=new THREE.Box3(new THREE.Vector3(e.point.x-.5+b[0],e.point.z+b[1]-.1,-e.point.y-.5+b[2]),new THREE.Vector3(e.point.x-.5+b[3],e.point.z+b[4]+.5,-e.point.y-.5+b[5]));if(!raycaster.ray.intersectsBox(box))return false;
  const geometry=scenery.geometries.get(index)?.geometry,material=scenery.pages.get(model.page)?.material;if(!geometry||!material)return false;
  const o=scenery.index.origin,x=Math.floor(e.point.x)-o.x,y=o.y-Math.floor(e.point.y)-1,key=Math.floor(x/64)*64+':'+Math.floor(y/64)*64,placement=scenery.sectors.get(key)?.items?.find(p=>p.x===x&&p.y===y&&p.z===e.source?.floor&&p.model===index&&p.elevation===(e.visualElevation??0)*16);
  this.proxyMesh??=new THREE.Mesh();this.proxyMesh.geometry=geometry;this.proxyMesh.material=material;this.proxyMesh.position.set(e.point.x-.5,placement?scenery.placementHeight(placement):e.point.z,-e.point.y-.5);this.proxyMesh.updateMatrixWorld();return raycaster.intersectObject(this.proxyMesh,false)[0]?.point??false;
 }
 cameraRay(world,start,end){
  const r=this.renderer,cut=r.perspectiveActive&&r.floorVisibility?.localCutaway&&r.perspective.occlusion;
  if(!cut)return world?.ray(start,end,{maxHeight:this.cutHeight});
  return world?.ray(start,end,{ignoreHit:(p,floor)=>cut.contains({x:p.x,y:p.z,z:-p.y},floor)});
 }
 surfaceAt(x,y){
  const r=this.renderer,w=r.landClient.world,a=this.actor;if(!a.terrainSupport&&a.activeShipId){const ship=(r.viewShips??this.state.ships).find(s=>s.id===a.activeShipId);if(!ship)return null;const z=deckElevation(a.local,ship)+(ship.heave??0),zero=r.unproject(x,y),point=r.perspectiveActive?r.perspective.deckPoint(x,y,z):{x:zero.x+z*.5,y:zero.y-z*.5,z};if(!point)return null;const local={...worldToLocal(ship,point),z:z-(ship.heave??0)};if(deckContains(local,ship))return {...point,z,shipLocal:local};}const low=landFloorHeight(r.floorVisibility?.last??a.groundSurface?.floor??7)-2;let start,end,point;
  if(r.perspectiveActive){const ray=r.perspective.ray(x,y).ray;start={x:ray.origin.x,y:-ray.origin.z,z:ray.origin.y};const length=ray.direction.y<-.001?Math.min(48,Math.max(0,(low-start.z)/ray.direction.y)):48;end={x:start.x+ray.direction.x*length,y:start.y-ray.direction.z*length,z:start.z+ray.direction.y*length};}
  else{const zero=r.unproject(x,y),top=Number.isFinite(this.cutHeight)?(a.worldPosition?.z??0)+2:landFloorHeight(r.floorVisibility?.first??0)+2;start={x:zero.x+top*.5,y:zero.y-top*.5,z:top};end={x:zero.x+low*.5,y:zero.y-low*.5,z:low};}
  const hit=this.cameraRay(w,start,end);if(hit?.kind==='floor')return {...hit.point,surfaceId:hit.id};
  const z=a.terrainSupport?(a.worldPosition?.z??0):0,t=(z-start.z)/(end.z-start.z);if(!Number.isFinite(t)||t<0||t>1)return null;return {x:start.x+(end.x-start.x)*t,y:start.y+(end.y-start.y)*t,z};
 }
 creatureSprite(entry){
  const frame=this.appearance.native.latest?.get(entry.id)??this.appearance.sprites?.latest?.get(entry.id);
  if(frame)return frame;
  return {...this.appearance.raster,image:this.appearance.p45Images?.get(entry.id),revision:this.appearance.entries?.get(entry.id)?.pixelBounds};
 }
 nearSprite(entry,x,y,padding=ATTACK_PADDING){
  const {image,x:ax,y:ay,revision}=this.creatureSprite(entry);
  if(!image)return null;
  const p=this.point(entry.point),scale=this.spriteScale(entry.point);
  if(!(scale>0))return null;
  const sx=(x-p.x)/scale+ax,sy=(y-p.y)/scale+ay,radius=padding/scale;
  if(sx < -radius||sy < -radius||sx > image.width+radius||sy > image.height+radius)return null;
  if(!padding)return this.opaque(image,sx,sy,revision)?{x,y,distance:0}:null;
  let best=null;
  for(let py=Math.max(0,Math.ceil(sy-radius)-1);py<=Math.min(image.height-1,Math.floor(sy+radius));py++){
   for(let px=Math.max(0,Math.ceil(sx-radius)-1);px<=Math.min(image.width-1,Math.floor(sx+radius));px++){
    if(!this.opaque(image,px,py,revision))continue;
    const dx=clamp(sx,px,px+1)-sx,dy=clamp(sy,py,py+1)-sy,distance=Math.hypot(dx,dy)*scale;
    if(distance<=padding&&(!best||distance<best.distance)){
     best={distance,x:p.x+(clamp(sx,px+.001,px+.999)-ax)*scale,y:p.y+(clamp(sy,py+.001,py+.999)-ay)*scale};
    }
   }
  }
  return best;
 }
 spriteScale(point){
  const r=this.renderer;
  if(!r.perspectiveActive)return r.unit*r.camera.zoom/32;
  // Native creature billboards use 32 sprite pixels per world unit, facing the camera.
  const view=r.perspective,right=view.camera.matrixWorld.elements;
  const left=view.project(point),next=view.project({x:point.x+right[0],y:point.y-right[2],z:point.z+right[1]});
  return Math.hypot(next.x-left.x,next.y-left.y)/32;
 }
 assistedCreature(x,y){
  const near=[];
  for(const entry of this.candidates()){
   if(entry.kind!=='creature'||entry.hp<=0)continue;
   if(this.renderer.perspectiveActive&&!this.renderer.perspective.crews.get(entry.id)?.visible)continue;
   if(this.renderer.perspectiveActive&&this.appearance.creatureModels?.instances.has(entry.id)){
    const at=this.renderer.crewAnchors.get(entry.id)?.world??entry.point;
    for(const distance of [3,ATTACK_PADDING]){
     let found=false;
     for(let i=0;i<8;i++){
      const angle=i*Math.PI/4,sx=x+Math.cos(angle)*distance,sy=y+Math.sin(angle)*distance;
      if(this.appearance.creatureModels.hit(entry.id,this.renderer.perspective.ray(sx,sy),at)){
       near.push({x:sx,y:sy,distance,entry});found=true;break;
      }
     }
     if(found)break;
    }
    continue;
   }
   const sample=this.nearSprite(entry,x,y);
   if(sample)near.push({...sample,entry});
  }
  near.sort((a,b)=>a.distance-b.distance||a.entry.id.localeCompare(b.entry.id));
  for(const sample of near){
   // Resolve at the actual body pixel so walls, other creatures and stacked objects still win.
   if(this.exactHit(sample.x,sample.y)?.id===sample.entry.id)return sample.entry;
  }
  return null;
 }
 exactHit(x,y){
  const r=this.renderer,entries=this.candidates(),world=r.landClient.world;let hit=null;
  if(r.perspectiveActive){
   const raycaster=r.perspective.ray(x,y),ray=raycaster.ray,origin={x:ray.origin.x,y:-ray.origin.z,z:ray.origin.y},candidates=[];
   for(const e of entries){
    if(e.type==='ocean-tiger-shark'){
     const c=this.state.creatures.find(c=>c.id===e.id),end={x:origin.x+ray.direction.x*80,y:origin.y-ray.direction.z*80,z:origin.z+ray.direction.y*80};
     const t=c?marineBodyHit(origin,end,c):null;
     if(t!==null)candidates.push({e,at:{x:origin.x+(end.x-origin.x)*t,y:origin.y+(end.y-origin.y)*t,z:origin.z+(end.z-origin.z)*t},distance:t*80});
     continue;
    }
    if(e.kind==='creature'&&this.appearance?.creatureModels?.instances.has(e.id)){
     if(!r.perspective.crews.get(e.id)?.visible)continue;
     const point=this.appearance.creatureModels.hit(e.id,raycaster,r.crewAnchors.get(e.id)?.world??e.point);
     if(point)candidates.push({e,at:{x:point.x,y:-point.z,z:point.y},distance:point.distanceTo(ray.origin)});
     continue;
    }
    if(e.kind==='creature'&&this.appearance?.native.latest?.has(e.id)){
     if(!r.perspective.crews.get(e.id)?.visible||!this.nearSprite(e,x,y,0))continue;
     const foot=new THREE.Vector3(e.point.x,e.point.z,-e.point.y);
     const plane=new THREE.Plane().setFromNormalAndCoplanarPoint(r.perspective.camera.getWorldDirection(new THREE.Vector3()),foot);
     const at=ray.intersectPlane(plane,new THREE.Vector3());
     if(at)candidates.push({e,at:{x:at.x,y:-at.z,z:at.y},distance:at.distanceTo(ray.origin)});
     continue;
    }
    if(e.kind==='item'){const at=this.nativeHit(e,raycaster);if(at!==null){if(at)candidates.push({e,at:{x:at.x,y:-at.z,z:at.y},distance:at.distanceTo(ray.origin)});continue;}}const p=e.point,actor=['creature','npc','player'].includes(e.kind),height=actor?1.7:.7,box=new THREE.Box3(new THREE.Vector3(p.x-.35,p.z,-p.y-.35),new THREE.Vector3(p.x+.35,p.z+height,-p.y+.35)),at=ray.intersectBox(box,new THREE.Vector3());if(at)candidates.push({e,at:{x:at.x,y:-at.z,z:at.y},distance:at.distanceTo(ray.origin)});}
   const obstruction=candidates.length?r.perspective.pick(x,y):null,obstructionDistance=obstruction?.point?Math.hypot(obstruction.point.x-origin.x,obstruction.point.y-origin.y,obstruction.point.z-origin.z):Infinity;
   for(const c of candidates.sort((a,b)=>a.distance-b.distance||(b.e.source?.stack??0)-(a.e.source?.stack??0))){const block=this.cameraRay(world,origin,c.at);if(block&&block.t<.985&&!this.ownsBlock(c.e,block.id))continue;if(c.distance>obstructionDistance+.5&&obstruction?.type!=='crew'&&obstruction?.type!=='character')continue;hit=c.e;break;}
  }else{
   const u=r.unit*r.camera.zoom,scale=u/32,matches=[];
   for(const e of entries){let p=this.point(e.point);const body=['creature','npc','player'].includes(e.kind);let image,ax,ay,revision;
    if(body){const frame=this.creatureSprite(e);image=frame.image;ax=frame.x;ay=frame.y;revision=frame.revision;}
    else if(e.art){image=this.visuals.images.get(e.art);const pose=itemSpritePose(e,image,this.appearance?.native?.sprites?.dat?.items,r.nativeCoastView?.manifest?.nativeFloorScale,r.nativeCoastView?.manifest?.nativeElevationCap);if(!pose)continue;ax=pose.x;ay=pose.y;p=this.point(pose.point);const left=p.x-ax*scale,top=p.y-ay*scale;if(x<left||x>=left+pose.width*scale||y<top||y>=top+pose.height*scale)continue;this.visuals.prepare(e.art);image=this.visuals.images.get(e.art);if(!image)continue;}
    let marineHit=false;
    if(e.type==='ocean-tiger-shark'){
     const c=this.state.creatures.find(c=>c.id===e.id),zero=r.unproject(x,y);
     marineHit=Boolean(c&&marineBodyHit({x:zero.x+4,y:zero.y-4,z:8},{x:zero.x-4,y:zero.y+4,z:-8},c)!==null);
    }
    if(body&&!image&&!marineHit)continue;
    const inside=marineHit|| (image?this.opaque(image,(x-p.x)/scale+ax,(y-p.y)/scale+ay,revision):Math.abs(x-p.x)<u*.45&&y>p.y-u*(body?1.8:.9)&&y<p.y+u*.2);
    if(!inside)continue;const zero=r.unproject(x,y),top=(this.actor.worldPosition?.z??e.point.z)+4,origin={x:zero.x+top*.5,y:zero.y-top*.5,z:top},target={...e.point,z:e.point.z+(body?.8:.35)},block=world?.ray(origin,target,{maxHeight:this.cutHeight});if(block&&block.t<.985&&!this.ownsBlock(e,block.id))continue;
    matches.push({e,floor:e.source?.floor??floorAtHeight(e.point.z),nativeOrder:nativeEntityOrder(e.point,r.nativeCoastView?.manifest,{creature:body,flags:this.appearance?.native?.sprites?.dat?.items?.get(e.art)?.flags??0,width:this.appearance?.native?.sprites?.dat?.items?.get(e.art)?.width??1,height:this.appearance?.native?.sprites?.dat?.items?.get(e.art)?.height??1,stack:e.source?.stack??0}),depth:r.project(e.point.x,e.point.y).y+(body?3:1)+(e.source?.stack??0)*.001});
   }applyNativeRedraw([...matches,...(r.nativeFloorItems??[]),...(r.nativeRedraws??[])]);hit=matches.sort((a,b)=>compareFloorDraws(b,a)).find(candidate=>!(r.nativeFloorItems??[]).some(layer=>compareFloorDraws(layer,candidate)>0&&layer.covers?.(x,y)))?.e??null;
  }
  return hit;
 }
 openHoleAt(x,y){
  const r=this.renderer,actor=this.actor;
  for(const row of this.state?.mechanisms?.passages??[]){
   if(!actor?.terrainSupport||row[4]!==actor.groundSurface?.floor||row[9]!=='descend')continue;
   const z=row[3],flat=r.perspectiveActive?null:r.unproject(x,y);
   const point=flat?{x:flat.x+z*.5,y:flat.y-z*.5,z}:r.perspective.deckPoint(x,y,z);
   if(!point||Math.floor(point.x)!==Math.floor(row[1])||Math.floor(point.y)!==Math.floor(row[2]))continue;
   const front=this.surfaceAt(x,y);
   if(front&&front.z>z+.08)continue;
   return {id:row[0],kind:'object',objectKind:'descend',name:'Open hole',point:{x:row[1],y:row[2],z}};
  }
  return null;
 }
 pick(x,y,assist=false){
  if(this.cache?.x===x&&this.cache.y===y&&this.cache.assist===assist)return this.cache.hit;
  const start=performance.now();
  let hit=this.exactHit(x,y);
  if(!hit)hit=this.openHoleAt(x,y);
  if(!hit&&assist)hit=this.assistedCreature(x,y);
  if(!hit){const point=this.surfaceAt(x,y);if(point)hit={kind:'surface',point,location:{kind:'ground',point,...(point.shipLocal?{local:point.shipLocal}:{}),...(point.surfaceId?{surfaceId:point.surfaceId}:{}),...(point.shipLocal&&this.actor.activeShipId?{shipId:this.actor.activeShipId}:{})}};}
  this.cache={x,y,assist,hit};this.samples.push(performance.now()-start);if(this.samples.length>600)this.samples.shift();return hit;
 }
}
