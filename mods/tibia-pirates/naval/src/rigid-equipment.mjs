import {pixelContext} from './pixel-canvas.mjs';
import {tintedSurface} from './surface-tint.mjs';
import * as T from '../vendor/three/three.module.min.js';
import {pirateLoader} from './hero-models.mjs';
import {MORTAR} from './weapon-profile.mjs';
import {CrewReadback} from './crew-readback.mjs';

/** One baked mesh and paint set serves the P45 raster and perspective scene. */
export class RigidEquipment {
 constructor(renderer,{modelsOnly=false}={}){
  this.assets=new Map();this.instances=new Map();this.images=new Map();this.completedImages=new Map();this.ownerRequests=new Map();this.sequence=0;this.epoch=0;this.viewUsed=new Set();
  this.pending=new Map();this.wanted=new Set();this.retryAt=new Map();
  if(modelsOnly)return;
  this.ownsRenderer=!renderer;this.renderer=renderer??new T.WebGLRenderer({alpha:true,antialias:false,powerPreference:'low-power'});
  this.scene=new T.Scene();this.scene.add(new T.HemisphereLight(0xffffff,0x777777,2));const sun=new T.DirectionalLight(0xffffff,2);sun.position.set(-3,8,5);this.scene.add(sun);
  this.target=new T.WebGLRenderTarget(128,128,{minFilter:T.NearestFilter,magFilter:T.NearestFilter});this.target.texture.colorSpace=T.SRGBColorSpace;
  this.camera=new T.Camera();const k=.5;this.camera.projectionMatrix.set(k,-.5*k,0,0,0,.5*k,-k,-.5,-.02,-.04,-.02,0,0,0,0,1);this.camera.projectionMatrixInverse.copy(this.camera.projectionMatrix).invert();
  this.raw=new Uint8Array(128*128*4);this.pixels=new Uint8ClampedArray(this.raw.length);
 }
 beginFrame(){this.wanted.clear();}
 prepare(name){
  if(this.disposed)return;
  this.wanted.add(name);
  if(this.assets.has(name))return this.assets.get(name);
  if(this.pending.has(name))return this.pending.get(name);
  const work=this.loadModel(name).finally(()=>this.pending.delete(name));
  this.pending.set(name,work);return work;
 }
 async loadModel(name){
  const response=await fetch(new URL('../assets/mortar/'+name+'.glb',import.meta.url));
  if(!response.ok)throw Error('Unable to load '+name);
  const bytes=await response.arrayBuffer();
  if(!this.wanted.has(name)||this.disposed)return;
  const {scene}=await pirateLoader().parseAsync(bytes,'');
  if(!this.wanted.has(name)||this.disposed){this.releaseModel(scene);return;}
  scene.traverse(o=>{
   if(!o.isMesh)return;
   const material=o.material;o.material=new T.MeshLambertMaterial({map:material.map});material.dispose();o.frustumCulled=false;
  });
  this.assets.set(name,scene);return scene;
 }
 available(name){
  if(this.assets.has(name))return true;
  if(this.disposed)return false;
  this.wanted.add(name);
  if(!this.pending.has(name)&&performance.now()>=(this.retryAt.get(name)??0)){
   this.prepare(name).catch(error=>{
    if(!this.disposed){this.retryAt.set(name,performance.now()+5000);console.warn('Equipment model load failed',name,error);}
   });
  }
  return false;
 }
 releaseModel(root){
  const textures=new Set();
  root.traverse(o=>{if(o.isMesh){o.geometry.dispose();if(o.material.map)textures.add(o.material.map);o.material.dispose();}});
  for(const texture of textures){texture.dispose();texture.source.data?.close?.();}
 }
 instance(key,name){if(key.startsWith('view:'))this.viewUsed.add(key);let entry=this.instances.get(key);if(entry?.name!==name){entry?.root.removeFromParent();entry={name,root:this.assets.get(name).clone(true)};this.instances.set(key,entry);}return entry.root;}
 pose(root,heading,pitch){root.rotation.set(0,heading,0);const barrel=root.getObjectByName('BarrelPivot');if(barrel)barrel.rotation.z=pitch-MORTAR.restPitch;}
 imageKey(name,heading,pitch){return [name,heading.toFixed(2),pitch.toFixed(2)].join(':');}
 frameKey(id,key){return id===undefined?key:JSON.stringify([id,key]);}
 completeImage(key,image,owners,sequence,epoch){
  if(this.disposed)return;
  this.images.set(key,image);if(this.images.size>96)this.images.delete(this.images.keys().next().value);
  if(epoch!==this.epoch)return;
  for(const {id,name}of owners){const current=this.ownerRequests.get(id),previous=this.completedImages.get(id);if(current?.name===name&&(!previous||sequence>=previous.sequence))this.completedImages.set(id,{name,key,image,sequence});}
 }
 prepareP45(requests,{generation,clock,maxUpdates=4}={}){
  if(this.disposed)return;
  if(generation!==this.generation||clock<this.clock){this.epoch++;this.completedImages.clear();this.updateCursor=0;}
  this.generation=generation;this.clock=clock;this.frameImages=new Map();this.ownerRequests.clear();const poses=new Map();
  for(const request of requests){const key=this.imageKey(request.name,request.heading,request.pitch),id=request.id??key;
   if(!this.available(request.name))continue;
   if(!this.ownerRequests.has(id)&&this.ownerRequests.size>=64)break;
   const record={...request,id,key,frameKey:this.frameKey(request.id,key)};this.ownerRequests.set(id,record);if(!poses.has(key))poses.set(key,{request,owners:[]});poses.get(key).owners.push(record);
  }
  for(const id of this.completedImages.keys())if(!this.ownerRequests.has(id))this.completedImages.delete(id);
  this.readback?.drain();if(this.readback?.error)throw this.readback.error;
  const missing=new Map();let forceSync=false;
  for(const [key,pose]of poses){const image=this.images.get(key);if(image)this.completeImage(key,image,pose.owners,++this.sequence,this.epoch);
   else{missing.set(key,pose);if(pose.owners.some(r=>this.completedImages.get(r.id)?.name!==r.name))forceSync=true;}
  }
  const seeds=[],updates=[];
  for(const entry of missing)(entry[1].request.name==='pirate-heavy-mortar'||entry[1].owners.some(r=>this.completedImages.get(r.id)?.name!==r.name)?seeds:updates).push(entry);
  const selected=new Map(seeds),limit=Math.min(updates.length,Math.max(0,Math.floor(maxUpdates))),start=(this.updateCursor??0)%Math.max(1,updates.length);
  for(let i=0;i<limit;i++){const entry=updates[(start+i)%updates.length];selected.set(...entry);}
  this.deferredPoses=missing.size-selected.size;
  if(selected.size){
   this.readback??=new CrewReadback(this.renderer,128,{depthTexture:false,asynchronous:true});
   if(!this.readback.busy){
    this.readback.begin([...selected.keys()]);this.readback.forceSync=forceSync;
    for(const [key,{request:{name,heading,pitch},owners}]of selected)if(this.assets.has(name))this.raster(name,heading,pitch,{target:this.readback.target,region:this.readback.region(key),readback:this.readback},owners);
    this.readback.flush();
    this.updateCursor=start+limit;
   }else{
    // First appearances need a valid seed; ongoing poses retain their own completed image.
    for(const {request:{name,heading,pitch},owners}of selected.values())if(this.assets.has(name)&&owners.some(r=>this.completedImages.get(r.id)?.name!==name))this.raster(name,heading,pitch,null,owners);
   }
  }
  for(const {id,key,name,frameKey}of this.ownerRequests.values()){const image=this.images.get(key)??(this.completedImages.get(id)?.name===name?this.completedImages.get(id).image:null);if(image)this.frameImages.set(frameKey,image);}
 }
 raster(name,heading,pitch,surface=null,owners=[]){
   const key=this.imageKey(name,heading,pitch),sequence=++this.sequence,epoch=this.epoch,image=document.createElement('canvas');image.width=image.height=128;
   const write=raw=>{if(this.disposed)return;for(let row=0;row<128;row++)this.pixels.set(raw.subarray((127-row)*512,(128-row)*512),row*512);pixelContext(image).putImageData(new ImageData(this.pixels,128,128),0,0);this.completeImage(key,image,owners,sequence,epoch);};
   const root=this.instance('raster:'+name,name);root.position.set(0,0,0);root.scale.setScalar(1);this.pose(root,heading,pitch);this.scene.add(root);
   const r=this.renderer,previous=r.getRenderTarget(),color=r.getClearColor(new T.Color()),alpha=r.getClearAlpha(),target=surface?.target??this.target;
   try{
    if(surface){const {x,y,width,height}=surface.region;target.viewport.set(x,y,width,height);target.scissor.set(x,y,width,height);target.scissorTest=true;}
    r.setRenderTarget(target);r.setClearColor(0,0);r.clear();r.render(this.scene,this.camera);
    if(surface)surface.readback.enqueue(surface.region,write);else{r.readRenderTargetPixels(target,0,0,128,128,this.raw);write(this.raw);}
   }finally{root.removeFromParent();r.setRenderTarget(previous);r.setClearColor(color,alpha);}
   return image;
 }
 draw(ctx,name,heading,pitch,x,y,scale,opacity=1,id,tint=null){
  if(!this.renderer||!this.available(name))return false;
  const key=this.imageKey(name,heading,pitch),image=this.frameImages?.get(this.frameKey(id,key))??this.images.get(key)??this.raster(name,heading,pitch);
  ctx.save();ctx.globalAlpha*=opacity;ctx.imageSmoothingEnabled=false;ctx.drawImage(tint?tintedSurface(image,tint):image,x-64*scale,y-96*scale,128*scale,128*scale);ctx.restore();return true;
 }
 place(scene,key,name,point,heading,pitch,owner){
  if(!this.available(name))return null;const root=this.instance('view:'+key,name);root.position.set(point.x,point.z,-point.y);root.scale.setScalar(1);this.pose(root,heading,pitch);root.userData.owner=owner;root.traverse(o=>{if(o.isMesh)o.userData.owner=owner;});scene.add(root);return root;
 }
 pick(ray,point,heading,pitch){
  if(!this.assets.has('pirate-heavy-mortar'))return null;
  const root=this.instance('pick','pirate-heavy-mortar');root.position.set(point.x,point.z,-point.y);this.pose(root,heading,pitch);root.updateMatrixWorld(true);
  const d=new T.Vector3(ray.direction.x,ray.direction.z,-ray.direction.y),raycaster=new T.Raycaster(new T.Vector3(ray.origin.x,ray.origin.z,-ray.origin.y),d.clone().normalize());
  const hit=raycaster.intersectObject(root,true)[0];return hit?hit.distance/d.length():null;
 }
 clearView(){for(const [key,e]of this.instances)if(key.startsWith('view:')){e.root.removeFromParent();if(!this.viewUsed.has(key))this.instances.delete(key);}this.viewUsed.clear();}
 releaseView(){this.wanted.clear();for(const [key,e]of this.instances)if(key.startsWith('view:')){e.root.removeFromParent();this.instances.delete(key);}this.viewUsed.clear();}
 dispose(){if(this.disposed)return;this.disposed=true;this.wanted.clear();this.clearView();for(const root of this.assets.values())this.releaseModel(root);this.assets.clear();this.instances.clear();this.images.clear();this.completedImages.clear();this.ownerRequests.clear();this.frameImages?.clear();this.readback?.dispose();this.target?.dispose();if(this.ownsRenderer){this.renderer.dispose();this.renderer.forceContextLoss();}}
}
