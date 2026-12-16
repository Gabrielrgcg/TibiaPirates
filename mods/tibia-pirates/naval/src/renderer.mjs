import {pixelContext} from './pixel-canvas.mjs';
import {LAND_GROUND_HEIGHT} from './land-surfaces.mjs';
import {MinimapTerrain} from './minimap-terrain.mjs';
import {pixelMapPoint} from './pixel-map.mjs';
import {RASTER_BUDGET_MS,RASTER_BATCH_LIMIT} from './raster-batch.mjs';
import {isSailModel} from './sail-rigging.mjs';
import {pieceDamageId} from './piece-identity.mjs';
import {repairPreview,REPAIR_GREEN} from './repair-preview.mjs';
import {tintedSurface} from './surface-tint.mjs';
import {drawHeroEffects,drawNetPreview} from './hero-effects.mjs';
import {MAX_NET_CHARGES,equippedUtility} from './hero-loadout.mjs';
import {heroProjectileAim,netWaterLanding} from './net-trajectory.mjs';
import {navalOutlineRaster,usesNavalOutline} from './naval-outline.mjs';
import {NativeNavalContours} from './native-naval-contours.mjs';
import {tetherTarget,tetherEnd,harpoonMount} from './harpoon-tether.mjs';
import {bloodPuffs,bodyOpacity} from './feeding-visuals.mjs';
import {predatorMouth} from './crew-aftermath.mjs';
import {allWeapons,weaponKind} from './weapon-profile.mjs';
import {crewBody} from './ghost-crew.mjs';
import {RigidEquipment} from './rigid-equipment.mjs';
import {extractionSites} from './deck-damage.mjs';
import { CameraController, cameraRelativeInput } from './camera.mjs';
import {LazyPerspective} from './lazy-perspective.mjs';
import { PresentationSettings } from './presentation-settings.mjs';
import { shipClass } from './ship-classes.mjs';
import { compileSurfaceModel } from './surface-compat.mjs';
import {surfacePoseKey,renderSurfacePose,isChainPose} from './surface-pose.mjs';
import {encodeSurfaceHeights,waterAppearance} from './water-material.mjs';
import {trajectoryPoints,aimWeapon} from './weapon-ballistics.mjs';
import {splashGeometry,isImpactSplash} from './water-splash.mjs';
import {DeckLeakGeometry} from './deck-leaks.mjs';
import {prepareRecipePick,pickPreparedRecipe,rayBox} from './aim-picking.mjs';
import {weaponModelAtPitch} from './weapon-geometry.mjs';
import {convexHull} from './convex-geometry.mjs';
import { WaterSurface } from './water-surface.mjs';
import { sampleOceanEffects } from './ocean-effects.mjs';
import { createCaravelBlueprint, localToWorld as deckToWorld, clamp, angleDelta, shipObjects, TUNING } from './simulation.mjs';
import {floorVisibility,actorSourceFloor,floorIsVisible,compareFloorDraws} from './floor-visibility.mjs';
import {nativeEntityOrder,applyNativeRedraw} from './native-draw-order.mjs';
import { sinkingVisual, waterPose } from './combat-visuals.mjs';
import { WreckRenderer } from './wreck-renderer.mjs';
import { SinkingTimeline } from './sinking.mjs';
import { DeckGeometry,deckContains,deckElevation,deckHeightIndex } from './deck-geometry.mjs';
import { hardwareAnchorMount, validateFitting } from './ship-hardware.mjs';
import { ANCHOR_EYE_HEIGHT } from '../vendor/tibiacraft/ship-anchors.mjs';
import { sailAppearance } from './sail-rigging.mjs';
import { stationZoom, CAMERA, SnapshotBuffer, LocalWalker, interpolateProjectiles } from './client-motion.mjs';
import {LandClient} from './land-client.mjs';
import { PLAYER_RADIUS } from './deck-collision.mjs';
import { interactionArea, weaponNeedsReload, interactionTarget, interactionHighlight } from './interaction.mjs';
import oarModels from '../assets/oars/models.json' with { type: 'json' };
import { oarPose } from './oars.mjs';
import { brokenRoles, damageVariant } from './damage-visuals.mjs';
import { DamageEffects } from './damage-effects.mjs';
import { componentOperational } from './component-damage.mjs';
import {compileShipSurfaces} from './ship-surfaces.mjs';
export {compileShipSurfaces} from './ship-surfaces.mjs';
import {terrainView,terrainColor} from './floating-terrain.mjs';
import {screenBoundsVisible,screenPathVisible,spriteVisible,worldRadiusVisible} from './render-visibility.mjs';
import {environmentState,p45Light} from './environment-state.mjs';
import {ShipGeometry} from './ship-geometry.mjs';
import {SurfaceGeometryCache} from './surface-geometry-cache.mjs';
import {WaterHullMasks} from './water-hull-masks.mjs';
import {sampledSurface} from './surface-sampling.mjs';
import {P45Navigation,combatZoomFloor,weaponCameraRange} from './p45-navigation.mjs';
import {constructionCutaway,constructionPieceVisible,constructionCrewVisible,constructionPointVisible,shipPieceLayer,shipEntityLayer,shipPieceUpperSlice} from './construction-view.mjs';
import {clipSurfaceHeight} from './surface-height-clip.mjs';

const shipRevision = ship => `${ship.classId ?? 'caravel'}:${ship.equipmentRevision ?? 0}:${ship.hardwareRevision ?? 0}:${ship.deckRevision??0}`;
const COLORS = { azure: '#7edbd3', coral: '#f18472', 'fleet-3':'#d7b96d', 'fleet-4':'#ad97d5', 'fleet-5':'#8dbb80' };
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const localToWorld = (ship, point) => deckToWorld(ship, { x: point.x * (ship.visualScale ?? 1), y: point.y * (ship.visualScale ?? 1) });
const surfaceZ = (ship, z) => z * (ship.visualScale ?? 1) + (ship.visualSink ?? 0);
const traceDeckPath = (view, ship, shape) => {
  const ctx = view.ctx; ctx.beginPath();
  for (let i = 0; i < shape.vertices.length; i++) {
    const v = shape.vertices[i], p = view.project(ship.x+v.xc-v.ys,ship.y+v.xs+v.yc,v.z+(ship.visualSink??0),shape.screen[i]);
    if (i === 0) ctx.moveTo(p.x,p.y); else ctx.lineTo(p.x,p.y);
  }
  if (shape.closed) ctx.closePath();
};

export class SurfacePainter {
  constructor(models, useWorker = true, {onRaster = null,onSurface=null,deferSync=useWorker,now=()=>performance.now()} = {}) {
    this.contours=new NativeNavalContours();
    this.onRaster = onRaster;
    this.onSurface=onSurface;
    this.deferSync=deferSync;this.now=now;
    this.models = compileShipSurfaces(models); this.cache = new Map(); this.cacheBytes=0;this.rasters = new Map(); this.renders = 0; this.tentacleKeys = new Set();
    this.geometry = new SurfaceGeometryCache(this.models);
    this.warmKinds=new Set();this.warmSources=new WeakSet();
    this.pending = new Map(); this.latest = new Map(); this.fallbacks = new Map(); this.busy = false; this.worker = null;
    if (useWorker && typeof Worker !== 'undefined') {
      try {
        this.worker = new Worker(new URL('./surface-worker.mjs', import.meta.url), { type: 'module' });
        this.worker.onmessage = ({ data }) => {
          clearTimeout(this.workerTimer);
          if (data.ready) return;
          for (const result of data.images) {
            this.workerGeometryBuilds=result.geometryBuilds;this.workerGeometryHits=result.geometryHits;
            if(result.surface)this.onSurface?.(result.key,result);
            this.onRaster?.(result.rasterMs, result);
            const image = this.store(result.key, result);
            for (const slot of result.slots) this.remember(slot, result.key, result.kind, result.family ?? result.kind, image);
          }
          const retry=new Map();
          for(const {slots,...request}of data.deferred??[])for(const slot of slots){retry.set(slot,this.pending.get(slot)??request);this.pending.delete(slot);}
          this.pending=new Map([...retry,...this.pending]);
          this.busy = false;
        };
        this.worker.onerror = () => this.stopWorker();
        this.workerTimer = setTimeout(() => this.stopWorker(), 5000);
        this.worker.postMessage({ models });
      } catch { this.stopWorker(); }
    }
  }
  removeRaster(key){const image=this.cache.get(key);if(image&&!image.water)this.cacheBytes-=image.width*image.height*4;this.cache.delete(key);this.tentacleKeys.delete(key);return image;}
  store(key, raster) {
    if(this.cache.has(key))this.removeRaster(key);
    let image;
    const tentacle=isChainPose(raster.pose);
    const bytes=raster.surface?0:raster.width*raster.height*4;
    const oldest=tentacle&&this.tentacleKeys.size>=24?this.tentacleKeys.values().next().value:this.cache.size>=192||this.cacheBytes+bytes>32*1024*1024?this.cache.keys().next().value:null;
    if(oldest)image=this.removeRaster(oldest);
    // WaterBodyRenderer owns the raw frame and both fallback/GPU paths. This cache only tracks completion.
    if(raster.surface)image={width:raster.width,height:raster.height,water:true};
    else{
      if(!image||image.water)image = canvas(raster.width, raster.height);
      if (image.width !== raster.width) image.width = raster.width;
      if (image.height !== raster.height) image.height = raster.height;
      pixelContext(image).putImageData(new ImageData(raster.pixels, raster.width, raster.height), 0, 0);
      if(raster.contour)this.contours.sources.set(image,raster.contour);else this.contours.sources.delete(image);
    }
    while(this.cache.size&&this.cacheBytes+bytes>32*1024*1024)this.removeRaster(this.cache.keys().next().value);
    this.cache.set(key, image);this.cacheBytes+=bytes;if(tentacle)this.tentacleKeys.add(key);this.renders++;
    return image;
  }
  remember(slot, key, kind, family, image) {
    this.latest.set(slot, { key, kind });
    if (family === kind||image.water) return;
    // Animation poses share a family. Keep their last completed pixels outside
    // the recycled heading cache so slow workers and eviction cannot blank them.
    let saved = this.fallbacks.get(slot);
    if (!saved || saved.family !== family) {
      // Active arms retain one frame each until their encounter renderer releases them.
      if (!slot.startsWith('arm:')) {
        const ordinary = [...this.fallbacks.keys()].filter(key => !key.startsWith('arm:'));
        if (ordinary.length >= 64) this.fallbacks.delete(ordinary[0]);
      }
      saved = { family, image: canvas(image.width, image.height) }; this.fallbacks.set(slot, saved);
    }
    if (saved.key === key) return;
    if (saved.image.width !== image.width) saved.image.width = image.width;
    if (saved.image.height !== image.height) saved.image.height = image.height;
    const ctx = pixelContext(saved.image);
    ctx.clearRect(0, 0, image.width, image.height); ctx.drawImage(image, 0, 0);
    const contour=this.contours.sources.get(image);if(contour)this.contours.sources.set(saved.image,contour);
    saved.key = key;
  }
  takeJobs(limit){
    const jobs = new Map();let enlarged=0;
    for (const [slot, request] of this.pending) {
      let job = jobs.get(request.key);
      if(!job&&jobs.size>=limit)continue;
      if(!job&&request.sampling&&enlarged>=1)continue;
      if (!job) { job = { ...request, slots: [] }; jobs.set(request.key, job); }
      if(request.sampling&&job.slots.length===0)enlarged++;
      job.slots.push(slot);
      this.pending.delete(slot);
    }
    return [...jobs.values()];
  }
  rasterize(job){
    const {kind,key,angle,pose,damage=[],water,contours=usesNavalOutline(kind),family=kind,slots}=job,rasterStart=performance.now();
    const compiled=sampledSurface(this.geometry.get(kind,{pose,damage,contours}),job.sampling);
    const raster=renderSurfacePose(compiled,angle,this.rasters.get(kind),pose);this.rasters.set(kind,raster);
    const outlined=contours?navalOutlineRaster(raster,compiled):null;
    const surface=water?{...(outlined?.surface??{heights:encodeSurfaceHeights(compiled,raster),...compiled.model.options}),rasterDensity:job.sampling?.density??1}:null;
    if(water)this.onSurface?.(key,{key,kind,slots,width:raster.width,height:raster.height,pixels:(outlined??raster).pixels.slice(),surface});
    this.onRaster?.(performance.now()-rasterStart,{kind,pose});
    const clipped=clipSurfaceHeight(raster,compiled,job.minHeight,!water?outlined?.contour:null);
    const image=this.store(key,{...raster,...clipped,pose,surface});
    for(const slot of slots)this.remember(slot,key,kind,family,image);
    return image;
  }
  flush() {
    if (this.busy || (!this.pending.size&&!this.warmKinds.size)) return;
    if(!this.worker){
      if(!this.deferSync)return;
      const start=this.now();
      // Coalesced slots retain queue order, so cold models cannot starve behind animation updates.
      for(let n=0;n<RASTER_BATCH_LIMIT&&this.pending.size&&(n===0||this.now()-start<RASTER_BUDGET_MS);n++){
        const [job]=this.takeJobs(1),image=this.cache.get(job.key);
        if(image)for(const slot of job.slots)this.remember(slot,job.key,job.kind,job.family??job.kind,image);
        else this.rasterize(job);
      }
      return;
    }
    const jobs=this.takeJobs(RASTER_BATCH_LIMIT),prewarm=[...this.warmKinds].slice(0,1);for(const kind of prewarm)this.warmKinds.delete(kind);
    this.busy = true;
    try { this.worker.postMessage({ jobs,prewarm }); } catch { this.stopWorker();for(const job of jobs)for(const slot of job.slots)this.pending.set(slot,job); }
  }
  prewarm(kinds,options){
    if(!this.worker)return this.geometry.prewarm(kinds,options);
    let queued=0;
    for(const kind of kinds){
      const source=this.models.get(kind);if(!source||!usesNavalOutline(kind)||this.warmSources.has(source))continue;
      if(this.warmKinds.size>=32)break;
      this.warmKinds.add(kind);this.warmSources.add(source);queued++;
    }
    return queued;
  }
  stopWorker() { clearTimeout(this.workerTimer); if (this.worker) { this.worker.onmessage = this.worker.onerror = null; this.worker.terminate(); this.worker = null; } this.busy = false; this.pending.clear();this.warmKinds.clear();this.warmSources=new WeakSet(); }
  dispose() { this.contours.dispose();this.geometry.clear();this.stopWorker(); this.cache.clear();this.cacheBytes=0; this.tentacleKeys.clear(); this.rasters.clear(); this.latest.clear(); this.fallbacks.clear(); }
  draw(ctx, kind, degrees, x, y, scale, opacity = 1, slot = kind, family = kind, pose = null, damage = [],water=false,outlinePlacement=null,sampling=null,minHeight=null,tint=null) {
    const compiled = this.models.get(kind); if (!compiled) return;
    const deformed=damage.length?damageVariant(kind,damage):null;
    if(damage.length&&!deformed?.scene.parts.length)return;
    const { model } = compiled, left = x - model.options.x * scale, top = y - model.options.y * scale;
    // Test projected bounds before doing any CPU rasterization or allocating a canvas.
    if (this.viewport?.ctx === ctx && (left + model.width * scale < 0 || left > this.viewport.width || top + model.height * scale < 0 || top > this.viewport.height)) return;
    // An exact floating-point angle: actual 3D rasterization, no 24-frame atlas or directional snapping.
    if(minHeight!==null)family+=':above:'+minHeight;
    const angle = ((degrees % 360) + 360) % 360, key = kind + ':' + angle + surfacePoseKey(pose) + ':' + damage.join(',')+(water?':water':'')+(usesNavalOutline(kind)?':contours':'')+(sampling?`:sample:${sampling.density}:${sampling.left}:${sampling.top}:${sampling.width}:${sampling.height}`:'')+(minHeight!==null?':above:'+minHeight:'');
    let image = this.cache.get(key);
    if (!image && (this.worker||this.deferSync)) {
      this.pending.set(slot, { key, kind, angle, family, pose, damage,water,contours:usesNavalOutline(kind),sampling,minHeight });
      const previous = this.latest.get(slot);
      const saved = this.fallbacks.get(slot);
      image = saved?.family === family ? saved.image : previous?.kind === kind ? this.cache.get(previous.key) : null;
      if (!image) return;
    } else if (!image) {
      image=this.rasterize({key,kind,angle,family,pose,damage,water,contours:usesNavalOutline(kind),slots:[slot],sampling,minHeight});
    } else { this.cache.delete(key); this.cache.set(key, image); this.remember(slot, key, kind, family, image); this.pending.delete(slot); }
    if(water)return image;
    ctx.globalAlpha = opacity; ctx.imageSmoothingEnabled = false;
    ctx.drawImage(tint?tintedSurface(image,tint):image, left, top, image.width * scale, image.height * scale);
    ctx.globalAlpha = 1;
    if(!tint)this.contours.draw(ctx,image,slot,model,x,y,scale,opacity,this.outlineView,outlinePlacement);
  }
}

