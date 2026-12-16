import {CombatFrames,hitPresentation} from './combat-feedback.mjs';
import {WorldLightView} from './world-light-view.mjs';
import {bindCameraOcclusion} from '../../fishing/src/camera-occlusion.mjs';
import {bindLandCutaway} from '../../naval/src/land-scene.mjs';
import {ItemGeometry} from './item-geometry.mjs';
import {itemSpritePose} from './item-sprites.mjs';
import {screenBoundsVisible} from '../../naval/src/render-visibility.mjs';
import {pixelContext} from '../../naval/src/pixel-canvas.mjs';
import {fogAmount} from '../../fishing/src/render-distance.mjs';
import {floorAtHeight} from '../../naval/src/land-surfaces.mjs';
import {floorIsVisible} from '../../naval/src/floor-visibility.mjs';
import {nativeEntityOrder} from '../../naval/src/native-draw-order.mjs';
import * as THREE from '../../naval/vendor/three/three.module.min.js';

/** Bounded native ground-item views and surfaces follow the authoritative mechanism state. */
export class WorldVisuals{
 constructor(renderer,painter,{onError=()=>{}}={}){this.renderer=renderer;renderer.crewAnchors=new Map();this.painter=painter;this.onError=onError;this.images=new Map();this.pending=new Set();this.meshes=new Map();this.hits=new Map();this.lastHit=0;this.combatFrames=new CombatFrames(painter.native);this.lighting=new WorldLightView(renderer);renderer.worldLights=this.lighting;this.lighting.itemMeshes=this.meshes;renderer.prepareWorldItems=(state,view)=>{this.updateItems(state,view);return this.pending.size===0;};renderer.drawTraversalEntities=frame=>{
   if(!renderer.perspectiveActive){
    renderer.crewAnchors.clear();
    for(const {crew,world,placement,bodyVisible} of frame.visibleCrew){
     if(bodyVisible)renderer.crewAnchors.set(crew.id,{world,foot:placement.point,scale:frame.u/32});
    }
   }
   this.lighting.p45(frame);this.drawP45(frame);};}
 list(state){const a=state.crew.find(a=>a.id===this.renderer.selected),p=a?.worldPosition;if(!p)return [];return [...state.objects.filter(o=>o.art),...(state.worldItems??[]).filter(o=>o.art&&!o.renderStatic&&o.count>0).map(o=>({...o,point:{...o.position,z:o.position.z+(o.visualElevation??0)}})),...state.loot.filter(o=>o.art).map(o=>({...o,point:o.position})),...(state.fields??[]).map(f=>({...f,point:f})),...(state.mechanisms.visuals??[])].filter(o=>o.art&&floorIsVisible(this.renderer.floorVisibility,o.source?.floor??floorAtHeight(o.point.z))&&!(this.renderer.floorVisibility?.floor<=7&&(o.source?.floor??floorAtHeight(o.point.z))>7&&this.renderer.landClient?.world?.coveredOcean?.(o.point))&&Math.hypot(p.x-o.point.x,p.y-o.point.y)<48).sort((a,b)=>Math.hypot(p.x-a.point.x,p.y-a.point.y)-Math.hypot(p.x-b.point.x,p.y-b.point.y)).slice(0,320);}
 prepare(art){const phase=Math.floor(performance.now()/500)%(this.painter.native.sprites.dat?.items.get(art)?.phases??1);this.imagePhases??=new Map();if(this.images.has(art)&&this.imagePhases.get(art)===phase||this.pending.has(art))return;this.pending.add(art);void this.painter.native.ready.then(()=>this.painter.native.sprites.item(art,{phase})).then(pixels=>{if(this.disposed)return;const canvas=document.createElement('canvas');canvas.width=pixels.width;canvas.height=pixels.height;pixelContext(canvas).putImageData(pixels,0,0);this.images.set(art,canvas);this.imagePhases.set(art,phase);}).catch(this.onError).finally(()=>this.pending.delete(art));}
 drawP45({state,items,u}){const r=this.renderer,types=this.painter.native.sprites.dat?.items,scale=u/32;for(const o of this.list(state)){const floor=o.source?.floor??floorAtHeight(o.point.z);if(!floorIsVisible(r.floorVisibility,floor))continue;const pose=itemSpritePose(o,this.images.get(o.art),types,r.nativeCoastView?.manifest?.nativeFloorScale,r.nativeCoastView?.manifest?.nativeElevationCap);if(!pose)continue;const p=r.project(pose.point.x,pose.point.y,pose.point.z),x=p.x-pose.x*scale,y=p.y-pose.y*scale,w=pose.width*scale,h=pose.height*scale;if(!screenBoundsVisible(r,x,y,x+w,y+h))continue;this.prepare(o.art);const image=this.images.get(o.art);if(!image)continue;items.push({floor,nativeOrder:nativeEntityOrder(o.point,r.nativeCoastView?.manifest,{creature:false,flags:types?.get(o.art)?.flags??0,width:types?.get(o.art)?.width??1,height:types?.get(o.art)?.height??1,stack:o.source?.stack??0}),depth:r.project(o.point.x,o.point.y).y+1,draw:()=>r.ctx.drawImage(image,x,y,w,h)});}}
 releaseView(){
  this.renderer.worldLights?.release();const {meshes,textures,bridge}=this,pending=this.view?.programs?.pending;
  bridge?.removeFromParent();for(const mesh of meshes.values())mesh.removeFromParent();
  const release=()=>{for(const mesh of meshes.values()){if(!mesh.userData.nativeItem)mesh.material.dispose();}for(const texture of textures?.values()??[])texture.dispose();bridge?.geometry.dispose();bridge?.material.dispose();};
  this.bridge=null;this.meshes=new Map();if(this.renderer.worldLights)this.renderer.worldLights.itemMeshes=this.meshes;this.textures=new Map();this.bridgeKey=null;
  // compileAsync polls these material programs even after their objects leave the scene.
  if(pending)void pending.then(release);else release();
 }
 feedback(state,now){const r=this.renderer;if(r.overview)return;const point=r.crewAnchors.get(r.selected)?.world??state.crew.find(a=>a.id===r.selected)?.worldPosition;
  for(const event of state.events??[])if(event.id>this.lastHit){this.lastHit=event.id;if(!['rpg-hit','rpg-projectile','rpg-effect'].includes(event.type)||state.time-event.time>=1||this.hits.size>=32)continue;
   const label=document.createElement('span'),number=document.createElement('span'),impact=document.createElement('canvas'),style=hitPresentation(event);
   label.className='rpg-combat-feedback';number.className='rpg-damage';number.textContent=style.text;number.style.color=style.color;
   const mana=document.createElement('span');mana.className='rpg-damage';if(event.mana){mana.textContent=String(event.mana);mana.style.color='#0000ff';}label.append(impact);
   const startedAt=now-Math.max(0,state.time-event.time)*1000;
   const view={event,label,impact,startedAt,frames:[],phase:-1};r.canvas.parentElement.append(label);this.hits.set(event.id,view);
   if(number.textContent||mana.textContent){
    const values=document.createElement('span');values.className='rpg-hit-values';values.append(number,mana);label.append(values);
    number.style.bottom='12px';mana.style.bottom=number.textContent?'24px':'12px';
    const rise=values.animate([{transform:'translateY(0px)'},{transform:'translateY(-48px)'}],{duration:1000,easing:'linear',fill:'both'});
    rise.startTime=startedAt;
   }
   void this.combatFrames.prepare(event).then(frames=>{view.frames=frames;}).catch(this.onError);}
  for(const [id,view]of this.hits){const {event,label,impact,frames}=view,age=(now-view.startedAt)/1000,shot=event.type==='rpg-projectile',duration=shot?Math.max(.12,.14*Math.sqrt(Math.hypot(event.x-event.origin.x,event.y-event.origin.y))):1;if(age>=duration||age<0){label.remove();this.hits.delete(id);continue;}const progress=age/duration,p=shot?{x:event.origin.x+(event.x-event.origin.x)*progress,y:event.origin.y+(event.y-event.origin.y)*progress,z:event.origin.z+(event.z-event.origin.z)*progress+.5}:{x:event.x,y:event.y,z:event.z+.55};
   const phase=Math.floor(age/.075);impact.hidden=!frames.length||!shot&&phase>=frames.length;
   if(!impact.hidden&&phase!==view.phase){const frame=frames[phase%frames.length];impact.width=frame.width;impact.height=frame.height;impact.getContext('2d').drawImage(frame,0,0);view.phase=phase;}
   const screen=r.perspectiveActive?r.perspective.project(p):r.project(p.x,p.y,p.z);const camera=r.perspectiveActive?r.perspective.camera.position:null,opacity=camera?1-fogAmount(Math.hypot(p.x-camera.x,p.y+camera.z),r.perspective.scene.fog.near,r.perspective.scene.fog.far):1;label.hidden=opacity<=0||!point||Math.abs(point.z-event.z)>1.2||Boolean(r.landClient.world?.ray({...point,z:point.z+.8},p));label.style.left=screen.x+'px';label.style.top=screen.y+'px';label.style.opacity=String(Math.min(1,6*(1-progress))*opacity);}
 }
 update(state,now=performance.now(),dt){
  this.applyItems(state);
  if(!this.renderer.overview){
   const view=this.renderer.perspective;if(view!==this.view){this.releaseView();this.view=view;}
   if(!view?.programs?.pending&&!this.renderer.perspectiveLifecycle?.standby)this.updateItems(state,view);
  }
  if(dt!==undefined)this.renderer.frame(now,dt);
  if(this.renderer.overview){
   for(const {label}of this.hits.values())label.remove();this.hits.clear();
   for(const event of state.events??[])this.lastHit=Math.max(this.lastHit,event.id);
   return;
  }
  this.feedback(state,now);
 }
 updateItems(state,view){const list=this.list(state),activeArt=new Set(list.map(o=>o.art));for(const id of this.images.keys())if(!activeArt.has(id)&&this.images.size>320)this.images.delete(id);if(!view)return;
  const ids=new Set();for(const o of list){if(o.kind==='bridge'||o.kind==='hole'||o.render3DStatic)continue;ids.add(o.id);this.prepare(o.art);const image=this.images.get(o.art);if(!image)continue;let texture=this.textures.get(o.art);if(!texture){texture=new THREE.CanvasTexture(image);texture.magFilter=texture.minFilter=THREE.NearestFilter;texture.colorSpace=THREE.SRGBColorSpace;this.textures.set(o.art,texture);}else if(texture.image!==image){texture.image=image;texture.needsUpdate=true;}let mesh=this.meshes.get(o.id);
   const scenery=view.coast?.world?.scenery,modelIndex=scenery?.index?.models.findIndex(m=>m.id===o.type);if(o.nativeSource&&modelIndex>=0){const model=scenery.index.models[modelIndex];scenery.pinnedModels??=new Set();scenery.pinnedPages??=new Set();scenery.pinnedModels.add(modelIndex);scenery.pinnedPages.add(scenery.renderPage(model));const {geometry,material}=scenery.ensureModel(modelIndex,scenery.pinnedModels,scenery.pinnedPages);if(geometry&&material){if(mesh&&!mesh.userData.nativeItem){mesh.removeFromParent();if(!mesh.userData.nativeItem)mesh.material.dispose();mesh=null;}if(!mesh){mesh=new THREE.Mesh(geometry,material);mesh.userData.nativeItem=true;this.meshes.set(o.id,mesh);view.scene.add(mesh);}mesh.geometry=geometry;mesh.material=material;if(view.landScene)bindLandCutaway(material,view.landScene.uniform,{clipCeiling:true});if(view.occlusion)bindCameraOcclusion(material,view.occlusion.uniforms);mesh.position.set(o.point.x-.5,o.point.z,-o.point.y-.5);mesh.scale.set(1,1,1);continue;}if(mesh?.userData.nativeItem){mesh.position.set(o.point.x-.5,o.point.z,-o.point.y-.5);mesh.scale.set(1,1,1);continue;}}if(!mesh){mesh=new THREE.Sprite(new THREE.SpriteMaterial({map:texture,alphaTest:.1,depthTest:true,depthWrite:true}));mesh.center.set(.5,0);this.meshes.set(o.id,mesh);view.scene.add(mesh);}mesh.position.set(o.point.x,o.point.z+.02,-o.point.y);mesh.scale.set(image.width/32,image.height/32,1);}
  for(const [id,mesh]of this.meshes)if(!ids.has(id)){mesh.removeFromParent();if(!mesh.userData.nativeItem)mesh.material.dispose();this.meshes.delete(id);}for(const [art,texture]of this.textures)if(!activeArt.has(art)){texture.dispose();this.textures.delete(art);}
  const key=state.mechanisms.revision;if(key!==this.bridgeKey){this.bridgeKey=key;this.bridge?.removeFromParent();this.bridge?.geometry.dispose();this.bridge?.material.dispose();const positions=[];for(const {r}of state.mechanisms.surfaces){const z=r[4]+.002;for(const [x,y]of [[r[0],r[1]],[r[0]+r[2],r[1]],[r[0],r[1]+r[3]],[r[0]+r[2],r[1]],[r[0]+r[2],r[1]+r[3]],[r[0],r[1]+r[3]]])positions.push(x,z,-y);}const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));geometry.computeVertexNormals();this.bridge=new THREE.Mesh(geometry,new THREE.MeshLambertMaterial({color:0x8c8778,side:THREE.DoubleSide}));view.scene.add(this.bridge);}
 }
 applyItems(state){const world=this.renderer.landClient.world;if(world&&state.itemGeometry){if(this.itemWorld!==world){this.itemWorld=world;this.itemOverlay=new ItemGeometry(world.geometry);world.geometry=this.itemOverlay.geometry;this.itemOverlayKey=null;}const key=state.itemGeometry.revision+':'+(state.itemGeometry.interest??'')+':'+state.itemGeometry.suppressed.join('|');if(key!==this.itemOverlayKey){this.itemOverlayKey=key;this.itemOverlay.apply(state.itemGeometry);}}const scenery=this.renderer.perspective?.coast?.world?.scenery;if(scenery){const hidden=[...(state.itemMasks?.scenery??(state.worldItems??[]).filter(i=>i.hiddenScenery).map(i=>i.hiddenScenery))],key=hidden.sort().join('|');if(key!==this.sceneryItemsKey||scenery!==this.itemScenery){this.sceneryItemsKey=key;this.itemScenery=scenery;scenery.hiddenItems=new Set(hidden);}scenery.pinnedModels=new Set();scenery.pinnedPages=new Set();}}
 dispose(){this.disposed=true;this.lighting.field.surface?.remove();this.releaseView();for(const {label}of this.hits.values())label.remove();this.hits.clear();this.images.clear();this.renderer.crewAnchors=null;this.renderer.drawTraversalEntities=null;this.renderer.worldLights=null;this.renderer.prepareWorldItems=null;}
}
