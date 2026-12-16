import {HeldModelLibrary,syncHeldModels,updateHeldPose} from './held-models.mjs';
import {CreatureModels} from './creature-models.mjs';
import * as THREE from '../../naval/vendor/three/three.module.min.js';
import {HeroAppearancePainter} from '../../naval/src/hero-appearance.mjs';
import {OutfitModelLibrary} from '../../naval/src/outfit-models.mjs';
import {OutfitSpritePainter} from '../../naval/src/outfit-sprites.mjs';
import {recordActorProjection} from '../../naval/src/actor-projection.mjs';
import {watchModelEdits} from '../../naval/src/model-edit-watch.mjs';

const nativeActor=a=>a.nativeLooktype||a.nativeItem;

export function openWorldSpritePainters(native=new OutfitSpritePainter({mapAttributes:true})){
 const outfits=new OutfitSpritePainter({sprites:native.sprites});
 native.ready=outfits.ready=native.sprites.open();
 return {native,outfits};
}

/** Authored human rigs and animated native creatures share world depth and feet. */
export class WorldAppearances extends HeroAppearancePainter{
 constructor(library,{native,outfits},heldModels=new HeldModelLibrary()){
  super(library,{sprites:outfits,deferRaster:true});this.heldModels=heldModels;this.native=native;this.nativeEntries=new Map();this.creatureModels=new CreatureModels();
  this.stopWorldEdits=watchModelEdits(['creatures','held'],async(family,revision)=>{
   if(family==='creatures'){
    await this.capturePrograms?.pending;
    if(this.disposed)return;
    this.creatureModels.dispose();this.creatureModels=new CreatureModels(undefined,revision);
   }else{
    const next=new HeldModelLibrary();await next.open();
    if(this.disposed)return;
    const old=this.heldModels;
    for(const key of ['definition','loadDefinitions','itemPixels'])next[key]=old[key];
    this.heldModels=next;old.retain([],this.capturePrograms?.pending);
   }
  });
 }
 beginFrame(crew,clock,generation,interpolatingFrom){
  if(this.generation!==generation)this.creatureModels.retain([]);
  this.creatureModels.retain(crew,clock,interpolatingFrom);
  this.heldModels.retain(crew,this.capturePrograms?.pending);super.beginFrame(crew.filter(a=>!nativeActor(a)),clock,generation);this.native.beginFrame(crew);
  const active=new Set(crew.map(a=>a.id));for(const id of this.nativeEntries.keys())if(!active.has(id))this.releaseNative(id);
 }
 prepareP45(crew,now){this.visibleActors=crew;super.prepareP45(crew.filter(a=>!nativeActor(a)),now);for(const a of crew.filter(nativeActor))void this.native.prepare(a,now).catch(error=>{this.error=error;});}
 draw(ctx,a,...args){return nativeActor(a)?this.native.draw(ctx,a,...args):super.draw(ctx,a,...args);}
 nativeEntry(a,frame){
  let e=this.nativeEntries.get(a.id);if(!e){const texture=new THREE.CanvasTexture(frame.image);texture.magFilter=texture.minFilter=THREE.NearestFilter;texture.colorSpace=THREE.SRGBColorSpace;const material=new THREE.MeshBasicMaterial({map:texture,transparent:true,alphaTest:.05,side:THREE.DoubleSide}),mesh=new THREE.Mesh(new THREE.PlaneGeometry(1,1),material);e={texture,mesh,sourceDepth:null};this.nativeEntries.set(a.id,e);}
  return e;
 }
 prepareCapturePrograms(view){
  this.capturePrograms=view.programs;
  const roots=[];
  try{
   for(const actor of (this.visibleActors??[]).slice(0,view.crewAtlas.maxTiles)){
    const frame=nativeActor(actor)&&this.native.latest?.get(actor.id);
    const instance=!nativeActor(actor)&&this.entry(actor,false,false)?.instance;
    if(instance&&!this.primedInstances?.has(instance)){
     instance.update(actor,this.clock??0);(this.primedInstances??=new WeakSet()).add(instance);
    }
    const root=nativeActor(actor)?(this.creatureModels.entry(actor,this.clock??0)?.mesh??(frame&&this.nativeEntry(actor,frame).mesh)):instance?.root;
    if(root&&!root.parent){roots.push(root);this.scene.add(root);}
   }
   return !roots.length||view.programs.ready(this.scene,view.camera,view.crewAtlas.target);
  }finally{for(const root of roots)root.removeFromParent();}
 }
 updatePose(instance,actor,clock){updateHeldPose(instance,actor,clock);}
 renderSprite(a,now,view){
  if(view?.programs)this.capturePrograms=view.programs;
  if(!nativeActor(a)){
   if(a.heldHands){
    const entry=this.entry(a,a.id===undefined,false);
    if(entry)syncHeldModels(entry,a,this.heldModels,this.clock??now);
   }
   return super.renderSprite(a,now,view);
  }
  const creature=view&&this.creatureModels.entry(a,this.clock??now);
  if(creature){
   this.releaseNative(a.id);
   const key=[creature.action.getClip().name,Math.floor(creature.action.time*this.raster.fps),a.facing,view.cameraKey].join(':');
   return this.captureNative(creature,key,view);
  }
  void this.native.prepare(a,now).catch(error=>{this.error=error;});const frame=this.native.latest?.get(a.id);if(!frame||!view)return null;
  const e=this.nativeEntry(a,frame);
  const key=frame.key+':'+view.cameraKey;if(e.key===key)return e;
  e.texture.image=frame.image;e.texture.needsUpdate=true;e.mesh.scale.set(frame.image.width/32,frame.image.height/32,1);e.mesh.quaternion.copy(view.camera.quaternion);
  e.mesh.position.set((frame.image.width/2-frame.x)/32,(frame.y-frame.image.height/2)/32,0).applyQuaternion(e.mesh.quaternion);
  return this.captureNative(e,key,view);
 }
 captureNative(e,key,view){
  if(e.key===key)return e;
  this.scene.add(e.mesh);
  if(view.programs&&!view.programs.ready(this.scene,view.camera,view.target)){e.mesh.removeFromParent();return null;}
  const renderer=view.renderer,target=renderer.getRenderTarget(),clear=renderer.getClearColor(new THREE.Color()),alpha=renderer.getClearAlpha();
  try{if(view.region){const r=view.region;view.target.viewport.set(r.x,r.y,r.width,r.height);view.target.scissor.copy(view.target.viewport);view.target.scissorTest=true;}renderer.setClearColor(0,0);renderer.setRenderTarget(view.target);renderer.clear();renderer.render(this.scene,view.camera);view.programs?.rendered(this.scene,view.target);view.changed?.(view.region);e.key=key;e.sourceDepth=view.sourceDepth;recordActorProjection(e,view);return e;}
  finally{e.mesh.removeFromParent();renderer.setRenderTarget(target);renderer.setClearColor(clear,alpha);}
 }
 releaseNative(id){const e=this.nativeEntries.get(id);if(e){e.texture.dispose();e.mesh.material.dispose();e.mesh.geometry.dispose();this.nativeEntries.delete(id);}}
 dispose(){this.stopWorldEdits();for(const id of this.nativeEntries.keys())this.releaseNative(id);this.creatureModels.dispose();this.heldModels.retain([],this.capturePrograms?.pending);this.native.dispose();super.dispose();}
}
export async function loadWorldAppearances(){
 const library=new OutfitModelLibrary(),sprites=openWorldSpritePainters(),heldModels=new HeldModelLibrary();
 const resources=await Promise.allSettled([library.prepare('corsair'),sprites.native.ready,heldModels.open()]);
 const failed=resources.find(result=>result.status==='rejected');
 if(failed){library.dispose();sprites.native.dispose();sprites.outfits.dispose();throw failed.reason;}
 const painter=new WorldAppearances(library,sprites,heldModels);
 try{await painter.prepare('outfit:128');return painter;}catch(error){painter.dispose();throw error;}
}
