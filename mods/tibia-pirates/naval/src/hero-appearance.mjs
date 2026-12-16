import {pixelContext,pixelCanvas} from './pixel-canvas.mjs';
import * as THREE from '../vendor/three/three.module.min.js';
import { HEROES, heroById } from './heroes.mjs';
import { MODEL_WORLD_SCALE, WORLD_PIXELS_PER_METRE } from './hero-models.mjs';
import {OutfitModelLibrary} from './outfit-models.mjs';
import {outfitKey,characterOutfit,RIGGED_OUTFITS} from './outfit-catalog.mjs';
import {OutfitSpritePainter} from './outfit-sprites.mjs';
import {uploadCrewPixels} from './crew-pixels.mjs';
import {GHOST_CREW,actorEnemy} from './ghost-crew.mjs';
import {CrewReadback} from './crew-readback.mjs';
import {spriteVisible} from './render-visibility.mjs';
import {HeroProgramWarmup} from './hero-program-warmup.mjs';
import {watchModelEdits} from './model-edit-watch.mjs';
import {recordActorProjection,actorDepthProjection} from './actor-projection.mjs';

const standalone=()=>globalThis.document?.documentElement?.hasAttribute?.('data-standalone');
export function actorAppearance(actor){
 const outfit=characterOutfit(actor),hero=actor?.bot&&!actor.npc&&!actor.hostile&&!actor.heroUnlocks?.includes(actor.heroId)?'adventurer':heroById(actor?.heroId).id;
 if(standalone()&&hero==='adventurer'&&!actorEnemy(actor))return 'corsair';
 if(outfit&&actor?.worldCharacter)return 'outfit:'+outfit.looktype;
 const enemy=actorEnemy(actor);if(enemy)return enemy.id;
 return outfit&&hero==='adventurer'&&RIGGED_OUTFITS[outfit.looktype]?'outfit:'+outfit.looktype:hero;
}
export const HERO_RASTER = Object.freeze({ size: 128, x: 80, y: 80, fps: 12 });
export const ENEMY_RASTER = Object.freeze({ size: 192, x: 96, y: 96, fps: 12 });

/** Exact naval P45 projection, including its oblique vertical shear. No game camera is replaced. */
export function heroP45Camera(raster = HERO_RASTER) {
  const camera = new THREE.Camera(), half = raster.size / 2, k = WORLD_PIXELS_PER_METRE / half;
  camera.projectionMatrix.set(k, -.5 * k, 0, raster.x / half - 1, 0, .5 * k, -k, 1 - raster.y / half, -.02, -.04, -.02, 0, 0, 0, 0, 1);
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert(); return camera;
}