/** Canvas host adapter; the simulation has no dependency on this renderer or the DOM. */
export class ShipWarsRenderer {
  constructor(target, models, { minimap = null, outfitPainter, useWorker = true, zoomLimits = CAMERA, cameraDeckOffset = null,maxFps=60,p45Scale=1,p45Columns=null,cardinalCamera=false,modelsOnly=false,nativeWater=null,walkShoreBanks=false } = {}) {
    this.canvas = target; this.ctx = pixelContext(target,{ alpha: false,...(cardinalCamera?{willReadFrequently:false}:{}) }); this.minimap = minimap;
    this.zoomLimits = zoomLimits; this.cameraDeckOffset = cameraDeckOffset;this.p45Scale=p45Scale;this.p45Columns=p45Columns;this.cardinalCamera=cardinalCamera;this.modelsOnly=modelsOnly;
    this.painter = new SurfacePainter(models, useWorker); this.blueprint = createCaravelBlueprint();
    this.wrecks = new WreckRenderer(this.painter.models);
    this.damageEffects = new DamageEffects();
    this.sinkingTimeline = new SinkingTimeline();
    this.blueprints = new Map(); this.refitting = false; this.refitPreview = null;
    this.aimTargets=[];this.aimTargetsFrame=null;
    this.fittingObjects = new Map();
    this.outfitPainter = outfitPainter;
    this.camera = { x: 367, y: 253, zoom: CAMERA.zoom, offsetY: 0 }; this.zoom = CAMERA.zoom; this.overview = false; this.focusFleet = false; this.focusVortex = false; this.pan = { x: 0, y: 0 }; this.unit = 26;
    this.navigation=new P45Navigation();this.pan=this.navigation.offset;
    this.snapshots = new SnapshotBuffer(); this.walker = new LocalWalker();this.landClient=new LandClient({walkShoreBanks,frameInstalls:true}); this.cameraReady = false;
    this.reducedMotion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    this.presentation=new PresentationSettings({cinematic:!this.reducedMotion});
    this.width = 0; this.height = 0; this.state = null; this.before = null; this.received = 0; this.selected = 'azure-helm';
    this.water = new WaterSurface({useWorker,nativeWater}); this.frameMs = 0;this.targetFrameMs=1000/maxFps;
    this.resize = () => {
      const bounds = target.getBoundingClientRect(), dpr = this.presentation.pixelRatio(globalThis.devicePixelRatio || 1);
      this.width = bounds.width; this.height = bounds.height; this.dpr = dpr;
      target.width = Math.round(bounds.width * dpr); target.height = Math.round(bounds.height * dpr);
      this.lightOverlay = this.vignetteOverlay = null;
    };
    this.observer = new ResizeObserver(this.resize); this.observer.observe(target); this.resize();
  }
  dispose() { this.floorVisibilityCache=null;this.minimapTerrain?.dispose();this.releaseControls=null;this.landClient?.dispose();this.selectedItemSlot=null;this.cameraDisposed=true;this.refreshAim=this.p45Controls=this.pointerAimCache=null;this.navigation.reset(); this.aimRecipes?.clear();this.waterOccluders?.clear();this.deckLeaks?.dispose();this.deckLeakFrames=null;this.waterMasks=null;this.splashFrames=null;this.activeWaterMask=null;this.aimTargets=this.aimTargetsFrame=null;this.releasePerspective(); this.equipment?.dispose(); this.observer.disconnect(); this.wrecks.dispose(); this.damageEffects.dispose(); this.painter.dispose(); this.outfitPainter?.dispose?.(); this.water.dispose(); this.lightOverlay = this.vignetteOverlay = null; this.blueprints.clear(); this.fittingObjects.clear(); this.deckGeometry=null; }
  async loadEquipment(){this.equipment??=new RigidEquipment(this.outfitPainter?.renderer,{modelsOnly:this.modelsOnly});}
  async enableCameras(onFailure=()=>{},{createPerspective}={}){
    this.releasePerspective();this.cameraFailed=false;
    this.cameraFailure=message=>{this.cameraError=message;this.cameraFailed=true;this.cameraSelection=(this.cameraSelection??0)+1;this.cameraRequested=null;this.releaseControls?.();const c=this.cameraController;if(c){c.ragdoll=false;c.ragdollReturn=c.saved=null;c.select('p45',performance.now()/1000);c.transition=null;this.cameraPose=c.sample(performance.now()/1000);}this.releasePerspective();onFailure(message);};
    this.cameraController=new CameraController({modelsOnly:this.modelsOnly});this.cameraController.cardinal=this.cardinalCamera;this.cameraController.configure(this.presentation.value);
    this.perspectiveLifecycle=new LazyPerspective({
      create:createPerspective??(async current=>{const {PerspectiveRenderer}=await import('../../fishing/src/perspective-renderer.mjs');return current()&&!this.cameraDisposed?new PerspectiveRenderer(this,this.cameraController,this.cameraFailure):null;}),
      onReady:view=>{this.perspective=view;if(this.cameraController.mode!=='p45')this.cameraController.resumePerspective(performance.now()/1000);},
      onRelease:()=>{this.perspective=null;},
      onFailure:error=>this.cameraFailure('Perspective unavailable: '+error.message+(this.modelsOnly?'':'. Using P45.'))
    });return !this.cameraDisposed;
  }
  releasePerspective(){this.standbyFrame=null;this.perspectivePreparing=false;if(this.perspectiveLifecycle){if(this.perspectiveLifecycle.value||this.perspectiveLifecycle.job||this.perspectiveLifecycle.retiring)this.perspectiveLifecycle.release();}else{this.perspective?.dispose();this.perspective=null;}}
  async preloadPerspective(){
    if(!this.cardinalCamera||this.cameraDisposed)return false;
    const view=await this.perspectiveLifecycle.ensure();
    if(!view||this.cameraDisposed)return false;
    if(!this.cameraRequested&&this.cameraController.mode==='p45')this.standbyPerspective();
    return true;
  }
  standbyPerspective(){if(this.cardinalCamera){if(!this.perspective)return;this.perspective.canvas.style.opacity='0';if(this.perspectiveLifecycle)this.perspectiveLifecycle.standby=true;}else this.releasePerspective();}
  maintainPerspective(start){
    const frame=this.standbyFrame,view=this.perspective;
    if(!frame||!view||!this.cardinalCamera||this.entryLoading||this.cameraDisposed||this.cameraRequested||this.perspectivePreparing||this.cameraController?.transition||this.cameraController?.mode!=='p45'||this.overview||this.refitting||globalThis.document?.hidden)return;
    if(frame.now-(this.standbyAt??-Infinity)<100||performance.now()-start+2>this.targetFrameMs)return;
    this.standbyAt=frame.now;
    try{view.prepareStandby?.(frame);}catch(error){this.cameraFailure('Perspective preparation failed: '+error.message+'. Using P45.');}
  }
  get cameraLoading(){return Boolean(this.perspectivePreparing||this.perspectiveLifecycle?.loading);}
  get cameraInputLocked(){return Boolean(this.cameraController?.transition&&!this.perspectivePreparing);}
  setCameraMode(mode){
    if(this.modelsOnly&&mode==='p45')mode='aligned';
    if(!['p45','third',...(this.cardinalCamera?['aligned']:[])].includes(mode))throw Error('Unknown camera mode.');
    const c=this.cameraController;if(!c||c.ragdoll||this.cameraDisposed)return Promise.resolve(false);
    this.releaseControls?.();if(mode!=='p45'){this.cameraFailed=false;this.cameraError=null;}
    const selection=this.cameraSelection=(this.cameraSelection??0)+1;this.cameraRequested=null;this.overview=false;this.cameraRequestAt=performance.now();this.cameraHandoffAt=this.cameraSettledAt=null;
    if(this.modelsOnly){
      if(c.mode!==mode)c.select(mode,performance.now()/1000);
      if(this.perspective)return Promise.resolve(true);
      this.perspectivePreparing=true;this.perspectivePrepareAt=performance.now();
      return this.perspectiveLifecycle.ensure().then(view=>Boolean(view&&selection===this.cameraSelection&&!this.cameraDisposed));
    }
    if(mode==='p45')this.perspectivePreparing=false;if(this.perspectiveLifecycle)this.perspectiveLifecycle.standby=false;
    if(mode!=='p45'&&this.perspective&&this.cardinalCamera&&c.mode==='p45'){this.perspectiveLifecycle.reuses++;this.cameraRequested=mode;c.preferred=mode;this.perspectivePreparing=true;this.perspectivePrepareAt=performance.now();return Promise.resolve(true);}
    if(mode==='p45'||this.perspective){c.select(mode,performance.now()/1000);if(!this.perspective)this.releasePerspective();return Promise.resolve(true);}
    this.cameraRequested=mode;c.preferred=mode;
    return this.perspectiveLifecycle.ensure().then(view=>{
      if(selection!==this.cameraSelection||this.cameraDisposed||!view)return false;
      this.perspectivePreparing=this.cardinalCamera;this.perspectivePrepareAt=performance.now();if(c.chart||this.overview||this.refitting)return false;if(!this.cardinalCamera){this.cameraRequested=null;c.select(mode,performance.now()/1000);}return true;
    });
  }
  configurePresentation(patch){this.presentation.update(patch);if(this.worldLights&&typeof patch.worldLighting==='boolean')this.worldLights.field.enabled=patch.worldLighting;this.cameraController?.configure(this.presentation.value);this.resize();return this.presentation.value;}
  cycleCameraMode(){const c=this.cameraController;return c&&!c.ragdoll?this.setCameraMode(c.nextMode(this.cameraRequested??c.mode)):Promise.resolve(false);}
  toggleChart(){if(this.cameraController?.ragdoll)return;this.releaseControls?.();this.cameraSelection=(this.cameraSelection??0)+1;this.cameraRequested=null;this.perspectivePreparing=false;this.overview=!this.overview;this.chartView=null;this.cameraController?.setChart(this.overview,performance.now()/1000);if(this.overview)this.standbyPerspective();}
  get allowBodyOverview(){return this.cameraController?.chart===true;}
  cameraInput(forward,right,station){const input=this.perspectiveActive&&this.cameraController.mode==='third'&&!this.overview?cameraRelativeInput(this.cameraPose?.yaw??this.cameraController.yaw,forward,right,station):null,a=this.state?.crew.find(a=>a.id===this.selected);return a?.terrainSupport?this.landClient.movement(a,input??{moveX:right,moveY:forward}):input;}
  cameraLook(dx,dy){this.cameraController?.look(dx,dy);}
  cameraZoom(delta){if(this.p45Columns&&this.cameraController?.mode==='aligned'&&!this.overview)return;if(this.cardinalCamera&&this.cameraController?.mode!=='third'&&!this.overview)this.zoom=clamp(this.zoom*Math.exp(-delta*.001),this.zoomLimits.minimum,this.zoomLimits.maximum);else this.cameraController?.zoom(delta);}
  get perspectiveActive(){return Boolean(this.perspective&&this.cameraPose?.opacity>.5&&!this.overview&&!this.refitting);}
  renderAlternate(frame){
    this.standbyFrame=frame;
    const c=this.cameraController;if(!c)return false;if(this.cameraFailed){this.cameraPose=c.sample(frame.now/1000);return false;}
    c.p45Distance=Math.max(4,this.height/(2*Math.tan(this.presentation.value.fov*Math.PI/360)*frame.u));
    if(!this.entryLoading)c.observe({id:frame.state.id,time:frame.state.time,phase:this.cameraConnected===false?'offline':frame.state.phase,actor:frame.state.crew.find(a=>a.id===this.selected)},frame.now/1000);
    if(c.ragdoll){this.overview=false;this.refitting=false;}
    this.cameraPose=c.sample(frame.now/1000);
    if(c.mode==='third'&&!c.transition&&!this.perspectivePreparing&&this.cameraRequestAt!=null&&this.cameraSettledAt==null)this.cameraSettledAt=performance.now();
    if(this.cinematicView){this.overview=false;this.refitting=false;this.cameraPose={...this.cameraPose,mode:'third',opacity:this.cinematicView.opacity};}
    if(this.cameraRequested&&!this.perspective&&!this.entryLoading&&!this.overview&&!this.refitting&&this.perspectiveLifecycle?.loading){
      try{this.perspectiveLifecycle.job.view?.prepareWhileWarming?.(frame);}
      catch(error){this.cameraFailure('Perspective preparation failed: '+error.message);return false;}
    }
    if(this.overview||this.refitting||this.cameraPose.opacity<=0&&c.mode==='p45'&&!this.perspectivePreparing){
      if(this.overview||this.refitting||!this.cameraRequested)this.standbyPerspective();return false;
    }
    if(!this.perspective){void this.perspectiveLifecycle?.ensure();this.cameraPose={...this.cameraPose,mode:'p45',opacity:0};return false;}
    try{
      if(this.perspectiveLifecycle)this.perspectiveLifecycle.standby=false;
      if(this.perspectivePreparing&&!this.modelsOnly)this.cameraPose={...c.target('p45'),mode:'third',p45Mix:1,opacity:0};
      this.perspective.render(frame,this.cameraPose);
      if(this.perspectivePreparing){
        const world=this.perspective.coast?.world,stats=world?.stats;
        if(stats?.error)throw Error(stats.error);
        // Open water can have a fully prepared view without a nearby terrain mesh.
        if(this.perspective.sceneReady!==false&&stats?.ready&&world.readyNear(this.perspective.eye)){
          this.releaseControls?.();this.perspectivePreparing=false;
          const requested=this.cameraRequested??'third';this.cameraRequested=null;
          this.cameraHandoffAt=performance.now();if(!this.modelsOnly)c.select(requested,frame.now/1000);
        }else if(frame.now-this.perspectivePrepareAt>60000)throw Error('Nearby 3D scenery did not finish loading: '+JSON.stringify(stats));
      }
      if(!this.perspectivePreparing&&!this.perspective.presented&&this.perspective.sceneReady===false){c.resumePerspective(frame.now/1000);this.cameraPose.opacity=0;this.perspective.canvas.style.opacity='0';return false;}
      return this.cameraPose.opacity>=1;
    }
    catch(error){this.cameraFailure((this.modelsOnly?'3D view unavailable: ':'Perspective returned to P45: ')+error.message);return false;}
  }
  update(state, selected, now = performance.now()) {
    this.before = this.state; this.state = state; this.selected = selected; this.received = now;
    if(state.spotting){const visibility=state.ships.map(s=>s.id).concat(state.crew.map(c=>c.id)).sort().join(',');if(this.spottingVisibility!==visibility){this.snapshots.reset();this.spottingVisibility=visibility;}}
    this.landClient.source(state.map.coast?.land);this.landClient.setPlacements(state.landPlacements);const a=state.crew.find(a=>a.id===selected),ship=state.ships.find(s=>s.team===a?.team);this.landClient.update(a?.worldPosition??ship,state.landDoors);this.walker.land=this.landClient.world;
    this.snapshots.push(state, now); this.walker.update(state, selected, now);
    for (const ship of state.ships) this.sinkingTimeline.push(ship, now);
  }
  setLocalInput(input, now = performance.now()) { this.walker.setInput(input, now); }
  inputSent(sequence, now = performance.now(), input) { this.walker.sent(sequence, now, input); }
  followPlayer() {
    this.cinematicTarget=this.cinematicView=this.cinematicZoom=null;
    this.cameraReady=false;this.p45Controls?.clear?.();this.navigation.reset();this.pan=this.navigation.offset;
    this.overview=false;
    if(this.cameraController?.chart)this.cameraController.setChart(false,performance.now()/1000);
    this.focusFleet=this.focusVortex=false;this.zoom=CAMERA.zoom;
  }
  panCamera(dx,dy){
    if(this.overview)return;
    if(this.refitting){this.pan.x-=dx/(this.unit*this.camera.zoom);this.pan.y+=dy/(this.unit*this.camera.zoom);return;}
    this.navigation.drag(dx,dy,{width:this.width,height:this.height,unit:this.unit,zoom:this.camera.zoom,weaponRange:this.cameraWeaponRange??0});
  }
  objectsFor(ship) {
    if (!ship) return [];
    let entry = this.fittingObjects.get(ship.id);
    if (!entry || entry.revision !== `${shipRevision(ship)}:${ship.damageRevision ?? 0}`) {
      entry = { revision: `${shipRevision(ship)}:${ship.damageRevision ?? 0}`, objects: shipObjects(ship).filter(o=>!o.collisionOnly) }; this.fittingObjects.set(ship.id, entry);
    }
    return entry.objects;
  }
  assemblyFor(ship){
    let assembly=this.blueprints.get(ship.id);
    if(!assembly||assembly.revision!==shipRevision(ship)){
      const parts=createCaravelBlueprint(ship);
      assembly={revision:shipRevision(ship),parts,decks:parts.filter(p=>p.kind==='deck'),objects:parts.filter(p=>p.kind!=='deck'),deckHeights:deckHeightIndex(parts)};
      this.blueprints.set(ship.id,assembly);
    }
    return assembly;
  }
  prewarmGeometry(ships,{now=()=>performance.now(),milliseconds=2}={}){
    const start=now(),kinds=new Set();let assemblies=0,decks=0;
    for(const ship of ships){
      if(ship.phase==='sinking'||now()-start>=milliseconds)continue;
      const p=this.project(ship.x,ship.y),radius=this.unit*this.camera.zoom*(shipClass(ship).length+4);
      if(!screenBoundsVisible(this,p.x-radius,p.y-radius,p.x+radius,p.y+radius,Math.min(this.width,this.height)*.25))continue;
      const prior=this.blueprints.get(ship.id);if(prior?.revision!==shipRevision(ship)&&assemblies>=1)continue;
      const assembly=this.assemblyFor(ship);if(prior!==assembly)assemblies++;
      if(!assembly.deckGeometry){assembly.deckGeometry=new DeckGeometry(assembly.parts,assembly.deckHeights);if(now()-start>=milliseconds)break;}
      for(const part of assembly.decks){
        const entry=assembly.deckGeometry.entries.get(part),scale=ship.visualScale??1;
        if(entry.heading===ship.heading&&entry.scale===scale)continue;
        if(decks>=8||now()-start>=milliseconds)break;
        assembly.deckGeometry.get(part,ship.heading,scale);decks++;
      }
      for(const piece of assembly.objects){if(kinds.size>=32)break;kinds.add(piece.kind);}
    }
    const surfaces=this.painter.prewarm(kinds,{milliseconds:Math.max(0,milliseconds-(now()-start)),limit:2,now});
    this.geometryWarmup={assemblies,decks,surfaces,milliseconds:now()-start};
  }
  project(x, y, z = 0, output = {}) {
    if(this.overview&&this.chartView){const v=this.chartView;output.x=v.left+x*v.scale;output.y=v.top+(v.mapHeight-y)*v.scale;return output;}
    const u = this.unit * this.camera.zoom;
    output.x = this.width / 2 + (x - this.camera.x) * u - z * u * .5;
    output.y = this.height * .53 + this.camera.offsetY - (y - this.camera.y) * u - z * u * .5;
    return output;
  }
  unproject(x, y) { if(this.overview&&this.chartView){const v=this.chartView;return {x:clamp((x-v.left)/v.scale,0,v.mapWidth),y:clamp(v.mapHeight-(y-v.top)/v.scale,0,v.mapHeight)};}if(this.perspectiveActive)return this.perspective.ground(x,y); const u = this.unit * this.camera.zoom; return { x: this.camera.x + (x - this.width / 2) / u, y: this.camera.y - (y - this.height * .53 - this.camera.offsetY) / u }; }
  pointerAim(point,pick){
    const prior=this.pointerAimCache,c=this.camera;
    if(prior&&prior.frame===this.viewShips&&prior.x===point.x&&prior.y===point.y&&prior.cx===c.x&&prior.cy===c.y&&prior.zoom===c.zoom&&prior.offset===c.offsetY&&prior.pose===this.cameraPose)return prior.value;
    const value=pick(point.x,point.y);this.pointerAimCache={frame:this.viewShips,x:point.x,y:point.y,cx:c.x,cy:c.y,zoom:c.zoom,offset:c.offsetY,pose:this.cameraPose,value};return value;
  }
  seaLevelAt(point) { const world=this.landClient?.world;if(Number.isFinite(point.z)&&world){const plane=world.waterPlane(point);if(plane&&!(this.water.nativeWater&&plane[5]===7))return plane[4];if(!plane&&world.underground(point))return -1000;}return this.viewState?.oceanEffects ? sampleOceanEffects(point, this.oceanTime, this.viewState.oceanEffects).height : 0; }
  netAimPreview({state,player,playerWorld}){
    if(state.phase!=='live'||this.overview||this.refitting||!this.localAim||!player||player.dead||player.water||player.knockdown||player.restrained||player.stationId||equippedUtility(player)!=='net'||(player.abilities?.netCharges??MAX_NET_CHARGES)<=0||this.selectedItemSlot?.()!==3||this.netPreviewBlocked?.())return null;
    const time=this.oceanTime??state.time,seaLevel=(p,age)=>state.oceanEffects?sampleOceanEffects(p,time+age,state.oceanEffects).height:0;
    return {...netWaterLanding(heroProjectileAim(playerWorld,this.localAim,player.facing),seaLevel),seaLevel};
  }
  aimCrew(ray,point,player){
    if(player?.stationId||![1,2].includes(player?.itemSlot??1))return point;
    let closest=point?Math.hypot(point.x-ray.origin.x,point.y-ray.origin.y,point.z-ray.origin.z)/Math.hypot(ray.direction.x,ray.direction.y,ray.direction.z):Infinity;
    for(const actor of (this.viewState??this.state)?.crew??[]){
      if(actor.dead||actor.water||actor.team===player.team)continue;
      const home=this.viewShips.find(s=>s.team===actor.team),ship=this.viewShips.find(s=>s.id===actor.supportShipId)??home;if(!ship)continue;
      if(!this.perspectiveActive&&!constructionCrewVisible(actor,ship,player))continue;
      const p=this.crewPosition(actor,home,this.terrainAlpha??1),body=crewBody(actor),z=p.z+body.height/2;
      const t=rayBox({x:ray.origin.x-p.x,y:ray.origin.y-p.y,z:ray.origin.z-z},ray.direction,{x:body.radius,y:body.radius,z:body.height/2});
      if(t!==null&&t<closest){closest=t;point={x:ray.origin.x+ray.direction.x*t,y:ray.origin.y+ray.direction.y*t,z:ray.origin.z+ray.direction.z*t};}
    }return point;
  }
  landStatus(){
    const actor=this.state?.crew.find(a=>a.id===this.selected);
    if(!actor?.terrainSupport)return null;
    const land=this.landClient,p=actor.worldPosition;
    const missing=this.entryLoading&&p&&land.geometry?.query(p.x-.9,p.y-.9,p.x+.9,p.y+.9).missing;
    return {landError:land.error,landLoading:!land.world||land.placementLoading||missing||land.blocked||actor.landLoading||this.walker.actor?.landLoading};
  }
  landInteraction(actor){
    const world=this.landClient.world,p=actor?.worldPosition;if(!world||!actor?.terrainSupport||actor.dead||actor.knockdown)return null;const d=world.interaction(p);if(!d)return null;return {id:d.id,kind:'land-door',world:true,x:d.x,y:d.y,z:d.z,stand:{x:d.x,y:d.y},label:d.kind==='door'?'Door':d.kind==='descend'?'Passage':d.kind==='ladder'?'Ladder':'Rope exit',action:d.restricted?'Locked / restricted':d.kind==='door'?world.open(d.id,d.data)?'E · Close door':'E · Open door':d.kind==='descend'?'E · Descend':'E · Climb up',near:true};
  }
  pickLand(x,y){
    const world=this.landClient.world;if(!world)return null;let start,end;
    if(this.perspectiveActive){const r=this.perspective.ray(x,y).ray;start={x:r.origin.x,y:-r.origin.z,z:r.origin.y};end={x:start.x+r.direction.x*150,y:start.y-r.direction.z*150,z:start.z+r.direction.y*150};}
    else{const zero=this.unproject(x,y);start={x:zero.x+100,y:zero.y-100,z:200};end={x:zero.x-10,y:zero.y+10,z:-20};}
    const actor=this.state.crew.find(a=>a.id===this.selected),p=actor?.worldPosition,maxHeight=p&&world.ceiling(p)!==null?p.z+.3:Infinity;const hit=world.ray(start,end,{maxHeight});if(hit?.kind!=='floor')return null;return {...hit.point,surfaceId:hit.id,space:'land'};
  }
  aimAt(x,y){
    const player=(this.viewState??this.state)?.crew.find(a=>a.id===this.selected),own=(this.viewShips??[]).find(s=>s.team===player?.team);
    if(this.perspectiveActive){const point=this.perspective.pick(x,y,(owner,p)=>!(owner.shipId===own?.id&&owner.object?.id===player?.stationId)&&waterAppearance(p.z-this.seaLevelAt(p)).alpha>=.02)?.point??this.perspective.ground(x,y),r=this.perspective.ray(x,y).ray;return this.aimCrew({origin:{x:r.origin.x,y:-r.origin.z,z:r.origin.y},direction:{x:r.direction.x,y:-r.direction.z,z:r.direction.y}},point,player);}
    const zero=this.unproject(x,y),ray={origin:{x:zero.x+100,y:zero.y-100,z:200},direction:{x:-.5,y:.5,z:-1}};
    let closest=Infinity,point=null;
    const accept=t=>{if(t!==null&&t<closest){closest=t;point={x:ray.origin.x+ray.direction.x*t,y:ray.origin.y+ray.direction.y*t,z:ray.origin.z-t};}};
    if(this.aimTargetsFrame!==this.viewShips)this.prepareAimTargets();
    for(const target of this.aimTargets){
      const {ship,piece}=target;if(ship.id===own?.id&&piece.objectId===player?.stationId)continue;
      if(target.deck){const {c,s,z,low}=target,dx=ray.origin.x-ship.x,dy=ray.origin.y-ship.y;accept(rayBox({x:dx*c+dy*s-piece.x,y:-dx*s+dy*c-piece.y,z:ray.origin.z-(z+low)/2},{x:ray.direction.x*c+ray.direction.y*s,y:-ray.direction.x*s+ray.direction.y*c,z:-1},{x:.5,y:.5,z:(z-low)/2}));}
      else if(target.mortar)accept(this.equipment.pick(ray,target.point,target.heading,target.pitch));
      else accept(pickPreparedRecipe(ray,target.prepared));
    }
    let water={...zero,z:0};for(let i=0;i<4;i++){const z=this.seaLevelAt(water);water={x:zero.x+z*.5,y:zero.y-z*.5,z};}
    const world=this.landClient.world,p=player?.worldPosition,maxHeight=p&&world?.ceiling(p)!==null?p.z+.3:Infinity,land=world?.ray(ray.origin,{x:ray.origin.x+ray.direction.x*220,y:ray.origin.y+ray.direction.y*220,z:-20},{maxHeight});if(land)accept(land.t*220);
    if(this.underground&&p){const z=world?.waterLevel(p)??p.z;water={x:zero.x+z*.5,y:zero.y-z*.5,z};if(!land)accept(200-z);}else if(!world?.underground(water))accept(200-water.z);return this.aimCrew(ray,point??water,player);
  }
  prepareAimTargets(){
    this.aimTargetsFrame=this.viewShips;this.aimTargets=[];if(this.underground)return;
    const viewer=(this.viewState??this.state)?.crew.find(a=>a.id===this.selected);
    for(const ship of this.viewShips??[]){
      if(ship.phase!=='sailing')continue;
      const weapons=new Map(allWeapons(ship).map(w=>[w.id,w])),mortars=new Map((ship.mortars??[]).map(w=>[w.id,w])),assembly=this.assemblyFor(ship);
      const parts=assembly.parts,c=Math.cos(ship.heading),s=Math.sin(ship.heading);
      for(const piece of parts){
        if(!constructionPieceVisible(piece,ship,viewer))continue;
        if(piece.kind==='deck'){this.aimTargets.push({ship,piece,deck:true,c,s,z:piece.z+(ship.heave??0),low:(piece.thickness?piece.z-piece.thickness:piece.z>.9?.85:0)+(ship.heave??0)});continue;}
        if(piece.kind==='pirate-heavy-mortar'){
          const gun=mortars.get(piece.objectId);if(gun&&this.equipment&&componentOperational(ship,gun.id,'mortar'))this.aimTargets.push({ship,piece,mortar:true,point:{...deckToWorld(ship,piece),z:piece.z+(ship.heave??0)},heading:ship.heading+(piece.rotation??0)*Math.PI/180+gun.yaw,pitch:gun.pitch??0});continue;
        }
        const source=this.painter.models.get(piece.kind);if(!source)continue;
        const weapon=weapons.get(piece.objectId),pitch=Math.round((weapon?.pitch??0)*100)/100;let compiled=source;
        if(weapon&&pitch){
          this.aimRecipes??=new Map();const key=piece.kind+':'+pitch;let cached=this.aimRecipes.get(key);
          if(cached?.source!==source){compiled=compileSurfaceModel(weaponModelAtPitch(source.model,piece.kind,pitch));if(this.aimRecipes.size>=64)this.aimRecipes.delete(this.aimRecipes.keys().next().value);this.aimRecipes.set(key,{source,compiled});}else compiled=cached.compiled;
        }
        compiled.pickParts??=compiled.parts.map(p=>p.part);
        this.aimTargets.push({ship,piece,prepared:prepareRecipePick(ship,piece,compiled.model,compiled.pickParts,ship.heading+piece.rotation*Math.PI/180+(weapon?.yaw??0))});
      }
    }
  }
  weaponAim(ship,weapon){
    if(!this.localAim)return weapon.aim;
    const kind=weaponKind(ship,weapon),preview={...weapon};
    const state=this.viewState??this.state,world={time:this.oceanTime??state.time,ships:this.viewShips??state.ships,environment:{effectsAt:()=>state.oceanEffects}};
    return aimWeapon(world,ship,preview,kind,{aimX:this.localAim.x,aimY:this.localAim.y,aimZ:this.localAim.z},kind==='mortar'?Math.PI:kind==='cannon'?.65:state.mode==='fishing'?1.4:1.1);
  }
  walkPoint(x,y){
    const actor=this.state?.crew.find(c=>c.id===this.selected),ship=(this.viewShips??this.state?.ships??[]).find(s=>s.team===actor?.team);
    if(!ship?.layout?.construction)return this.unproject(x,y);
    const z=deckElevation(actor.local,ship)+(ship.heave??0),zero=this.unproject(x,y);if(!zero)return null;
    if(this.perspectiveActive)return this.perspective.deckPoint(x,y,z);
    return {x:zero.x+z*.5,y:zero.y-z*.5,z:z-(ship.heave??0)};
  }
  pickObject(x, y) {
    if (!this.state) return null;
    const actor = this.state.crew.find(c => c.id === this.selected), ship = (this.viewShips ?? this.state.ships).find(s => s.team === actor?.team);
    if (!ship || actor?.dead || ship.phase !== 'sailing') return null;
    if(this.perspectiveActive){const hit=this.perspective.pick(x,y);return hit?.type==='object'&&hit.shipId===ship.id?hit.object:null;}
    return this.objectsFor(ship).filter(o => o.kind !== 'decoration'&&constructionPieceVisible({...o,kind:o.model??o.kind},ship,actor)&&constructionPointVisible({...localToWorld(ship,o),z:o.z+(ship.heave??0)},ship,actor)).map(object => {
      const w = localToWorld(ship, object), p = this.project(w.x, w.y, object.z + (ship.heave ?? 0));
      const area = interactionArea(object), floor = localToWorld(ship, area), pad = this.project(floor.x, floor.y, area.z + (ship.heave ?? 0));
      return { object, distance: Math.min(Math.hypot(p.x - x, p.y - y), Math.hypot(pad.x - x, pad.y - y)) };
    }).filter(hit => hit.distance < 20).sort((a, b) => a.distance - b.distance)[0]?.object ?? null;
  }
  objectScreenPosition(id) {
    const actor = this.state?.crew.find(c => c.id === this.selected), ship = this.viewShips?.find(s => s.team === actor?.team), object = this.objectsFor(ship).find(o => o.id === id);
    if (!ship || !object || actor?.dead || ship.phase !== 'sailing') return null;
    const area = interactionArea(object), world = localToWorld(ship, area); return this.perspectiveActive?this.perspective.project({...world,z:area.z+(ship.heave??0)}):this.project(world.x, world.y, area.z + (ship.heave ?? 0));
  }
  frame(now, dt = 1 / 60) {
    if(globalThis.document?.hidden)return;
    const start=performance.now();
    const mode=this.cameraController?.mode??'p45';
    if(this.sampleMode!==mode){this.frameSamples=[];this.sampleMode=mode;}
    try{this.landClient?.installNextSector();return this.drawFrame(now,dt);}finally{
      this.worldLights?.finishFrame?.(now);
      this.maintainPerspective(start);this.frameMs=performance.now()-start;this.frameSamples??=[];this.frameSamples.push(this.frameMs);if(this.frameSamples.length>600)this.frameSamples.shift();
      if(!this.overview&&!this.cameraController?.transition)this.presentation?.observe(Math.max(this.frameMs,dt*1000-Math.max(0,this.targetFrameMs-1000/60),this.perspective?.gpuTimer?.milliseconds??0),dt,{waterVisible:!this.perspectiveActive,waterActive:Boolean(this.viewState?.oceanEffects?.waves?.some(w=>Math.abs(w.amplitude)>1e-5)||this.viewState?.oceanEffects?.vortex),workMilliseconds:this.frameMs});
      if(this.onCameraFrame&&(!this.statsAt||now-this.statsAt>1000)){this.statsAt=now;this.onCameraFrame(this.perspective?.stats());}
    }
  }
  drawFrame(now, dt = 1 / 60) {
    this.equipment?.beginFrame();
    const start = performance.now(), { ctx } = this;
    this.renderWork=null;
    if(this.dpr!==this.presentation.pixelRatio(globalThis.devicePixelRatio||1))this.resize();
    this.painter.viewport = { ctx, width: this.width, height: this.height };
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    if (!this.state) { ctx.fillStyle = '#0a2632'; ctx.fillRect(0, 0, this.width, this.height); return; }
    const { state, before, alpha } = this.snapshots.sample(now);
    this.terrainAlpha=alpha;
    this.viewBefore = before; this.viewState = state;
    this.frameCrewById=new Map(state.crew.map(c=>[c.id,c]));
    this.frameBeforeCrew=new Map(before.crew.map(c=>[c.id,c]));
    this.frameBeforeShips=new Map(before.ships.map(s=>[s.id,s]));
    const authoritative = this.frameCrewById.get(this.selected);
    const candidate = authoritative?.water||authoritative?.krakenMotion||authoritative?.flight||authoritative?.supportShipId&&authoritative.supportShipId!==authoritative.team||authoritative?.sharkForm ? null : this.walker.sample(now);
    const predicted=candidate?.team===authoritative?.team&&Boolean(candidate?.terrainSupport)===Boolean(authoritative?.terrainSupport)&&candidate?.respawnSerial===authoritative?.respawnSerial?candidate:null,player=predicted??authoritative,team=player?.team??'azure';
    const bodyFollow = Boolean(player?.krakenMotion||player?.water?.carrierId)&&!this.cinematicTarget;
    if (bodyFollow && !this.allowBodyOverview) { this.overview = this.focusFleet = this.focusVortex = false; this.navigation.reset();this.pan=this.navigation.offset; }
    this.predictedPlayer = predicted;
    if(this.overview){this.drawPixelMap(state,player);this.drawMinimap(state,state.ships);this.frameMs=performance.now()-start;return;}
    const oceanTime = before.time + (state.time - before.time) * alpha;
    this.oceanTime = oceanTime;
    this.outfitPainter?.beginFrame?.(state.crew, oceanTime * 1000, state.id, alpha<1?this.frameBeforeCrew:undefined);
    const ships = state.ships.map(s => {
      const old = this.frameBeforeShips.get(s.id) ?? s;
      const teleport = Math.hypot(s.x - old.x, s.y - old.y) > 10;
      const sinking = s.phase === 'sinking' ? this.sinkingTimeline.sample(s, now) : 0;
      const visual = sinkingVisual({ ...s, sinking });
      const x = teleport ? s.x : old.x + (s.x - old.x) * alpha, y = teleport ? s.y : old.y + (s.y - old.y) * alpha;
      const heave = ['sailing','defeated'].includes(s.phase) && state.oceanEffects ? sampleOceanEffects({ x, y }, oceanTime, state.oceanEffects).height : 0;
      return { ...s, x, y, heave,
        heading: teleport ? s.heading : old.heading + angleDelta(s.heading - old.heading) * alpha, sinking, visualPose: visual, visualScale: visual.scale, visualSink: visual.sink + heave, visualOpacity: visual.opacity };
    });
    const own = ships.find(s => s.team === team), enemy = ships.find(s => s.team !== team);
    this.viewShips = ships;
    this.deckLeakFrames=(this.deckLeaks??=new DeckLeakGeometry()).prepare(ships,oceanTime,p=>this.seaLevelAt(p));
    this.frameShipsByTeam=new Map();for(const ship of ships)if(!this.frameShipsByTeam.has(ship.team))this.frameShipsByTeam.set(ship.team,ship);
    const shipIds=new Set(ships.map(s=>s.id));
    for(const cache of [this.blueprints,this.fittingObjects,this.waterOccluders])if(cache)for(const id of cache.keys())if(!shipIds.has(id))cache.delete(id);
    this.waterMasksReady=false;
    this.splashFrames=new Map();
    this.prepareViewEntities?.({state,before,alpha,now});
    const nearby = !this.cinematicTarget && this.focusFleet && enemy && Math.hypot(enemy.x - own.x, enemy.y - own.y) < 65;
    const playerWorld = this.crewPosition(player, own, alpha);this.floorVisibility=(this.resolveFloorVisibility??floorVisibility)(player,playerWorld,this.landClient.world,this.floorVisibilityCache);this.viewLandFloor=this.floorVisibility.floor;this.underground=this.water.nativeWater&&(player.terrainSupport||player.water)?this.viewLandFloor>7:Boolean((player.terrainSupport||player.water)&&this.viewLandFloor>7||this.landClient.world?.underground(playerWorld));this.nativeFloorItems=[];this.nativeRedraws=[];
    this.audioPose={position:{...playerWorld,z:(playerWorld.z??0)+.9},yaw:this.cameraController?.mode==='third'&&!this.overview?(this.cameraPose?.yaw??this.cameraController.yaw):0,pitch:this.cameraController?.mode==='third'&&!this.overview?(this.cameraPose?.pitch??0):0};
    let focus = this.cinematicTarget ?? (nearby ? { x: own.x + (enemy.x - own.x) * .5, y: own.y + (enemy.y - own.y) * .5 } : playerWorld);
    const vortex = !this.cinematicTarget && this.focusVortex && state.oceanEffects?.vortex;
    if (vortex) {
      const dx = vortex.x - playerWorld.x, dy = vortex.y - playerWorld.y, ratio = Math.min(.5, 16 / Math.max(1, Math.hypot(dx, dy)));
      focus = { x: playerWorld.x + dx * ratio, y: playerWorld.y + dy * ratio };
    }
    const station = this.cinematicTarget?null:this.objectsFor(own).find(o => o.id === player.stationId);
    this.cameraWeaponRange=weaponCameraRange(station?.kind);
    const ordinaryP45=!this.overview&&!this.refitting&&!bodyFollow&&!this.cinematicTarget&&(this.cameraController?.mode??'p45')==='p45';
    if(ordinaryP45){
      if(this.pan!==this.navigation.offset){Object.assign(this.navigation.offset,this.pan);this.pan=this.navigation.offset;}
      const controls=this.p45Controls?.()??{};this.navigation.pointer=controls.pointer??null;
      this.navigation.step(dt,{width:this.width,height:this.height,unit:this.unit,zoom:this.camera.zoom,weaponRange:this.cameraWeaponRange,enabled:this.presentation.value.edgeScroll,...controls});
    }
    const follow = bodyFollow ? { x: playerWorld.x - playerWorld.z * .5, y: playerWorld.y + playerWorld.z * .5 } : { x: (this.refitting ? own.x + (this.width > 1050 ? 4 : 0) : focus.x) - (!this.cinematicTarget&&(player.terrainSupport||player.flight)?(focus.z??0)*.5:0) + this.pan.x,
      y: (this.refitting ? own.y : focus.y) + (!this.cinematicTarget&&(player.terrainSupport||player.flight)?(focus.z??0)*.5:0) + this.pan.y };
    if(this.p45Columns&&this.cameraController?.mode==='aligned'){
      this.camera.zoom=this.width/(this.p45Columns*this.unit);
      this.camera.x=playerWorld.x-playerWorld.z*.5;
      this.camera.y=playerWorld.y+playerWorld.z*.5;
      this.camera.offsetY=-.03*this.height;
      this.cameraReady=true;
    }else{
      this.zoom = clamp(this.zoom, this.zoomLimits.minimum, this.zoomLimits.maximum);
      const fit = nearby ? clamp(Math.min((this.width - (this.width > 1050 ? 400 : 50)) / ((Math.abs(enemy.x - own.x) + 20) * this.unit), (this.height - 340) / ((Math.abs(enemy.y - own.y) + 15) * this.unit)), this.zoomLimits.minimum, this.zoom) : this.zoom;
      const reloading = !this.reducedMotion && state.phase === 'live' && own.phase === 'sailing' && !player.dead && !player.moving
        && allWeapons(own).some(w => w.id === player.stationId && !w.loaded && w.reloading);
      const p45Scale=this.p45Scale??1,minimumZoom=(this.cardinalCamera?this.zoomLimits.minimum:combatZoomFloor(this.width,this.height,this.unit,station?.kind==='helm'?1.5:station?.kind==='lookout'?2.5:1))*p45Scale;
      const targetZoom = this.cinematicZoom ?? (this.refitting ? .9 : Math.max(minimumZoom,(this.cardinalCamera?fit:stationZoom(fit, station?.kind, reloading))*p45Scale));
      const blend = bodyFollow ? 1 : this.cameraReady ? 1 - Math.exp(-dt * CAMERA.followRate) : 1;
      const zoomBlend = 1 - Math.exp(-dt * CAMERA.zoomRate); this.cameraReady = true;
      this.camera.x += (follow.x - this.camera.x) * blend;
      this.camera.y += (follow.y - this.camera.y) * blend;
      this.camera.zoom += (targetZoom - this.camera.zoom) * zoomBlend;
      if(ordinaryP45)this.camera.zoom=Math.max(minimumZoom,this.camera.zoom);
      // Keep the aft deck usable above the character card on shorter windows.
      const deckOffset = this.cameraDeckOffset ?? (this.refitting ? 0 : Math.max(-135, Math.min(0, (this.height - 800) * .5) - 15));
      this.camera.offsetY += (deckOffset - this.camera.offsetY) * blend;
    }
    const u = this.unit * this.camera.zoom;
    this.painter.outlineView={focus:playerWorld,camera:this.camera,unit:u,width:this.width,height:this.height,time:now,seaLevelAt:p=>this.seaLevelAt(p)};
    this.interactor=authoritative?.terrainSupport?this.landInteraction(authoritative):authoritative?.itemSlot===3&&!authoritative.stationId?null:interactionTarget(authoritative,own,state,this.objectsFor(own));
    this.repairPreview=repairPreview({state,ship:own,actor:player,slot:this.selectedItemSlot?.(),aim:this.localAim,lookYaw:this.cameraController?.mode==='third'?this.cameraController.yaw:null,parts:this.assemblyFor(own).parts,blocked:this.overview||this.refitting||this.selectedItemSlot?.()!==3||this.netPreviewBlocked?.()});
    if(this.renderAlternate?.({state,before,alpha,now,dt,ships,player,playerWorld,own,u})||this.modelsOnly){
      if(this.entryLoading){this.frameMs=performance.now()-start;return;}
      this.drawMinimap(state, ships);
      this.frameMs=performance.now()-start;return;
    }
    if(!this.perspectiveActive)this.refreshAim?.();
    this.worldOverlays=[];
    this.renderWork={drawEntries:0,visibleCrew:0,culledProjectiles:0,culledSplashes:0};
    const previousShip = this.frameBeforeShips.get(own.id);
    const ownCurrent = own.ambientCurrent ?? own.current;
    const previousCurrent = previousShip?.ambientCurrent ?? previousShip?.current ?? ownCurrent;
    const current = { x: previousCurrent.x + (ownCurrent.x - previousCurrent.x) * alpha,
      y: previousCurrent.y + (ownCurrent.y - previousCurrent.y) * alpha };
    this.drawWaterSurface(state, { width: this.width, height: this.height, camera: this.camera, unit: this.unit,
      time: oceanTime, current, oceanEffects: state.oceanEffects,waterResolutionScale:this.presentation.water.scale });
    if(!this.nativeFloorItems.length)this.drawLighting();
    for (const ship of this.underground?[]:ships) this.drawWake(ship, now);
    // Submerged bodies must be covered by every deck, hull and deck fitting.
    if(!this.underground)this.drawWaterEntities?.({state,before,alpha,now,u});
    if(!this.underground)this.drawBloodClouds(state.bloodClouds??[]);
    for (const ship of ships) if (ship.phase !== 'sinking') this.wrecks.release(ship.id);
    const items = [...this.nativeFloorItems];
    const visibleShips = ships.filter(ship => { if(this.underground)return false; const p = this.project(ship.x, ship.y), radius = u * (shipClass(ship).length + 4); return p.x + radius >= 0 && p.x - radius <= this.width && p.y + radius >= 0 && p.y - radius <= this.height; });
    for (const ship of visibleShips) {
      if (ship.phase === 'sinking') {
        this.drawSinkingWater(ship);
        items.push({ depth: this.project(ship.x, ship.y).y, draw: () => this.wrecks.draw(ctx, ship, ship.visualPose, this) });
        continue;
      }
      const assembly=this.assemblyFor(ship);
      const opacity = ship.visualOpacity;
      if (opacity < .005) continue;
      assembly.geometry??=new ShipGeometry(assembly.parts,ship.id);
      const geometry=assembly.geometry;geometry.update(ship);
      const depth = piece => { const entry=geometry.place(piece,ship),w=entry.world; return this.project(w.x,w.y,0,entry.ground).y; };
      for (const piece of assembly.decks) if(constructionPieceVisible(piece,ship,player))items.push({layer:shipPieceLayer(piece,ship),depth:depth(piece),draw:()=>this.drawDeck(ship,piece,opacity)});
      const weapons=new Map(allWeapons(ship).map(w=>[w.id,w])),oars=new Map((ship.oars??[]).map(o=>[o.id,o]));
      const oldOars=new Map((this.frameBeforeShips.get(ship.id)?.oars??[]).map(o=>[o.id,o]));
      for (const piece of assembly.objects) {
        if(!constructionPieceVisible(piece,ship,player))continue;
        const entry=geometry.place(piece,ship),world=entry.world,isSail=entry.isSail;
        let kind = piece.kind, angle = entry.angle;
        if (isSail) { const sail = sailAppearance(ship, piece.objectId); angle += sail.trim; kind = sail.kind; }
        const weapon = weapons.get(piece.objectId);
        if (weapon) angle += weapon.yaw;
        if (piece.kind === 'rudder'||piece.kind==='construction-rudder-large') angle += ship.rudderAngle ?? 0;
        const anchor = this.project(world.x, world.y, surfaceZ(ship, piece.z),entry.anchor);
        const scale=u/32*ship.visualScale,model=this.painter.models.get(kind)?.model;
        if(model&&!screenBoundsVisible(this,anchor.x-model.options.x*scale,anchor.y-model.options.y*scale,anchor.x+(model.width-model.options.x)*scale,anchor.y+(model.height-model.options.y)*scale))continue;
        if(kind==='pirate-heavy-mortar'&&!spriteVisible(this,{size:128,x:64,y:96},anchor.x,anchor.y,scale))continue;
        const slot = entry.slot;
        let pose = weapon?{kind:'weapon',model:kind,pitch:Math.round((weapon.pitch??0)*100)/100}:null;
        if (oarModels[kind]) {
          const current = oars.get(piece.objectId), old = oldOars.get(piece.objectId) ?? current;
          pose = current ? oarPose(old.phase + (current.phase - old.phase) * alpha, old.effort + (current.effort - old.effort) * alpha) : oarPose();
        }
        if(kind==='pirate-heavy-mortar'){
          if(componentOperational(ship,piece.objectId,'mortar'))items.push({layer:shipPieceLayer(piece,ship),depth:this.project(world.x,world.y).y,equipment:{id:ship.id+':'+piece.objectId,name:kind,heading:angle,pitch:weapon?.pitch??0},draw:()=>this.equipment?.draw(ctx,kind,angle,weapon?.pitch??0,anchor.x,anchor.y,u/32*ship.visualScale,opacity,ship.id+':'+piece.objectId)});continue;
        }
        const damage = brokenRoles(ship, piece);
        const degrees=angle===entry.angle?entry.degrees:angle*180/Math.PI;
        items.push({ layer: shipPieceLayer(piece,ship), depth: this.project(world.x, world.y,0,entry.ground).y, draw: () => this.painter.draw(ctx, kind, degrees, anchor.x, anchor.y, u / 32 * ship.visualScale, opacity, slot, kind, pose, damage,false,{...world,z:surfaceZ(ship,piece.z)}) });
        const minHeight=shipPieceUpperSlice(piece,ship,model);
        if(minHeight!==null&&!constructionCutaway(ship,player)&&model){
          items.push({layer:0,depth:this.project(world.x,world.y).y,draw:()=>this.painter.draw(ctx,kind,degrees,anchor.x,anchor.y,u/32*ship.visualScale,opacity,slot+':above',kind,pose,damage,false,{...world,z:surfaceZ(ship,piece.z)},null,minHeight)});
        }
      }
    }
    if(this.repairPreview)for(const piece of this.repairPreview.pieces){
      if(!constructionPieceVisible(piece,own,player))continue;
      const w=localToWorld(own,piece),p=this.project(w.x,w.y,surfaceZ(own,piece.z)),weapon=allWeapons(own).find(g=>g.id===piece.objectId);
      let kind=piece.kind,angle=own.heading+(piece.rotation??0)*Math.PI/180+(weapon?.yaw??0);if(isSailModel(kind)){const sail=sailAppearance(own,piece.objectId);kind=sail.kind;angle+=sail.trim;}
      if(kind==='rudder'||kind==='construction-rudder-large')angle+=own.rudderAngle??0;
      const entry={layer:shipPieceLayer(piece,own),depth:this.project(w.x,w.y).y+.1};
      if(kind==='deck')entry.draw=()=>this.drawRepairDeck(own,piece);
      else if(kind==='pirate-heavy-mortar'){if(!spriteVisible(this,{size:128,x:64,y:96},p.x,p.y,u/32))continue;entry.equipment={id:'repair:'+own.id+':'+piece.objectId,name:kind,heading:angle,pitch:weapon?.pitch??0};entry.draw=()=>this.equipment?.draw(ctx,kind,angle,weapon?.pitch??0,p.x,p.y,u/32,.5,entry.equipment.id,REPAIR_GREEN);}
      else entry.draw=()=>this.painter.draw(ctx,kind,angle*180/Math.PI,p.x,p.y,u/32,.5,'repair:'+pieceDamageId(piece),kind,weapon?{kind:'weapon',model:kind,pitch:Math.round((weapon.pitch??0)*100)/100}:null,[],false,null,null,null,REPAIR_GREEN);
      items.push(entry);
    }
    const visibleCrew=[];
    if(!this.overview)for(const source of state.crew){
      const crew=source.id===this.selected&&predicted?predicted:source,home=this.frameShipsByTeam.get(crew.team),ship=ships.find(s=>s.id===crew.supportShipId)??home;
      if(!ship&&!crew.water&&!crew.krakenMotion||crew.water?.consumed)continue;
      if(crew.sharkForm)continue;
      if(ship&&!constructionCrewVisible(crew,ship,player))continue;
      const world=this.crewPosition(crew,home,alpha),floor=actorSourceFloor(crew,world,this.landClient.world);if(!floorIsVisible(this.floorVisibility,floor))continue;const placement=this.crewPlacement(crew,world,now),raster=this.outfitPainter.raster??{size:192,x:96,y:96};
      const bodyVisible=spriteVisible(this,raster,placement.point.x,placement.point.y,u/32),point=placement.point;
      const overlayVisible=screenBoundsVisible(this,point.x-40,point.y-u*1.5*crewBody(crew).ratio-24,point.x+40,point.y+12);
      if(!bodyVisible&&!overlayVisible)continue;
      visibleCrew.push({crew,world,placement,bodyVisible,ship,floor});
    }
    this.renderWork.visibleCrew=visibleCrew.length;
    this.outfitPainter.prepareP45?.(visibleCrew.filter(({bodyVisible})=>bodyVisible).map(({crew})=>crew.krakenMotion||crew.dead||crew.knockdown?{...crew,moving:false}:crew),now);
    for(const {crew,world,placement,ship,floor}of visibleCrew)items.push({floor,nativeOrder:crew.terrainSupport||crew.flight?nativeEntityOrder(world,this.nativeCoastView?.manifest):undefined,layer:crew.water?-3:shipEntityLayer(ship,world.z-(ship?.heave??0)),depth:this.project(world.x,world.y).y+3,draw:()=>this.drawCrew(crew,world,now,placement)});
    for(const ship of this.underground?[]:ships)for(const site of extractionSites(state,ship)){const w=deckToWorld(ship,site),p=this.project(w.x,w.y,site.z+(ship.heave??0));if(!constructionPointVisible({...w,z:site.z+(ship.heave??0)},ship,player))continue;items.push({layer:shipEntityLayer(ship,site.z),depth:this.project(w.x,w.y).y+2,draw:()=>{ctx.save();ctx.strokeStyle='#ee9f77';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(p.x-5,p.y+3);ctx.lineTo(p.x+5,p.y-7);ctx.stroke();if(site.progress)this.drawOverlay(()=>this.drawInteractionProgress(p.x,p.y-18,site.progress/5),ship,site.z);ctx.restore();}});}
    for(const ship of this.underground?[]:ships)for(const fitting of ship.fittings?.anchors??[]){const w=localToWorld(ship,fitting),z=fitting.z??.85;items.push({layer:shipEntityLayer(ship,z),depth:this.project(w.x,w.y).y,draw:()=>this.drawOverlay(()=>this.drawAnchors(ship,now,fitting.id),ship,z)});}
    for(const ship of visibleShips)for(const gun of allWeapons(ship)){const object=this.objectsFor(ship).find(o=>o.id===gun.id),z=object?.z??.85,w=localToWorld(ship,gun);items.push({layer:shipEntityLayer(ship,z),depth:this.project(w.x,w.y).y+4,draw:()=>this.drawOverlay(()=>this.drawWeapons(ship,now,gun.id),ship,z)});}
    if(this.interactor&&!this.overview&&!this.refitting){const target=this.interactor,w=target.world?target:localToWorld(own,target);items.push({depth:this.project(w.x,w.y).y+1,draw:()=>{
      ctx.save();ctx.strokeStyle=target.busy?'#ef9b82':target.kind==='repair-target'?'#77e0c5':'#ffe1a1';ctx.lineWidth=2;
      for(const [a,b]of interactionHighlight(target)){const p=target.world?a:localToWorld(own,a),q=target.world?b:localToWorld(own,b),x=this.project(p.x,p.y,a.z+(target.world?0:own.heave??0)),y=this.project(q.x,q.y,b.z+(target.world?0:own.heave??0));ctx.beginPath();ctx.moveTo(x.x,x.y);ctx.lineTo(y.x,y.y);ctx.stroke();}ctx.restore();
    }});}
    drawHeroEffects(this,state,items);this.drawTraversalEntities?.({state,before,alpha,items,now,u,visibleCrew,player,playerWorld});if(!this.underground)this.drawWorldEntities?.({state,before,alpha,items,now,u});
    this.viewProjectiles=interpolateProjectiles(before,state,alpha);
    for(const shell of this.viewProjectiles){if(!this.projectileVisible(shell,ships)){this.renderWork.culledProjectiles++;continue;}items.push({depth:this.project(shell.x,shell.y).y,equipment:shell.kind==='mortar'?{id:'projectile:'+shell.id,name:'pirate-mortar-cannonball',heading:Math.atan2(shell.vy,shell.vx),pitch:0}:null,draw:()=>this.drawProjectile(shell,ships)});}
    for(const effect of state.effects)if(isImpactSplash(effect)){if(!this.splashVisible(effect)){this.renderWork.culledSplashes++;continue;}items.push({depth:this.project(effect.x,effect.y).y,waterEffect:effect.breachShipId?null:effect,draw:()=>this.drawSplash(effect)});}
    if(!this.overview&&!this.underground)this.drawDeckLeaks(items,oceanTime);
    this.renderWork.drawEntries=items.length;
    this.nativeRedraws=items.filter(e=>e.nativeOrder?.redraw);applyNativeRedraw(items);items.sort(this.nativeCoastView?.manifest?.floorCommands?compareFloorDraws:(a,b)=>(a.layer??0)-(b.layer??0)||a.depth-b.depth);
    this.equipment?.prepareP45(items.filter(item=>item.equipment).map(item=>item.equipment),{generation:state.id,clock:state.time});
    const openings=this.floorVisibility?.openings;
    if(openings?.length&&this.nativeCoastView?.manifest?.floorCommands){
      // Native ground sprites can be opaque at an authored opening. Cut the base only;
      // higher floors, the rim, props and actors still paint over the lower scene.
      const holes=new Path2D(),outside=new Path2D();outside.rect(0,0,this.width,this.height);
      for(const [x,y,w,h] of openings){
        const p=this.project(x,y+h,LAND_GROUND_HEIGHT),q=this.project(x+w,y,LAND_GROUND_HEIGHT);
        holes.rect(p.x,p.y,q.x-p.x,q.y-p.y);
      }
      outside.addPath(holes);
      ctx.save();ctx.clip(holes);ctx.fillStyle='#171411';ctx.fillRect(0,0,this.width,this.height);
      let i=0;while(i<items.length&&items[i].floor>7)i++;
      this.drawItems(items.slice(0,i));ctx.restore();
      let j=i;while(j<items.length&&items[j].floor===7&&items[j].nativeOrder?.base)j++;
      ctx.save();ctx.clip(outside,'evenodd');this.drawItems(items.slice(i,j));ctx.restore();
      this.drawItems(items.slice(j));
    }else this.drawItems(items);
    if(this.nativeFloorItems.length)this.drawLighting();
    if (!this.overview) for (const ship of visibleShips) if (ship.phase === 'sinking') this.drawSinkingWater(ship, true);
    if (this.refitting) this.drawRefit(own);
    for (const ship of this.underground?[]:ships) this.drawPennant(ship, now);
    for (const rope of state.tethers ?? []) {
      const source = ships.find(s => s.team === rope.team), target = tetherTarget({...state,ships},rope), gun = source&&shipObjects(source).find(o => o.id === rope.weaponId);
      if(!source||!target||!gun)continue;
      const a = harpoonMount(source,rope.weaponId), b = tetherEnd(target,rope), p = this.project(a.x, a.y, a.z), q = this.project(b.x, b.y, b.z);
      if(!screenPathVisible(this,[p,q,{x:(p.x+q.x)/2,y:(p.y+q.y)/2+(rope.reeling?1:10)}]))continue;
      ctx.save();ctx.strokeStyle = rope.material==='chain'?'#b6cbd4':rope.reeling ? '#f5d7a1' : '#b8a37c'; ctx.lineWidth = rope.material==='chain'?2.2:1.7;if(rope.material==='chain')ctx.setLineDash([3,2]);ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.quadraticCurveTo((p.x + q.x) / 2, (p.y + q.y) / 2 + (rope.reeling ? 1 : 10), q.x, q.y); ctx.stroke();ctx.restore();
    }
    for(const shot of this.viewProjectiles)if(shot.kind==='harpoon'){const ship=this.frameShipsByTeam.get(shot.team),mount=ship&&harpoonMount(ship,shot.weaponId);if(mount){const a=this.project(mount.x,mount.y,mount.z),b=this.project(shot.x,shot.y,shot.z);if(!screenPathVisible(this,[a,b]))continue;ctx.save();ctx.strokeStyle=shot.material==='chain'?'#b6cbd4':'#b8a37c';ctx.lineWidth=shot.material==='chain'?2:1;if(shot.material==='chain')ctx.setLineDash([3,2]);ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();ctx.restore();}}
    for (const effect of state.effects) if(effect.kind!=='splash') this.drawEffect(effect);
    this.damageEffects.draw(ctx, state, this);
    this.drawEnvironmentLighting();
    this.netPreview=this.netAimPreview({state,player,playerWorld});drawNetPreview(this,this.netPreview);
    const overlays=this.worldOverlays;this.worldOverlays=null;for(const draw of overlays)draw();
    if (player && !player.dead && !bodyFollow && state.phase === 'live' && own.phase === 'sailing' && !this.overview && !this.refitting) this.drawInteraction(own, player);
    for (const ship of ships) this.drawShipLabel(ship, ship.team === team);
    this.drawVignette(); this.drawMinimap(state, ships);
    if(!this.overview&&!this.refitting)this.prewarmGeometry(ships);
    this.painter.flush();
    this.frameMs = performance.now() - start;
  }
  crewPosition(crew, ship, alpha) {
    if (!crew) return { x: ship.x, y: ship.y, z: 0 };
    if(!crew.water&&crew.id===this.selected&&this.predictedPlayer?.terrainSupport)return {...this.predictedPlayer.worldPosition};
    if(crew.worldPosition&&(crew.flight||crew.terrainSupport||crew.supportShipId&&crew.supportShipId!==ship?.id)&&!crew.water&&!crew.krakenMotion){const p=crew.worldPosition,old=(this.viewBefore??this.before)?.crew.find(c=>c.id===crew.id)?.worldPosition??p;return {x:old.x+(p.x-old.x)*alpha,y:old.y+(p.y-old.y)*alpha,z:old.z+(p.z-old.z)*alpha};}
    if (crew.krakenMotion) {
      const m = crew.krakenMotion, previous = (this.viewBefore ?? this.before)?.crew.find(c => c.id === crew.id)?.krakenMotion;
      const old = previous?.id === m.id ? previous : m;
      return Object.fromEntries(['x', 'y', 'z', 'angle'].map(k => [k, (old[k] ?? 0) + ((m[k] ?? 0) - (old[k] ?? 0)) * alpha]));
    }
    if (crew.id === this.selected && this.predictedPlayer && !crew.water) return { ...deckToWorld(ship, this.predictedPlayer.local), z: (this.predictedPlayer.z ?? .85) + (ship.heave ?? 0) };
    const previous = this.frameBeforeCrew?.get(crew.id)??(this.viewBefore ?? this.before)?.crew.find(c => c.id === crew.id);
    if (crew.water) {
      if(crew.water.carrierId){const carrier=this.viewCreatures?.find(c=>c.id===crew.water.carrierId);if(carrier)return predatorMouth(carrier);}
      const old = previous?.water;
      const surface=crew.water.surfaceZ??0,swimHeight=crew.water.swimming?(crew.water.z??surface):surface;
      const previousHeight=old?.swimming?(old.z??swimHeight):swimHeight;
      return { x: old ? old.x + (crew.water.x - old.x) * alpha : crew.water.x, y: old ? old.y + (crew.water.y - old.y) * alpha : crew.water.y, z: crew.water.carrierId?(crew.water.z??0):previousHeight+(swimHeight-previousHeight)*alpha };
    }
    const old = previous && previous.dead === crew.dead && previous.deathTime === crew.deathTime ? previous.local : crew.local;
    return { ...deckToWorld(ship, { x: old.x + (crew.local.x - old.x) * alpha, y: old.y + (crew.local.y - old.y) * alpha }), z: (previous ? (previous.z ?? crew.z ?? .85) + ((crew.z ?? .85) - (previous.z ?? crew.z ?? .85)) * alpha : crew.z ?? .85) + (ship.heave ?? 0) };
  }
  drawBloodClouds(clouds) {
    const ctx=this.ctx,u=this.unit*this.camera.zoom;ctx.save();
    const effects=this.viewState?.oceanEffects,seaRange=2*(effects?.waves??[]).reduce((sum,w)=>sum+Math.abs(w.amplitude),0)+Math.abs(effects?.vortex?.depth??0);
    for(const cloud of clouds){
      if(!worldRadiusVisible(this,{...cloud,z:this.seaLevelAt(cloud)+.015},cloud.radius*Math.max(1,cloud.stretch)*1.4,seaRange))continue;
      for(const puff of bloodPuffs(cloud)){
      const p=this.project(puff.x,puff.y,this.seaLevelAt(puff)+.015);ctx.save();ctx.translate(p.x,p.y);ctx.rotate(-puff.heading);ctx.scale(puff.rx*u,puff.ry*u);
      const fill=ctx.createRadialGradient(0,0,0,0,0,1);fill.addColorStop(0,'rgba(165,8,26,'+puff.alpha+')');fill.addColorStop(.5,'rgba(100,8,19,'+puff.alpha*.7+')');fill.addColorStop(1,'rgba(90,7,18,0)');ctx.fillStyle=fill;ctx.beginPath();ctx.arc(0,0,1,0,Math.PI*2);ctx.fill();ctx.restore();
    }}ctx.restore();
  }
  crewPlacement(crew,world,now){
    const pose = crew.water ? crew.water.carrierId?{z:world.z,roll:0}:waterPose(crew, now) : { z: world.z, roll: 0 };
    if (crew.water&&!crew.water.carrierId) pose.z += crew.water.swimming?world.z:(crew.water.surfaceZ??this.seaLevelAt(world));
    return {point:this.project(world.x,world.y,pose.z)};
  }
  drawCrew(crew, world, now, placement=this.crewPlacement(crew,world,now)) {
    if(crew.water?.consumed)return;
    const { ctx } = this, u = this.unit * this.camera.zoom, scale = u / 32,body=crewBody(crew),{point}=placement;
    if (crew.water) {
      ctx.strokeStyle = 'rgba(159,224,219,.65)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.ellipse(point.x, point.y + 2, u * .75, u * .19, 0, 0, Math.PI * 2); ctx.stroke();
    }
    if (crew.krakenMotion || crew.dead || crew.knockdown) {
      this.outfitPainter.draw(ctx,{...crew,moving:false},point.x,point.y,scale,now,bodyOpacity(crew),this);
    } else {
      ctx.strokeStyle = crew.id === this.selected ? crew.blockedIds?.length ? '#fa9b77' : '#f8db9f' : COLORS[crew.team];
      ctx.lineWidth = crew.id === this.selected ? 1.5 : 1; ctx.beginPath(); ctx.arc(point.x, point.y - 1, u * PLAYER_RADIUS*body.ratio, 0, Math.PI * 2); ctx.stroke();
      this.outfitPainter.draw(ctx, crew, point.x, point.y, scale, now, 1,this);
    }
    const overlay=()=>{
      if(!crew.krakenMotion&&!crew.dead&&!crew.knockdown){
      if (this.viewState.mode!=='pirates-world' && (crew.hp < crew.maxHp || crew.id === this.selected)) {
        ctx.fillStyle = '#081c27'; ctx.fillRect(point.x - 16, point.y - u * 1.32*body.ratio, 32, 3);
        ctx.fillStyle = crew.hp < crew.maxHp * .35 ? '#ee8b73' : COLORS[crew.team]; ctx.fillRect(point.x - 16, point.y - u * 1.32*body.ratio, 32 * crew.hp / crew.maxHp, 3);
      }
      if (crew.lookout && crew.lookout.phase !== 'occupied') this.drawInteractionProgress(point.x, point.y - u * 1.32 - 11, (this.viewState.time - crew.lookout.started) / .9);
      }
    if (crew.id === this.selected && (this.viewState.mode!=='pirates-world'||crew.dead||crew.knockdown||crew.krakenMotion)) { ctx.fillStyle = crew.dead ? '#eaa88b' : '#f5ddb2'; ctx.font = '600 9px system-ui'; ctx.textAlign = 'center'; ctx.fillText(crew.krakenMotion ? crew.krakenMotion.kind === 'carried' ? 'CARRIED' : 'THROWN' : crew.dead ? crew.water ? 'OVERBOARD' : 'FALLEN' : crew.knockdown ? 'KNOCKED DOWN' : 'YOU', point.x, point.y - u * (crew.dead ? .65 : 1.5)); }
    };
    const ship=this.viewShips?.find(s=>s.id===crew.supportShipId)??this.viewShips?.find(s=>s.team===crew.team);
    this.drawOverlay(overlay,ship,world.z-(ship?.heave??0));
  }
  drawOverlay(draw,ship,z){
    if(this.worldOverlays&&shipEntityLayer(ship,z)>=0){this.worldOverlays.push(draw);return;}
    const pending=this.worldOverlays;this.worldOverlays=null;
    try{draw();}finally{this.worldOverlays=pending;}
  }
  drawInteraction(ship, actor) {
    const { ctx } = this;
    const cannon = allWeapons(ship).find(c => c.id === actor.stationId);
    if (cannon) {
      const aim=this.weaponAim(ship,cannon);if(!aim)return;
      const points=trajectoryPoints(aim),ctx=this.ctx;ctx.save();ctx.setLineDash([4,6]);ctx.strokeStyle=aim.clamped?'#e5a46b':'rgba(228,206,155,.7)';ctx.beginPath();
      points.forEach((p,i)=>{const q=this.project(p.x,p.y,p.z);if(i)ctx.lineTo(q.x,q.y);else ctx.moveTo(q.x,q.y);});ctx.stroke();ctx.setLineDash([]);
      const target=this.project(aim.target.x,aim.target.y,aim.target.z);ctx.beginPath();ctx.ellipse(target.x,target.y,6,3,0,0,Math.PI*2);ctx.stroke();ctx.restore();
    }
  }
  drawProjectile(shell,ships){
    const {ctx}=this,p=this.project(shell.x,shell.y,shell.z),tail=this.project(shell.x-shell.vx*.035,shell.y-shell.vy*.035,shell.z-shell.vz*.035);
    ctx.save();if(shell.z<this.seaLevelAt(shell))this.clipAboveWaterHulls();ctx.globalAlpha=waterAppearance(shell.z-this.seaLevelAt(shell)).alpha;ctx.strokeStyle='#ffe5a8';ctx.lineWidth=2;
    ctx.beginPath();ctx.moveTo(tail.x,tail.y);ctx.lineTo(p.x,p.y);ctx.stroke();ctx.fillStyle=shell.shotType==='piercing'?'#b8e5ef':'#ffe5a8';
    if(shell.kind==='harpoon'){
      const source=ships.find(s=>s.team===shell.team),gun=source&&shipObjects(source).find(o=>o.id===shell.weaponId);
      if(gun){const w=localToWorld(source,gun),start=this.project(w.x,w.y,(gun.z??.85)+(source.heave??0));ctx.lineWidth=1;ctx.strokeStyle='#bca880';ctx.beginPath();ctx.moveTo(start.x,start.y);ctx.lineTo(p.x,p.y);ctx.stroke();}
      ctx.translate(p.x,p.y);ctx.rotate(Math.atan2(p.y-tail.y,p.x-tail.x));ctx.beginPath();ctx.moveTo(7,0);ctx.lineTo(-4,-2);ctx.lineTo(-4,2);ctx.closePath();ctx.fill();
    }else if(shell.kind==='mortar'&&this.equipment){this.equipment.draw(ctx,'pirate-mortar-cannonball',Math.atan2(shell.vy,shell.vx),0,p.x,p.y,this.unit*this.camera.zoom/32,ctx.globalAlpha,'projectile:'+shell.id);}else{ctx.beginPath();ctx.arc(p.x,p.y,Math.max(1.5,2.5*this.camera.zoom),0,Math.PI*2);ctx.fill();}ctx.restore();
  }
  projectileVisible(shell,ships){
    const p=this.project(shell.x,shell.y,shell.z),tail=this.project(shell.x-shell.vx*.035,shell.y-shell.vy*.035,shell.z-shell.vz*.035),points=[p,tail];
    if(shell.kind==='harpoon'){
      const source=ships.find(s=>s.team===shell.team),gun=source&&this.objectsFor(source).find(o=>o.id===shell.weaponId);
      if(gun){const w=localToWorld(source,gun);points.push(this.project(w.x,w.y,(gun.z??.85)+(source.heave??0)));}
      const mount=source&&harpoonMount(source,shell.weaponId);if(mount)points.push(this.project(mount.x,mount.y,mount.z));
    }
    const padding=shell.kind==='mortar'?128*this.unit*this.camera.zoom/32:Math.max(8,3*this.camera.zoom);
    return screenPathVisible(this,points,padding);
  }
  splashVisible(effect){
    if(effect.age>=effect.life)return false;
    const scale=effect.scale??1,radius=Math.max(2.6*scale,2.85*scale*(effect.age??0))+.06*scale;
    return worldRadiusVisible(this,{...effect,z:(effect.z??0)+1.2*scale},radius,1.2*scale,3);
  }
  prepareWaterMasks(){
    this.waterOccluders??=new Map();const shapes=[];
    for(const ship of this.viewShips){
      if(ship.phase==='sinking')continue;
      const revision=`${ship.classId}:${ship.equipmentRevision??0}:${ship.hardwareRevision??0}:${ship.deckRevision??0}`;
      let occluder=this.waterOccluders.get(ship.id);
      if(occluder?.revision!==revision){
        const decks=createCaravelBlueprint(ship).filter(p=>p.kind==='deck'),points=[];
        for(const p of decks)for(const [dx,dy]of [[-.5,-.5],[.5,-.5],[.5,.5],[-.5,.5]])for(const z of [0,p.z])points.push({x:p.x+dx,y:p.y+dy,z});
        occluder={revision,points};this.waterOccluders.set(ship.id,occluder);
      }
      const projectionKey=[ship.x,ship.y,ship.heading,ship.heave,this.camera.x,this.camera.y,this.camera.zoom,this.camera.offsetY,this.width,this.height].join(':');
      if(occluder.projectionKey!==projectionKey){occluder.projected=convexHull(occluder.points.map(p=>{const w=localToWorld(ship,p);return this.project(w.x,w.y,p.z+(ship.heave??0));}));occluder.projectionKey=projectionKey;}
      const holes=(ship.deckHoles??[]).map(hole=>[[-.49,-.49],[.49,-.49],[.49,.49],[-.49,.49]].map(([x,y])=>{const w=deckToWorld(ship,{x:hole.x+x,y:hole.y+y});return this.project(w.x,w.y,this.seaLevelAt(w));}));
      shapes.push({hull:occluder.projected,holes,depth:this.project(ship.x,ship.y).y});
    }
    this.waterMasks??=new WaterHullMasks();this.waterMasks.begin(shapes,this.width,this.height);this.waterMasksReady=true;
  }
  waterMaskFor(behindPoint=null,bounds=null){
    if(!this.waterMasksReady)this.prepareWaterMasks();
    return this.waterMasks.selection(behindPoint?this.project(behindPoint.x,behindPoint.y).y:null,bounds);
  }
  clipAboveWaterHulls(behindPoint=null,bounds=null){
    if(bounds&&this.activeSplashClip)return;
    const mask=this.waterMaskFor(behindPoint,bounds);
    if(!mask){if(bounds&&this.waterMaskFor(behindPoint))this.waterMasks.clipBounds(this.ctx,bounds);else this.waterMasks.clip(this.ctx,[]);return;}
    if(mask===this.activeWaterMask)return;
    this.waterMasks.clip(this.ctx,mask);
  }
  drawItems(items){
    for(let i=0;i<items.length;i++){
      const item=items[i];if(item.depth===Infinity){this.worldOverlays.push(item.draw);continue;}
      const effect=item.waterEffect&&!item.waterEffect.breachShipId&&item.waterEffect;
      const mask=effect&&this.waterMaskFor(effect,this.prepareSplash(effect).bounds),local=effect&&!mask&&this.waterMaskFor(effect);let end=i;
      if(mask||local)while(items[end+1]?.waterEffect&&!items[end+1].waterEffect.breachShipId){
        const next=items[end+1].waterEffect,nextMask=this.waterMaskFor(next,this.prepareSplash(next).bounds);
        if(mask?nextMask!==mask:nextMask||!this.waterMaskFor(next))break;end++;
      }
      if(end===i){item.draw();continue;}
      this.ctx.save();
      if(mask)this.waterMasks.clip(this.ctx,mask);
      else{
        const bounds={...this.prepareSplash(item.waterEffect).bounds};
        for(let n=i+1;n<=end;n++){const b=this.prepareSplash(items[n].waterEffect).bounds;bounds.minX=Math.min(bounds.minX,b.minX);bounds.minY=Math.min(bounds.minY,b.minY);bounds.maxX=Math.max(bounds.maxX,b.maxX);bounds.maxY=Math.max(bounds.maxY,b.maxY);}
        this.waterMasks.clipBounds(this.ctx,bounds);
      }
      this.activeWaterMask=mask;this.activeSplashClip=Boolean(local);
      try{for(;i<=end;i++)items[i].draw();i--;}finally{this.activeWaterMask=null;this.activeSplashClip=false;this.ctx.restore();}
    }
  }
  prepareSplash(effect){
    this.splashFrames??=new Map();let prepared=this.splashFrames.get(effect);if(prepared)return prepared;
    const shape=splashGeometry(effect),points=new Map(),project=p=>{let q=points.get(p);if(!q){q=this.project(p.x,p.y,p.z);points.set(p,q);}return q;};
    let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;
    const include=(p,r=0)=>{const q=project(p);minX=Math.min(minX,q.x-r);minY=Math.min(minY,q.y-r);maxX=Math.max(maxX,q.x+r);maxY=Math.max(maxY,q.y+r);};
    for(const triangle of shape.triangles)for(const p of triangle)include(p);
    for(const line of shape.lines)for(const p of line)include(p);
    for(const p of shape.droplets)include(p,Math.max(1,p.radius*this.unit*this.camera.zoom));
    const pad=Math.max(4,this.camera.zoom*1.5),bounds={minX:minX-pad,minY:minY-pad,maxX:maxX+pad,maxY:maxY+pad};
    prepared={shape,project,bounds};this.splashFrames.set(effect,prepared);return prepared;
  }
  drawSplash(effect){
    if(!this.splashVisible(effect))return;
    const {ctx}=this,{shape,project,bounds}=this.prepareSplash(effect),breach=this.viewShips.find(s=>s.id===effect.breachShipId);
    const visible=p=>{if(!breach)return true;const c=Math.cos(breach.heading),s=Math.sin(breach.heading),dx=p.x-breach.x,dy=p.y-breach.y,local={x:dx*c+dy*s,y:-dx*s+dy*c};return !deckContains(local,breach)||p.z>=deckElevation(local,breach)+(breach.heave??0);};
    const grouped=!breach&&(this.activeWaterMask||this.activeSplashClip);if(!grouped)ctx.save();if(!breach)this.clipAboveWaterHulls(effect,bounds);ctx.strokeStyle='#c6edf1';ctx.fillStyle='#e3faff';ctx.lineWidth=Math.max(1,this.camera.zoom*1.5);ctx.globalAlpha=shape.alpha;
    ctx.globalAlpha=shape.alpha*.38;for(const triangle of shape.triangles){if(!triangle.every(visible))continue;const points=triangle.map(project);ctx.beginPath();ctx.moveTo(points[0].x,points[0].y);ctx.lineTo(points[1].x,points[1].y);ctx.lineTo(points[2].x,points[2].y);ctx.closePath();ctx.fill();}ctx.globalAlpha=shape.alpha;
    for(const [a,b]of shape.lines){if(!visible(a)||!visible(b))continue;const p=project(a),q=project(b);ctx.beginPath();ctx.moveTo(p.x,p.y);ctx.lineTo(q.x,q.y);ctx.stroke();}
    for(const p of shape.droplets){if(!visible(p))continue;const q=project(p);ctx.beginPath();ctx.arc(q.x,q.y,Math.max(1,p.radius*this.unit*this.camera.zoom),0,Math.PI*2);ctx.fill();}if(!grouped)ctx.restore();
  }

  drawDeckLeaks(items,time){
    const frames=this.deckLeakFrames??(this.deckLeaks??=new DeckLeakGeometry()).prepare(this.viewShips,time,p=>this.seaLevelAt(p));
    for(const frame of frames){
      const p=frame.position;if(frame.covered||!worldRadiusVisible(this,{...p,z:(p.z+frame.deck)/2},1,Math.abs(frame.deck-p.z)/2+.1))continue;
      items.push({depth:this.project(p.x,p.y).y,draw:()=>{
        const ctx=this.ctx,project=p=>this.project(p.x,p.y,p.z);ctx.save();
        const opening=frame.opening.map(project);ctx.beginPath();for(const [i,p]of opening.entries())i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y);ctx.closePath();ctx.clip();
        const quad=frame.quad.map(project);ctx.globalAlpha=frame.alpha;ctx.fillStyle='#a2d8db';ctx.beginPath();for(const [i,p]of quad.entries())i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y);ctx.closePath();ctx.fill();
        ctx.globalAlpha=.48;ctx.strokeStyle='#d4efec';ctx.lineWidth=Math.max(.75,this.camera.zoom);
        for(const line of frame.lines){const [a,b]=line.map(project);ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();}ctx.restore();
      }});
    }
  }

  drawWake(ship, now) {
    if (this.overview || ship.phase !== 'sailing') return;
    if(!worldRadiusVisible(this,{...ship,z:this.seaLevelAt(ship)},16+Math.hypot(ship.vx,ship.vy)*3,0))return;
    const { ctx } = this, speed = Math.hypot(ship.vx, ship.vy), u = this.unit * this.camera.zoom;
    // Wave heave is water contact, not flight: keep the shadow on the local surface.
    const p = this.project(ship.x, ship.y, this.seaLevelAt(ship)), a = -ship.heading;
    ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(a);
    ctx.fillStyle = 'rgba(0,14,25,.3)'; ctx.beginPath(); ctx.ellipse(-.3 * u, 0, 6.8 * u, 3.4 * u, 0, 0, Math.PI * 2); ctx.fill();
    for (let i = 0; i < 7; i++) {
      const length = ((now / 1100 + i / 7) % 1) * (4 + speed * 2), width = 2.6 + length * .2;
      ctx.strokeStyle = `rgba(145,225,210,${Math.max(0, .13 - length * .008) * Math.min(1, .2 + speed)})`; ctx.lineWidth = 1.1;
      ctx.beginPath(); ctx.moveTo((-5 - length) * u, -width * u); ctx.quadraticCurveTo((-7 - length) * u, 0, (-5 - length) * u, width * u); ctx.stroke();
    }
    ctx.restore();
  }
  drawSinkingWater(ship, foreground = false) {
    const { ctx } = this, t = ship.sinking, fade = Math.max(0, 1 - t / 8.5), u = this.unit * this.camera.zoom;
    if (fade <= 0) return;
    const hit = ship.loss?.impact ?? { x: 2, y: -1 }, breach = deckToWorld(ship, hit);
    const centre = this.project(ship.x, ship.y), hole = this.project(breach.x, breach.y);
    ctx.save();
    if (!foreground) {
      for (let ring = 0; ring < 4; ring++) {
        const phase = (t * .38 + ring / 4) % 1, size = shipClass(ship).beam * .45 + phase * (4 + t * .4);
        ctx.strokeStyle = `rgba(142,205,200,${(1 - phase) * fade * .24})`; ctx.lineWidth = 1.1;
        ctx.beginPath(); ctx.ellipse(centre.x, centre.y, size * u, size * u * .46, -ship.heading, 0, Math.PI * 2); ctx.stroke();
      }
    } else {
      for (let i = 0; i < 24; i++) {
        const phase = (t * (.55 + i % 3 * .04) + i * .618) % 1, angle = i * 2.399 + t * .16;
        const spread = .35 + phase * (1.5 + t * .25), x = hole.x + Math.cos(angle) * spread * u, y = hole.y + Math.sin(angle) * spread * u * .48;
        ctx.strokeStyle = `rgba(201,235,225,${fade * (1 - phase) * .7})`; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.ellipse(x, y, (.025 + phase * .055) * u, (.018 + phase * .035) * u, 0, 0, Math.PI * 2); ctx.stroke();
      }
    }
    ctx.restore();
  }
  drawDeck(ship, part, opacity) {
    if (opacity < .05) return;
    const world=localToWorld(ship,part),low=surfaceZ(ship,part.thickness?part.z-part.thickness:part.z>.9?.85:0),high=surfaceZ(ship,part.z);
    if(!worldRadiusVisible(this,{...world,z:(low+high)/2},.75*(ship.visualScale??1),Math.abs(high-low)/2))return;
    const { ctx } = this;
    const bright = (part.x * 13 + part.y * 7) % 3;
    const assembly = this.blueprints.get(ship.id);
    const parts = assembly?.parts ?? this.blueprint;
    const owner = assembly ?? this;
    if (owner.deckGeometry?.blueprint !== parts) owner.deckGeometry = new DeckGeometry(parts, assembly?.deckHeights);
    const geometry = owner.deckGeometry.get(part, ship.heading, ship.visualScale??1);
    if (!geometry) return;
    ctx.globalAlpha = opacity;
    for (const shape of geometry.faces) {
      const face = shape.face;
      traceDeckPath(this, ship, shape);
      ctx.fillStyle = face.kind === 'side' ? face.shade === 'light' ? '#805932' : '#513b28' : bright === 0 ? '#9e7549' : bright === 1 ? '#a67b4e' : '#956b43';
      ctx.fill(); ctx.strokeStyle = '#493321'; ctx.lineWidth = .7; ctx.stroke();
      if (face.kind === 'side') {
        ctx.strokeStyle = '#b38a504f'; traceDeckPath(this, ship, shape.midline); ctx.stroke();
      }
    }
    ctx.strokeStyle = 'rgba(55,35,22,.28)';
    for (const plank of geometry.planks) { traceDeckPath(this, ship, plank); ctx.stroke(); }
    ctx.globalAlpha = 1;
  }
  drawInteractionProgress(x, y, progress) {
    if(this.worldOverlays){this.worldOverlays.push(()=>this.drawInteractionProgress(x,y,progress));return;}
    // Screen pixels, independent of camera zoom: one 32px tile with a crisp white frame.
    const { ctx } = this, left = Math.round(x) - 16, top = Math.round(y);
    ctx.save();
    ctx.fillStyle = '#071b18'; ctx.fillRect(left - 1, top - 1, 34, 8);
    ctx.fillStyle = '#ffffff'; ctx.fillRect(left, top, 32, 6);
    ctx.fillStyle = '#16352a'; ctx.fillRect(left + 1, top + 1, 30, 4);
    ctx.fillStyle = '#56df83'; ctx.fillRect(left + 1, top + 1, Math.round(30 * clamp(progress, 0, 1)), 4);
    ctx.restore();
  }
  drawWeapons(ship, now,partId=null) {
    if (this.overview || ship.phase !== 'sailing') return;
    const { ctx } = this, u = this.unit * this.camera.zoom;
    for (const gun of allWeapons(ship)) {
      if(partId!==null&&gun.id!==partId)continue;
      if (!componentOperational(ship, gun.id, ship.harpoons?.includes(gun) ? 'harpoon' : 'cannon')) continue;
      const object = this.objectsFor(ship).find(o => o.id === gun.id), w = localToWorld(ship, gun),z=(object?.z??.85)+.75+(ship.heave??0),viewer=(this.viewState??this.state).crew.find(c=>c.id===this.selected);
      if(!constructionPointVisible({...w,z},ship,viewer))continue;
      const p = this.project(w.x, w.y, z);
      if(!screenBoundsVisible(this,p.x-90,p.y-30,p.x+90,p.y+20))continue;
      const actor = this.state.crew.find(c => c.id === this.selected), selected = actor?.team === ship.team && actor.stationId === gun.id;
      ctx.fillStyle = gun.loaded ? '#a8d4a0' : gun.reloading ? '#ebc278' : '#c67c60';
      ctx.beginPath(); ctx.arc(p.x, p.y - 7, selected ? 3 : 2, 0, Math.PI * 2); ctx.fill();
      const needsReload = weaponNeedsReload(ship, gun.id, this.state);
      if (needsReload) {
        this.drawInteractionProgress(p.x, p.y - 2, gun.reloadProgress);
        if (gun.reloading) {
          const a = ship.heading + (gun.rotation ?? (gun.side === 'port' ? -Math.PI / 2 : Math.PI / 2)) + gun.yaw, stroke = (.3 + (this.reducedMotion ? 0 : Math.sin(now / 90) * .18)) * u;
          ctx.strokeStyle = '#d9bc89'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(p.x, p.y + 9); ctx.lineTo(p.x - Math.cos(a) * stroke, p.y + 9 + Math.sin(a) * stroke); ctx.stroke();
        }
      }
      if (selected) {
        ctx.font = '8px system-ui'; ctx.textAlign = 'center'; ctx.fillStyle = '#e1d4ac';
        ctx.fillText(gun.loaded ? object.kind === 'harpoon' ? 'HARPOON READY' : 'LOADED' : !needsReload ? 'LINE ATTACHED' : gun.reloading ? `RELOADING ${Math.round(gun.reloadProgress * 100)}%` : 'EMPTY · E / CLICK', p.x, p.y - 16);
      }
    }
  }
  drawAnchors(ship, now,partId=null) {
    if (this.overview || ship.phase !== 'sailing') return;
    const { ctx } = this, u = this.unit * this.camera.zoom;
    for (const fitting of ship.fittings?.anchors ?? []) {
      if(partId!==null&&fitting.id!==partId)continue;
      if (!componentOperational(ship, fitting.id, 'mount') || !componentOperational(ship, fitting.id, 'anchor-body')) continue;
      const mount = hardwareAnchorMount(ship, fitting.id), active = this.state.anchors?.find(a => a.shipId === ship.id && a.partId === fitting.id);
      mount.z += ship.heave ?? 0;
      const p = this.project(mount.x, mount.y, mount.z), body = active?.position ?? { ...mount, z: mount.z - ANCHOR_EYE_HEIGHT };
      const eye = this.project(body.x, body.y, body.z + ANCHOR_EYE_HEIGHT), base = this.project(body.x, body.y, body.z), chain = fitting.material === 'chain';
      const windlass = localToWorld(ship, fitting), start = this.project(windlass.x, windlass.y, fitting.z + .3 + (ship.heave ?? 0));
      if(!screenPathVisible(this,[start,p,eye,base,{x:(p.x+eye.x)/2,y:(p.y+eye.y)/2+5}],Math.max(90,u*4)))continue;
      ctx.save(); ctx.lineWidth = chain ? 2.2 : 1.6; ctx.strokeStyle = active?.tension > .75 ? '#eab16c' : chain ? '#a9bac0' : '#c3aa7c';
      ctx.beginPath(); ctx.moveTo(start.x, start.y); ctx.lineTo(p.x, p.y); ctx.stroke();
      if (active?.phase !== 'broken') {
        if (chain) { ctx.setLineDash([3, 2]); ctx.lineDashOffset = active?.phase === 'raising' ? -now / 90 : 0; }
        const sag = active?.phase === 'holding' ? Math.max(0, 1 - active.tension) * 5 : 2;
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.quadraticCurveTo((p.x + eye.x) / 2, (p.y + eye.y) / 2 + sag, eye.x, eye.y); ctx.stroke(); ctx.setLineDash([]);
        this.painter.draw(ctx, 'anchor-body', (ship.heading + fitting.rotation * Math.PI / 180) * 180 / Math.PI, base.x, base.y, u / 32, active?.phase === 'holding' ? .43 : active ? .75 : 1, `anchor:${ship.id}:${fitting.id}`,'anchor-body',null,[],false,body);
      } else { ctx.strokeStyle = '#e89777'; ctx.beginPath(); ctx.moveTo(p.x - 4, p.y - 4); ctx.lineTo(p.x + 4, p.y + 4); ctx.moveTo(p.x + 4, p.y - 4); ctx.lineTo(p.x - 4, p.y + 4); ctx.stroke(); }
      const actor = this.state.crew.find(c => c.id === this.selected), selected = actor?.team === ship.team && actor.stationId === fitting.id;
      const viewer=(this.viewState??this.state).crew.find(c=>c.id===this.selected),visible=constructionPointVisible({...windlass,z:fitting.z+.3+(ship.heave??0)},ship,viewer);
      if (visible&&active?.phase === 'raising') this.drawInteractionProgress(p.x, p.y - 7, active.retrieval / 15);
      if (visible&&(selected || active)) {
        const label=()=>{ctx.font = '8px system-ui'; ctx.fillStyle = '#ebd6ac'; ctx.textAlign = 'center';
          const phase = active?.phase ?? 'stowed';
          ctx.fillText(`${chain ? 'CHAIN' : 'ROPE'} · ${phase === 'raising' ? `RAISING ${Math.ceil(15 - active.retrieval)}s` : phase.toUpperCase()}`, p.x, p.y - 14);};
        if(this.worldOverlays)this.worldOverlays.push(label);else label();
      }
      ctx.restore();
    }
  }
  drawRefit(ship) {
    const preview = this.refitPreview; if (!preview) return;
    const { ctx } = this, u = this.unit * this.camera.zoom;
    const ghost = (kind, position, opacity) => { const w = localToWorld(ship, position), p = this.project(w.x, w.y, position.z + (ship.heave ?? 0)); this.painter.draw(ctx, kind, (ship.heading * 180 / Math.PI + position.rotation), p.x, p.y, u / 32, opacity, `ghost:${kind}`); };
    if (ship.refit?.pendingWheel) ghost('boat-steering-wheel', ship.refit.pendingWheel, .5);
    const checked = validateFitting(ship, preview.stage, preview, shipObjects(ship));
    const position = { ...preview, z: preview.stage === 'wheel' ? 1.95 : preview.stage === 'rudder' ? .25 : .85, ...(checked.ok ? checked.value : {}) };
    ghost(preview.stage === 'wheel' ? 'boat-steering-wheel' : preview.stage, position, checked.ok ? .65 : .25);
    const w = localToWorld(ship, position), p = this.project(w.x, w.y, position.z + (ship.heave ?? 0));
    ctx.strokeStyle = checked.ok ? '#9fd8b5' : '#df8e76'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(p.x, p.y, u * .6, u * .3, -ship.heading, 0, Math.PI * 2); ctx.stroke();
    ctx.font = '10px system-ui'; ctx.fillStyle = ctx.strokeStyle; ctx.textAlign = 'center'; ctx.fillText(checked.ok ? 'Click to place' : checked.error, p.x, p.y - 28);
  }
  drawPennant(ship, now) {
    if (this.overview || ship.phase === 'sinking' || !componentOperational(ship, 'rigging', 'mast')) return;
    const world = localToWorld(ship, { x: 1.4, y: 0 }), p = this.project(world.x, world.y, 6);
    if(!screenBoundsVisible(this,p.x-2,p.y-this.unit*this.camera.zoom*.5,p.x+this.unit*this.camera.zoom*1.2,p.y+this.unit*this.camera.zoom*.7))return;
    const { ctx } = this, u = this.unit * this.camera.zoom, wind = Math.sin(now / 450) * .07 * u;
    ctx.strokeStyle = '#b59b70'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(p.x, p.y + u * .65); ctx.lineTo(p.x, p.y - .4 * u); ctx.stroke();
    ctx.fillStyle = COLORS[ship.team]; ctx.beginPath(); ctx.moveTo(p.x + 1, p.y - .35 * u); ctx.lineTo(p.x + 1.05 * u, p.y - .14 * u + wind); ctx.lineTo(p.x + .45 * u, p.y + .06 * u); ctx.lineTo(p.x + .95 * u, p.y + .3 * u + wind); ctx.lineTo(p.x + 1, p.y + .18 * u); ctx.closePath(); ctx.fill();
  }
  drawShipLabel(ship, own) {
    const opacity = ship.phase === 'sinking' ? Math.max(0, 1 - ship.sinking / 3.5) : ship.visualOpacity;
    if (opacity < .01) return;
    const p = this.project(ship.x, ship.y - 4.3), { ctx } = this;
    const halfWidth=Math.max(60,ship.name.length*7);
    if(!screenBoundsVisible(this,p.x-halfWidth,p.y,p.x+halfWidth,p.y+42))return;
    ctx.globalAlpha = opacity ?? 1;
    ctx.textAlign = 'center'; ctx.font = '11px Georgia'; ctx.fillStyle = COLORS[ship.team];
    ctx.fillText(ship.name.toUpperCase(), p.x, p.y + 12);
    if (!this.overview) {
      ctx.fillStyle = 'rgba(1,12,20,.7)'; ctx.fillRect(p.x - 47, p.y + 20, 94, 3);
      ctx.fillStyle = COLORS[ship.team]; ctx.fillRect(p.x - 47, p.y + 20, 94 * ship.hp / ship.maxHp, 3);
      if (own) { ctx.font = '9px system-ui'; ctx.fillStyle = '#b7c7bf'; ctx.fillText(ship.phase === 'sinking' ? 'SINKING' : 'YOUR SHIP', p.x, p.y + 38); }
    }
    ctx.globalAlpha = 1;
  }
  drawEffect(e) {
    if (e.kind === 'material-hit') return;
    const { ctx } = this, p = this.project(e.x, e.y, e.z??(e.kind === 'muzzle' ? 1 : .2)), t = e.age / e.life, u = this.unit * this.camera.zoom;
    const radius=u*Math.max(.6+t,.5+t*2,.2+t*TUNING.blastRadius)+3;
    if(!screenBoundsVisible(this,p.x-radius,p.y-radius,p.x+radius,p.y+radius))return;
    ctx.globalAlpha = 1 - t;
    if (['muzzle', 'impact', 'explosion'].includes(e.kind)) {
      const radius = e.kind === 'explosion' ? .5 + t * 2 : .6 + t;
      const glow = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, u * radius);
      glow.addColorStop(0, '#ffefb6'); glow.addColorStop(.2, '#f7b468'); glow.addColorStop(1, 'rgba(183,86,36,0)'); ctx.fillStyle = glow;
      ctx.beginPath(); ctx.arc(p.x, p.y, u * radius, 0, Math.PI * 2); ctx.fill();
    }
    if (e.kind !== 'muzzle') {
      ctx.strokeStyle = e.kind === 'impact' ? '#dfb17a' : '#b2ddd5'; ctx.lineWidth = 2 - t;
      const radius = e.kind === 'explosion' ? .2 + t * TUNING.blastRadius : .2 + t * 1.8;
      ctx.beginPath(); ctx.ellipse(p.x, p.y, u * radius, u * radius * .45, 0, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
  drawRepairDeck(ship,piece){
    const ctx=this.ctx,vertices=[[-.5,-.5],[.5,-.5],[.5,.5],[-.5,.5]],top=vertices.map(([x,y])=>{const w=localToWorld(ship,{x:piece.x+x,y:piece.y+y});return this.project(w.x,w.y,surfaceZ(ship,piece.z));});
    ctx.save();ctx.globalAlpha=.45;ctx.fillStyle=REPAIR_GREEN;ctx.strokeStyle=REPAIR_GREEN;ctx.beginPath();top.forEach((p,i)=>ctx[i?'lineTo':'moveTo'](p.x,p.y));ctx.closePath();ctx.fill();ctx.stroke();ctx.restore();
  }
  drawEnvironmentLighting(){
    this.environment=environmentState(this.oceanTime,this.viewState?.oceanEffects,this.skyMode??'auto');
    if(this.overview)return;
    const rgb=p45Light(this.environment);
    if(rgb.every(c=>c===1))return;
    const ctx=this.ctx;ctx.save();ctx.globalCompositeOperation='multiply';ctx.fillStyle=`rgb(${rgb.map(c=>Math.round(c*255)).join(',')})`;ctx.fillRect(0,0,this.width,this.height);ctx.restore();
  }
  renderStats(){
    const readback=this.outfitPainter?.p45Readback;
    const ocean=this.water.ocean;
    return {mode:this.cameraController?.mode??'p45',...this.renderWork,rasters:this.painter.renders,crewRasters:this.outfitPainter?.renders??0,crewReadbacks:readback?.frameReads??0,crewReadbackBytes:readback?.frameBytes??0,crewAtlasBytes:readback?.raw?.byteLength??0,
      deckGeometryBuilds:[...this.blueprints.values()].reduce((n,a)=>n+(a.deckGeometry?.builds??0),0),shipRotationBuilds:[...this.blueprints.values()].reduce((n,a)=>n+(a.geometry?.rotations??0),0),surfaceGeometryBuilds:this.painter.geometry.builds,workerSurfaceGeometryBuilds:this.painter.workerGeometryBuilds??0,workerSurfaceGeometryHits:this.painter.workerGeometryHits??0,oceanGridBuilds:ocean?.geometry?.builds??0,oceanVertexUploadBytes:this.renderWork?(ocean?.accelerator?.vertexUploadBytes??0):0};
  }
  drawWaterSurface(state, view) {
    this.water.paint(this.ctx, view, .5, this.presentation.value.waterPixelSize);
  }
  drawLighting() {
    if (!this.width || !this.height) return;
    if (!this.lightOverlay) {
      this.lightOverlay = canvas(this.canvas.width, this.canvas.height);
      const ctx = pixelContext(this.lightOverlay); ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      const light = ctx.createRadialGradient(this.width * .45, this.height * .35, 40, this.width * .5, this.height * .5, this.width * .75);
      light.addColorStop(0, 'rgba(56,149,208,.08)'); light.addColorStop(1, 'rgba(0,12,36,.30)');
      ctx.fillStyle = light; ctx.fillRect(0, 0, this.width, this.height);
    }
    this.ctx.drawImage(this.lightOverlay, 0, 0, this.width, this.height);
  }
  drawVignette() {
    if (!this.width || !this.height) return;
    if (!this.vignetteOverlay) {
      this.vignetteOverlay = canvas(1, this.canvas.height);
      const ctx = pixelContext(this.vignetteOverlay), g = ctx.createLinearGradient(0, 0, 0, this.canvas.height);
      g.addColorStop(0, 'rgba(3,15,25,.55)'); g.addColorStop(.2, 'rgba(3,15,25,0)'); g.addColorStop(.8, 'rgba(3,15,25,0)'); g.addColorStop(1, 'rgba(3,15,25,.6)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, 1, this.canvas.height);
    }
    this.ctx.drawImage(this.vignetteOverlay, 0, 0, this.width, this.height);
  }
  mapPosition(state){const actor=state.crew.find(a=>a.id===this.selected),ship=state.ships.find(s=>s.team===actor?.team);return {actor,point:this.crewPosition(actor,ship,1)};}
  drawPixelMap(state,player){
    const {ctx}=this,{point,actor}=this.mapPosition(state),floor=actorSourceFloor(actor,point,this.landClient.world),scale=Math.max(.001,Math.min((this.width-32)/state.map.width,(this.height-88)/state.map.height)),w=state.map.width*scale,h=state.map.height*scale,left=(this.width-w)/2,top=48+(this.height-88-h)/2;
    this.chartView={left,top,scale,mapWidth:state.map.width,mapHeight:state.map.height};this.mapFloor=floor;ctx.fillStyle='#171717';ctx.fillRect(0,0,this.width,this.height);ctx.save();ctx.translate(left,top);const view=(this.minimapTerrain??=new MinimapTerrain()).draw(ctx,state.map,w,h,{floor});
    this.drawMapMarkers(ctx,state,state.ships,view,w,h,point);ctx.restore();ctx.fillStyle='#ddd';ctx.textAlign='left';ctx.font='14px Verdana';ctx.fillText(state.map.name??'Map',16,26);ctx.font='11px Verdana';ctx.fillText('Floor '+floor+' · M / Esc to return',16,this.height-16);ctx.fillStyle='#fff';ctx.fillText('N',left+4,top+14);
  }
  drawMapMarkers(ctx,state,ships,view,width,height,player){
    for(const island of state.map.islands?.length?terrainView(state):[]){const p=pixelMapPoint(view,island,width,height),w=Math.max(1,Math.round(island.radius/view.width*width*2)),h=Math.max(1,Math.round(island.radius/view.height*height*2));ctx.fillStyle=terrainColor(island.kind);ctx.fillRect(Math.round(p.x-w/2),Math.round(p.y-h/2),w,h);}
    const vortex=state.oceanEffects?.vortex;if(vortex){const p=pixelMapPoint(view,vortex,width,height);ctx.fillStyle='#9933cc';ctx.fillRect(Math.round(p.x)-1,Math.round(p.y)-1,3,3);}
    for(const s of ships){const p=pixelMapPoint(view,s,width,height);if(p.x<0||p.y<0||p.x>width||p.y>height)continue;ctx.fillStyle=COLORS[s.team]??'#aaa';ctx.fillRect(Math.round(p.x)-1,Math.round(p.y)-1,3,3);}
    if(player){const p=pixelMapPoint(view,player,width,height);ctx.fillStyle='#fff';ctx.fillRect(Math.round(p.x)-3,Math.round(p.y),7,1);ctx.fillRect(Math.round(p.x),Math.round(p.y)-3,1,7);}
  }
  drawMinimap(state, ships) {
    if(!this.minimap)return;const ctx=pixelContext(this.minimap),w=this.minimap.width,h=this.minimap.height,{point,actor}=this.mapPosition(state),floor=actorSourceFloor(actor,point,this.landClient.world),view=(this.minimapTerrain??=new MinimapTerrain()).draw(ctx,state.map,w,h,{point,floor,local:true});this.drawMapMarkers(ctx,state,ships,view,w,h,point);this.minimapOverlay?.(ctx,view,w,h,floor);
  }
}

export async function loadShipModels(url = new URL('../assets/models.json', import.meta.url)) {
  const response = await fetch(url); if (!response.ok) throw new Error('Could not load the ship models'); return response.json();
}