/** Runtime GLB rasterization feeds the existing crisp, depth-sorted naval compositor. */
export class HeroAppearancePainter {
  constructor(library, { renderer, sprites, deferRaster = false } = {}) {
    this.raster = library.enemies ? ENEMY_RASTER : HERO_RASTER;
    this.library = library; this.entries = new Map(); this.previews = new Map(); this.disposed = false;
    this.loadedOutfits=new Set();this.preparingOutfits=new Map();
    this.sprites=sprites??new OutfitSpritePainter();
    this.scene = new THREE.Scene(); this.scene.add(new THREE.HemisphereLight(0xffffff, 0x777777, 2));
    const sun = new THREE.DirectionalLight(0xffffff, 2); sun.position.set(-3, 8, 5); this.scene.add(sun);
    this.renders = 0;
    if (!deferRaster) this.prepareRaster(renderer);
    this.stopWatching=watchModelEdits(['heroes'],()=>this.reloadModels());
  }
  async reloadModels() {
    const old=this.library;
    const fetchImpl=(url,options)=>old.fetch(url,{...options,cache:'no-store'});
    const next=new old.constructor({base:old.base,enemyBase:old.enemyBase,enemies:old.enemies,outfitBase:old.outfitBase,fetchImpl});
    try {
      await Promise.all([...new Set([...old.assets.keys(),...old.pending.keys()])].map(id=>next.prepare(id)));
      await this.programWarmup?.serial;
      await this.capturePrograms?.pending;
      if(this.disposed){next.dispose();return;}
      for(const id of this.entries.keys())this.release(id);
      for(const entry of this.previews.values())entry.instance.dispose();
      this.previews.clear();this.p45Images=null;
      this.programWarmup?.dispose();this.programWarmup=null;
      this.library=next;this.loadedOutfits=new Set([...next.assets.keys()].filter(id=>id.startsWith('outfit:')));
      this.preparingOutfits=new Map();
      next.fetch=old.fetch;
      old.dispose();
    } catch(error){next.dispose();throw error;}
  }
  prepareRaster(renderer) {
    if (this.renderer) return;
    this.renderer = renderer ?? new THREE.WebGLRenderer({ alpha: true, antialias: false, powerPreference: 'low-power' });
    this.renderer.setPixelRatio(1); this.renderer.setSize(this.raster.size, this.raster.size, false);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace; this.renderer.setClearColor(0, 0);
    this.target = new THREE.WebGLRenderTarget(this.raster.size, this.raster.size, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: true });
    this.target.texture.colorSpace = THREE.SRGBColorSpace;
    this.camera = heroP45Camera(this.raster); this.raw = new Uint8Array(this.raster.size ** 2 * 4);this.pixelScratch={};
    this.onLost = event => { event.preventDefault(); this.error = Error('Pirate graphics were lost. Re-enter the mode to reload appearances.'); };
    this.renderer.domElement.addEventListener('webglcontextlost', this.onLost);
  }
  prepare(heroId) {
    if(standalone()&&(heroId==='adventurer'||heroId.startsWith('outfit:')))return this.library.prepare('corsair');
    if(!heroId.startsWith('outfit:'))return this.library.prepare(heroId);
    if(this.preparingOutfits.has(heroId))return this.preparingOutfits.get(heroId);
    const library=this.library,pending=this.preparingOutfits;
    const work=library.prepare(heroId).then(asset=>{if(!this.disposed&&library===this.library)this.loadedOutfits.add(heroId);return asset;}).finally(()=>pending.delete(heroId));pending.set(heroId,work);return work;
  }
  warmupPrograms(renderer=this.renderer,camera=this.camera,target=this.target){this.programWarmup??=new HeroProgramWarmup(this.library,this.scene);return this.programWarmup.prepare(renderer,camera,target);}
  beginFrame(crew, clock, generation) {
    this.sprites.beginFrame(crew);
    for(const actor of crew){const id=actorAppearance(actor);if(id.startsWith('outfit:')&&!this.loadedOutfits.has(id)&&!this.error)void this.prepare(id).catch(error=>{this.error=error;});}
    this.p45Images=null;
    if(this.p45Readback){this.p45Readback.frameReads=0;this.p45Readback.frameBytes=0;}
    if (this.generation !== generation || clock < this.clock) { for (const id of this.entries.keys()) this.release(id); this.generation = generation; }
    this.clock = clock;
    const active = new Set(crew.map(a => a.id));
    for (const id of this.entries.keys()) if (!active.has(id)) this.release(id);
  }
  prepareP45(actors,now){
    if(this.disposed||this.error||globalThis.document?.hidden)return;
    this.prepareRaster();
    for(const actor of actors)if(actorAppearance(actor).startsWith('outfit:'))void this.sprites.prepare(actor,now).catch(error=>{this.error=error;});
    actors=actors.filter(actor=>!actorAppearance(actor).startsWith('outfit:'));
    if(!actors.length){this.p45Images=new Map();return;}
    this.p45Readback??=new CrewReadback(this.renderer,this.raster.size,{depthTexture:false,asynchronous:true});
    const readback=this.p45Readback;
    if(readback.error){this.error=readback.error;return;}
    // Placement stays live while the last completed pose is displayed; never queue another GPU read.
    if(readback.busy){this.p45Images=new Map(actors.flatMap(a=>{const entry=this.entries.get(a.id);return entry&&entry.instance.heroId===actorAppearance(a)&&entry.life===a.deathTime?[[a.id,entry.image]]:[];}));return;}
    readback.begin(actors.map(a=>a.id));this.p45Images=new Map();
    readback.forceSync=actors.some(a=>{const entry=this.entries.get(a.id);return !entry?.imageReady||entry.instance.heroId!==actorAppearance(a)||entry.life!==a.deathTime;});
    // P45 keeps completed images on the CPU, so only changed poses need packed GPU tiles.
    readback.regions.clear();
    for(const actor of actors){
      const image=this.image(actor,now,{key:'p45',camera:this.camera,captureSurface:()=>({renderer:this.renderer,target:readback.target,region:readback.region(actor.id),readback})});
      if(image)this.p45Images.set(actor.id,image);
    }
    readback.flush();
  }
  release(id) { const entry = this.entries.get(id); if (entry) { entry.instance.dispose(); this.entries.delete(id); } }
  entry(actor, preview = false, needsImage = true) {
    const id = actorAppearance(actor), key = preview ? id : actor.id;
    const map = preview ? this.previews : this.entries;
    let entry = map.get(key);
    if (entry?.instance.heroId !== id || entry?.life !== actor.deathTime) {
      entry?.instance.dispose(); map.delete(key); entry = null;
    }
    if (!entry) {
      if(id.startsWith('outfit:')&&!this.loadedOutfits.has(id)){if(!this.error)void this.prepare(id).catch(error=>{this.error=error;});return null;}
      entry = { instance: this.library.create(id), life: actor.deathTime }; map.set(key, entry);
    }
    if(needsImage&&!entry.image){entry.image=pixelCanvas(this.raster.size,this.raster.size);}
    return entry;
  }
  image(actor,now,view=null){return this.renderSprite(actor,now,view)?.image??null;}
  updatePose(instance,actor,clock){instance.update(actor,clock);}
  renderSprite(actor, now, view = null) {
    if (this.disposed || this.error) return null;
    const entry = this.entry(actor, actor.id === undefined, !view?.gpuOnly);if(!entry)return null;const instance = entry.instance;
    const clock = actor.id === undefined ? now : this.clock ?? now;
    const cadence=view?.cameraKey?[Math.floor(clock*this.raster.fps/1000),view.cameraKey,outfitKey(actor),actor.dead,actor.moving,actor.running,actor.jumpId,actor.ragdoll?.id,actor.water?.carrierId,actor.krakenMotion?.kind,actor.itemSlot,actor.hammer?.startedAt].join(':'):null;
    if(cadence&&entry.perspectiveCadence===cadence)return entry;
    if(!view?.cameraKey)entry.perspectiveCadence=null;
    const requestedHeading=actor.water?.heading??actor.facing??0,turnDt=Math.max(0,Math.min(.1,(clock-(entry.turnAt??clock))/1000));entry.turnAt=clock;
    const heading=entry.heading===undefined||actor.dead?requestedHeading:entry.heading+Math.atan2(Math.sin(requestedHeading-entry.heading),Math.cos(requestedHeading-entry.heading))*(1-Math.exp(-turnDt*18));entry.heading=heading;instance.root.rotation.set(0,heading+Math.PI/2,0);
    this.updatePose(instance,actor,clock);
    const frame = Math.floor((instance.ragdoll.active||actor.water?.swimming||actor.hammer||actor.handheld&&clock/1000-actor.handheld.firedAt<.45?clock/1000:instance.animator.time) * this.raster.fps);
    const viewKey = view ? (view.gpuOnly?'gpu:':'')+view.key : 'p45';
    const key = [instance.animator.clip, frame, heading.toFixed(3), viewKey,outfitKey(actor),actor.water?.swimming,actor.ragdoll?.id,actor.water?.carrierId,actor.krakenMotion?.kind,actor.itemSlot,actor.hammer?.startedAt].join(':');
    if (entry.key === key) {entry.perspectiveCadence=cadence;return entry;}
    if(view?.captureSurface)view={...view,...view.captureSurface()};
    if (!view?.renderer) this.prepareRaster();
    instance.root.rotation.set(0, heading + Math.PI / 2, 0);
    instance.root.scale.setScalar(MODEL_WORLD_SCALE);
    this.scene.add(instance.root);
    const renderer = view?.renderer ?? this.renderer, target = view?.target ?? this.target;
    if(view?.programs&&!view.programs.ready(this.scene,view.camera,target)){instance.root.removeFromParent();return null;}
    const previousTarget = renderer.getRenderTarget?.() ?? null;
    const clearColor = renderer.getClearColor?.(new THREE.Color()), clearAlpha = renderer.getClearAlpha?.();
    try {
      const camera = view?.camera ?? this.camera;
      renderer.setClearColor(0, 0);
      if(view?.region){const {x,y,width,height}=view.region;target.viewport.set(x,y,width,height);target.scissor.set(x,y,width,height);target.scissorTest=true;}
      renderer.setRenderTarget(target);
      renderer.clear(); renderer.render(this.scene, camera);view?.programs?.rendered(this.scene,target);
      if(view?.gpuOnly)view.changed?.(view.region);
      else if(view?.readback)view.readback.enqueue(view.region,(raw,source)=>this.writeImage(entry,raw,source),{strided:true});
      else{renderer.readRenderTargetPixels(target,0,0,this.raster.size,this.raster.size,this.raw);this.writeImage(entry,this.raw);}
      entry.key = key;entry.perspectiveCadence=cadence;entry.sourceDepth=view?.sourceDepth;recordActorProjection(entry,view);this.renders++;return entry;
    } finally { instance.root.removeFromParent(); renderer.setRenderTarget(previousTarget);if (clearColor) renderer.setClearColor(clearColor, clearAlpha); }
  }
  writeImage(entry,raw,source){
    const result=uploadCrewPixels(entry,raw,this.raster.size,this.raster.size,this.pixelScratch,source);entry.imageReady=true;
    this.pixelUploadBytes=(this.pixelUploadBytes??0)+(result.uploadBytes??0);
  }
  draw(ctx, actor, x, y, scale, now, opacity = 1, viewport = ctx.canvas) {
    if (globalThis.document?.hidden || this.disposed) return false;
    const r = this.raster;
    // Padding covers all clips/facings and doubles as conservative viewport culling.
    if (viewport&&!spriteVisible(viewport,r,x,y,scale)) return false;
    if(actorAppearance(actor).startsWith('outfit:'))return this.sprites.draw(ctx,actor,x,y,scale,now,opacity);
    const image = (actor.id!==undefined&&this.p45Images?.get(actor.id))||this.image(actor, now); if (!image) return false;
    ctx.save(); ctx.globalAlpha *= opacity; ctx.imageSmoothingEnabled = false;
    ctx.drawImage(image, x - r.x * scale, y - r.y * scale, r.size * scale, r.size * scale); ctx.restore(); return true;
  }
  preview(ctx, actor, width, height) {
    const ghost=GHOST_CREW.find(hero=>hero.id===actor.heroId);
    const scale = Math.min(width / 60, height / 60,ghost?height/(ghost.visualHeight*WORLD_PIXELS_PER_METRE*MODEL_WORLD_SCALE*1.2):Infinity);
    const preview={...actor,id:undefined,facing:actor.facing??-Math.PI/2,moving:false};
    if(actorAppearance(actor)==='adventurer'||actorAppearance(actor).startsWith('outfit:')){
      const image=this.image(preview,0);if(!image)return false;
      const pixels=pixelContext(image).getImageData(0,0,image.width,image.height).data;let x0=image.width,y0=image.height,x1=0,y1=0;
      for(let y=0;y<image.height;y++)for(let x=0;x<image.width;x++)if(pixels[(y*image.width+x)*4+3]){x0=Math.min(x0,x);y0=Math.min(y0,y);x1=Math.max(x1,x);y1=Math.max(y1,y);}
      if(x1<x0||y1<y0)return false;const w=x1-x0+1,h=y1-y0+1,s=Math.max(1,Math.floor(Math.min(width/(w+8),height/(h+8))));ctx.imageSmoothingEnabled=false;ctx.drawImage(image,x0,y0,w,h,Math.floor((width-w*s)/2),Math.floor((height-h*s)/2),w*s,h*s);return true;
    }
    return this.draw(ctx, preview, width * (ghost?.6:.69), height * (ghost?.82:.72), scale, 0, 1);
  }
  /** Crop the actual world projection around the feet; never project the captured actor twice. */
  perspectiveTile(actor, now, sourceCamera, foot, width, height, renderSurface) {
    if (globalThis.document?.hidden || this.disposed) return null;
    const point = new THREE.Vector3(foot.x, foot.z ?? 0, -foot.y), local = point.clone().applyMatrix4(sourceCamera.matrixWorldInverse);
    if (local.z >= -.025) return null;
    const camera = sourceCamera.clone();camera.updateProjectionMatrix();
    const mix=sourceCamera.userData.p45Mix??0,physicalScale=height*camera.projectionMatrix.elements[5]/(-2*local.z*WORLD_PIXELS_PER_METRE),scale=physicalScale*(1-mix)+(sourceCamera.userData.p45Unit??0)/WORLD_PIXELS_PER_METRE*mix;
    const clip=new THREE.Vector4(local.x,local.y,local.z,1).applyMatrix4(sourceCamera.projectionMatrix),screen=new THREE.Vector3(clip.x/clip.w,clip.y/clip.w,clip.z/clip.w);
    const visibleScale=height*Math.abs(sourceCamera.projectionMatrix.elements[5])/(2*Math.abs(clip.w)*WORLD_PIXELS_PER_METRE),extent=this.raster.size*Math.max(scale,visibleScale);
    const sx=(screen.x+1)*width/2,sy=(1-screen.y)*height/2;
    if(sx+extent<0||sx-extent>width||sy+extent<0||sy-extent>height)return null;
    camera.position.sub(point); camera.updateMatrixWorld(true);
    const ax=width/(this.raster.size*scale),ay=height/(this.raster.size*scale),crop=new THREE.Matrix4().set(ax,0,0,2*this.raster.x/this.raster.size-1-ax*screen.x,0,ay,0,1-2*this.raster.y/this.raster.size-ay*screen.y,0,0,1,0,0,0,0,1);
    camera.projectionMatrix.copy(sourceCamera.projectionMatrix).premultiply(crop);camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    const rotation = sourceCamera.rotation;
    const surface = renderSurface?.() ?? {};
    const key = [rotation.x.toFixed(2), rotation.y.toFixed(2), rotation.z.toFixed(2), local.x.toFixed(1), local.y.toFixed(1), local.z.toFixed(1), sourceCamera.near, sourceCamera.far,mix.toFixed(3), surface.target?.texture.uuid,surface.region?.x,surface.region?.y,surface.region?.allocation].join(':');
    const cameraKey=[rotation.x.toFixed(2),rotation.y.toFixed(2),rotation.z.toFixed(2),sourceCamera.fov,sourceCamera.aspect,sourceCamera.near,sourceCamera.far,mix.toFixed(3),surface.target?.texture.uuid,surface.region?.x,surface.region?.y,surface.region?.allocation].join(':');
    const entry=this.renderSprite(actor,now,{camera,key,cameraKey,sourceDepth:local.z,sourcePoint:local,...surface,gpuOnly:true});
    return entry?{point,screenFoot:clip,screenScale:scale,depthDelta:local.z-(entry.sourceDepth??local.z),projectionA:sourceCamera.projectionMatrix.elements[10],projectionB:sourceCamera.projectionMatrix.elements[14],depthTransform:actorDepthProjection(entry,sourceCamera,local)}:null;
  }
  dispose() {
    if (this.disposed) return; this.disposed = true;
    this.stopWatching();
    this.programWarmup?.dispose();
    for (const id of this.entries.keys()) this.release(id);
    for (const entry of this.previews.values()) entry.instance.dispose(); this.previews.clear();
    this.library.dispose(); this.target?.dispose();this.p45Readback?.dispose();this.p45Images=null;
    this.sprites.dispose();
    this.loadedOutfits.clear();this.preparingOutfits.clear();
    this.renderer?.domElement.removeEventListener('webglcontextlost', this.onLost);
    this.renderer?.dispose(); this.renderer?.forceContextLoss(); this.raw = null;this.pixelScratch={};
  }
}

export async function loadHeroAppearances(options) {
  const library = new OutfitModelLibrary(options);
  try { await Promise.all(HEROES.filter(h=>h.id!=='adventurer'||!standalone()).map(h => library.prepare(h.id))); return new HeroAppearancePainter(library,{sprites:new OutfitSpritePainter({base:options?.tibiaAssetsUrl??'/assets/860/'})}); }
  catch (error) { library.dispose(); throw error; }
}
