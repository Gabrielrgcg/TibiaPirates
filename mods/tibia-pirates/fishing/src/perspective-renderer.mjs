import {PreparationBudget} from '../../naval/src/preparation-budget.mjs';
import {ScenePrograms} from '../../naval/src/scene-programs.mjs';
import {shipClass} from '../../naval/src/ship-classes.mjs';
import {bindDistanceFog,bindSceneDistanceFog,RENDER_DISTANCE,CAVE_DISTANCE} from './render-distance.mjs';
import {bridgeP45Projection,p45WorldClip} from './camera-projection.mjs';
import {PerspectiveCoast} from './perspective-coast.mjs';
import {LandScene,bindLandCutaway} from '../../naval/src/land-scene.mjs';
import {surfaceNormal,landFloorHeight,LAND_STOREY_HEIGHT} from '../../naval/src/land-surfaces.mjs';
import {floorVisibility,actorSourceFloor,floorIsVisible} from '../../naval/src/floor-visibility.mjs';
import {cableAttachment} from './cables.mjs';
import {HeroEffects3D} from '../../naval/src/hero-effects.mjs';
import {preparePrograms} from '../../naval/src/program-preparation.mjs';
import {HeroProgramWarmup} from '../../naval/src/hero-program-warmup.mjs';
import {SEA_SURFACE_GLSL} from './sea-surface-shader.mjs';
import {PixelOutline} from './pixel-outline.mjs';
import {CaveSeabed} from './cave-seabed.mjs';
import {CameraOcclusion,bindCameraOcclusion,cameraOccluder} from './camera-occlusion.mjs';
import {tetherTarget,tetherEnd,harpoonMount} from '../../naval/src/harpoon-tether.mjs';
import {bloodPuffs,creatureFrameKey,bodyOpacity} from '../../naval/src/feeding-visuals.mjs';
import {FEEDING} from '../../naval/src/crew-aftermath.mjs';
import {interactionHighlight} from '../../naval/src/interaction.mjs';
import {allWeapons} from '../../naval/src/weapon-profile.mjs';
import {extractionSites} from '../../naval/src/deck-damage.mjs';
import * as THREE from '../../naval/vendor/three/three.module.min.js';
import {terrainView,terrainElevation} from '../../naval/src/floating-terrain.mjs';
import {CAMERA_SETTINGS,cameraRenderBudget,cameraBodyOpacity} from './camera.mjs';
import {NAVAL_BASIS,navalPoint,navalFromPoint,navalTransform,surfaceTemplate,rayPlanePoint,markActiveRange} from './perspective-geometry.mjs';
import {createCaravelBlueprint,localToWorld,shipObjects} from '../../naval/src/naval-core.mjs';
import {netLineStyle} from './stern-net-visuals.mjs';
import {RopePatternMesh} from './rope-pattern-mesh.mjs';
import {surfaceModelAtPose} from '../../naval/src/surface-pose.mjs';
import {damageVariant,brokenRoles} from '../../naval/src/damage-visuals.mjs';
import {sailAppearance,isSailModel} from '../../naval/src/sail-rigging.mjs';
import {constructionCutaway,constructionPieceVisible} from '../../naval/src/construction-view.mjs';
import {oarPose} from '../../naval/src/oars.mjs';
import {HERO_RASTER} from '../../naval/src/hero-appearance.mjs';
import {WORLD_PIXELS_PER_METRE} from '../../naval/src/hero-models.mjs';
import {waterPose} from '../../naval/src/combat-visuals.mjs';
import {createHeroSurface,disposeHeroSurface,setHeroSurfaceTarget} from './perspective-heroes.mjs';
import {LEVIATHAN_MODEL_EXTENT} from './leviathan.mjs';
import {TENTACLE_LENGTH} from './tentacle-animation.mjs';
import {strikePath} from './kraken-encounter.mjs';
import {hardwareAnchorMount} from '../../naval/src/ship-hardware.mjs';
import {componentOperational} from '../../naval/src/component-damage.mjs';
import {ANCHOR_EYE_HEIGHT} from '../../naval/vendor/tibiacraft/ship-anchors.mjs';
import {PerspectiveEnvironment} from './perspective-environment.mjs';
import {interpolateProjectiles} from '../../naval/src/client-motion.mjs';
import {trajectoryPoints} from '../../naval/src/weapon-ballistics.mjs';
import {netPreviewPaths} from '../../naval/src/net-trajectory.mjs';
import {splashGeometry,isImpactSplash} from '../../naval/src/water-splash.mjs';
import {weaponModelAtPitch} from '../../naval/src/weapon-geometry.mjs';
import {waterAppearance,WATER_ATTENUATION,SUBMERGED_ALPHA,INVISIBLE_WATER_DEPTH,SEABED_FADE_GLSL} from '../../naval/src/water-material.mjs';
import {PerspectiveVisibility} from './perspective-visibility.mjs';
import {GpuTimer} from '../../naval/src/gpu-timer.mjs';
import {GpuCrewAtlas} from '../../naval/src/gpu-crew-atlas.mjs';
import {PerspectiveFoundations} from './perspective-foundations.mjs';
import {RetainedShips} from './retained-ships.mjs';
import {ShipGeometry} from '../../naval/src/ship-geometry.mjs';

const radians=Math.PI/180,unitBox=new THREE.Box3(new THREE.Vector3(-.5,-.5,-.5),new THREE.Vector3(.5,.5,.5)),ROPE_WHITE=[1,1,1];
const instanceLimits={Cube:32768,Sphere:16384,Cylinder:16384};

/** Perspective is a second presentation of the existing snapshots, with no simulation tick. */
export class PerspectiveRenderer{
 constructor(host,controller,onFailure){
  this.host=host;this.controller=controller;this.templates=new Map();this.crews=new Map();this.batches=new Map();this.blueprints=new Map();this.follow=4;
  this.visibility=new PerspectiveVisibility();this.queue=[];this.mortarPlacements=[];this.culled=0;
  this.canvas=document.createElement('canvas');this.canvas.className='dw-perspective';this.canvas.setAttribute('aria-hidden','true');host.canvas.after(this.canvas);
  try{this.renderer=new THREE.WebGLRenderer({canvas:this.canvas,antialias:false,powerPreference:'low-power'});}catch(error){this.canvas.remove();throw error;}
  this.renderer.setPixelRatio(host.presentation.pixelRatio(globalThis.devicePixelRatio||1));this.renderer.outputColorSpace=THREE.SRGBColorSpace;
  this.renderer.info.autoReset=false;this.programs=new ScenePrograms(this.renderer,(material,object)=>{bindDistanceFog(material,this.distanceFog);for(let o=object;o;o=o.parent)if(cameraOccluder(o.userData.owner)){bindCameraOcclusion(material,this.occlusion.uniforms);break;}});
  this.multiDrawScenery=this.renderer.extensions.has('WEBGL_multi_draw');
  this.gpuTimer=new GpuTimer(this.renderer.getContext());
  this.crewAtlas=new GpuCrewAtlas(this.renderer,(host.outfitPainter.raster??HERO_RASTER).size);
  this.scene=new THREE.Scene();this.scene.background=new THREE.Color('#163943');this.scene.fog=new THREE.Fog('#163943',RENDER_DISTANCE.near,RENDER_DISTANCE.far);this.distanceFog={renderFogRange:{value:new THREE.Vector2(RENDER_DISTANCE.near,RENDER_DISTANCE.far)},renderFogColor:{value:this.scene.fog.color}};
  this.camera=new THREE.PerspectiveCamera(CAMERA_SETTINGS.fov,1,CAMERA_SETTINGS.near,CAMERA_SETTINGS.far);this.camera.rotation.order='YXZ';
  this.hemi=new THREE.HemisphereLight(0xd7eee3,0x35494a,2);this.sun=new THREE.DirectionalLight(0xffe4b5,2);this.sun.position.set(-6,15,8);this.scene.add(this.hemi,this.sun);
  this.material=new THREE.MeshLambertMaterial({flatShading:true});
  this.seaUniforms={uSeaBase:{value:0},uSeaTime:{value:0},uWaveCount:{value:0},uWaves:{value:Array.from({length:6},()=>new THREE.Vector4())},uVortex:{value:new THREE.Vector4()},uVortexDepth:{value:0}};
  this.occlusion=new CameraOcclusion(Boolean(host.resolveFloorVisibility));this.outline=new PixelOutline(this.renderer,this.seaUniforms,this.occlusion.uniforms);
  this.material.onBeforeCompile=shader=>{
   Object.assign(shader.uniforms,this.seaUniforms);
   shader.vertexShader='attribute float seabed; varying float vSeabed; varying vec3 vSeaWorld;\n'+shader.vertexShader;
   shader.vertexShader=shader.vertexShader.replace('#include <project_vertex>',`#include <project_vertex>
    vec4 seaPoint=vec4(transformed,1.0);
    #ifdef USE_INSTANCING
      seaPoint=instanceMatrix*seaPoint;
    #endif
    vSeabed=seabed;vSeaWorld=(modelMatrix*seaPoint).xyz;`);
   shader.fragmentShader='varying float vSeabed; varying vec3 vSeaWorld;\n'+SEA_SURFACE_GLSL+SEABED_FADE_GLSL+shader.fragmentShader;
   shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`float depth=max(0.0,seaHeight(vec2(vSeaWorld.x,-vSeaWorld.z))-vSeaWorld.y);
    float transmission=exp(-depth*.35);if(transmission*.84<.02)discard;
    if(vSeabed>-999.0){
      float fade=seabedFade(-depth,seaHeight(vec2(vSeaWorld.x,-vSeaWorld.z))-vSeabed);
      if(fade<.002)discard;
      #ifdef TERRAIN_TRANSLUCENT
        diffuseColor.a*=fade;
      #else
        transmission*=fade;
      #endif
    }
    outgoingLight=mix(vec3(.035,.18,.23),outgoingLight*mix(vec3(1.0),vec3(.48,.82,.86),smoothstep(0.0,.08,depth)),transmission);
    #include <opaque_fragment>`);
  };
  bindCameraOcclusion(this.material,this.occlusion.uniforms);
  this.foundations=new PerspectiveFoundations(this.scene,this.material);
  for(const [kind,geometry,capacity]of [['Cube',new THREE.BoxGeometry(1,1,1),8192],['Sphere',new THREE.SphereGeometry(.5,12,8),4096],['Cylinder',new THREE.CylinderGeometry(.5,.5,1,12).rotateX(Math.PI/2),4096]]){
   const mesh=new THREE.InstancedMesh(geometry,this.material,capacity);mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);mesh.frustumCulled=false;mesh.count=0;this.scene.add(mesh);this.batches.set(kind,{kind,mesh,capacity,owners:[]});
   mesh.instanceColor=new THREE.InstancedBufferAttribute(new Float32Array(capacity*3),3).setUsage(THREE.DynamicDrawUsage);
  }
  this.retainedShips=new RetainedShips(this.scene,this.material,kind=>this.batches.get(kind).mesh.geometry);
  const waterBudget=cameraRenderBudget('third',host.presentation.budget.waterSegments);
  this.waterGeometry=new THREE.PlaneGeometry(waterBudget.waterSize,waterBudget.waterSize,waterBudget.waterSegments,waterBudget.waterSegments).rotateX(-Math.PI/2);
  this.waterSegments=waterBudget.waterSegments;this.waterSize=waterBudget.waterSize;
  this.environment=new PerspectiveEnvironment(this);this.ready=this.environment.ready;this.waterMaterial=this.environment.waterMaterial;
  this.water=new THREE.Group();this.oceanPlane=new THREE.Mesh(this.waterGeometry,this.waterMaterial);
  this.oceanPlane.renderOrder=1;this.mappedOcean=new THREE.Group();this.water.add(this.oceanPlane,this.mappedOcean);this.scene.add(this.water);
  this.lineGeometry=new THREE.BufferGeometry();this.linePositions=new Float32Array(16384*6);this.lineColors=new Float32Array(16384*6);this.lineGeometry.setAttribute('position',new THREE.BufferAttribute(this.linePositions,3).setUsage(THREE.DynamicDrawUsage));this.lineGeometry.setAttribute('color',new THREE.BufferAttribute(this.lineColors,3).setUsage(THREE.DynamicDrawUsage));this.lineGeometry.setDrawRange(0,0);this.lines=new THREE.LineSegments(this.lineGeometry,new THREE.LineBasicMaterial({vertexColors:true}));this.lines.frustumCulled=false;this.scene.add(this.lines);
  this.lineOpacity=new Float32Array(16384*2).fill(1);this.lineGeometry.setAttribute('opacity',new THREE.BufferAttribute(this.lineOpacity,1).setUsage(THREE.DynamicDrawUsage));
  this.lines.material.transparent=true;this.lines.material.depthWrite=false;this.lines.renderOrder=2;
  this.lines.material.onBeforeCompile=shader=>{
   shader.vertexShader='attribute float opacity; varying float lineAlpha;\n'+shader.vertexShader;
   shader.vertexShader=shader.vertexShader.replace('#include <color_vertex>','#include <color_vertex>\nlineAlpha=opacity;');
   shader.fragmentShader='varying float lineAlpha;\n'+shader.fragmentShader;
   shader.fragmentShader=shader.fragmentShader.replace('#include <color_fragment>','#include <color_fragment>\ndiffuseColor.a*=lineAlpha;');
  };
  this.raycaster=new THREE.Raycaster();this.pointer=new THREE.Vector2();this.matrix=new THREE.Matrix4();this.color=new THREE.Color();
  this.splashPositions=new Float32Array(100*48*9);this.splashOpacity=new Float32Array(100*48*3);
  this.splashMeshGeometry=new THREE.BufferGeometry();this.splashMeshGeometry.setAttribute('position',new THREE.BufferAttribute(this.splashPositions,3).setUsage(THREE.DynamicDrawUsage));this.splashMeshGeometry.setAttribute('opacity',new THREE.BufferAttribute(this.splashOpacity,1).setUsage(THREE.DynamicDrawUsage));this.splashMeshGeometry.setDrawRange(0,0);
  const splashMaterial=new THREE.MeshBasicMaterial({color:0xc6edf1,side:THREE.DoubleSide,transparent:true,forceSinglePass:true,depthWrite:false});splashMaterial.onBeforeCompile=this.lines.material.onBeforeCompile;
  this.splashMesh=new THREE.Mesh(this.splashMeshGeometry,splashMaterial);this.splashMesh.frustumCulled=false;this.splashMesh.renderOrder=2;this.scene.add(this.splashMesh);
  this.bloodPositions=new Float32Array(FEEDING.maxClouds*7*16*9);this.bloodOpacity=new Float32Array(FEEDING.maxClouds*7*16*3);
  this.bloodGeometry=new THREE.BufferGeometry();this.bloodGeometry.setAttribute('position',new THREE.BufferAttribute(this.bloodPositions,3).setUsage(THREE.DynamicDrawUsage));this.bloodGeometry.setAttribute('opacity',new THREE.BufferAttribute(this.bloodOpacity,1).setUsage(THREE.DynamicDrawUsage));this.bloodGeometry.setDrawRange(0,0);
  const bloodMaterial=new THREE.MeshBasicMaterial({color:0xa5081a,side:THREE.DoubleSide,transparent:true,forceSinglePass:true,depthWrite:false});bloodMaterial.onBeforeCompile=this.lines.material.onBeforeCompile;
  this.bloodMesh=new THREE.Mesh(this.bloodGeometry,bloodMaterial);this.bloodMesh.frustumCulled=false;this.bloodMesh.renderOrder=1;this.scene.add(this.bloodMesh);
  this.onLost=event=>{event.preventDefault();onFailure('Perspective graphics were lost. Returned to P45.');};this.canvas.addEventListener('webglcontextlost',this.onLost);
 }
 resize(){
  const {width,height,presentation}=this.host;if(width<=0||height<=0)return false;
  const ratio=presentation.pixelRatio(globalThis.devicePixelRatio||1),fov=this.host.cinematicView?.fov??presentation.value.fov;
  const range=this.rangeBudget=cameraRenderBudget(this.renderMode??this.controller.mode,presentation.budget.waterSegments);
  if(this.width!==width||this.height!==height||this.ratio!==ratio||this.camera.fov!==fov||this.camera.far!==range.far){this.width=width;this.height=height;this.ratio=ratio;this.renderer.setPixelRatio(ratio);this.renderer.setSize(width,height,false);this.camera.aspect=width/height;this.camera.fov=fov;this.camera.far=range.far;this.camera.updateProjectionMatrix();}
  return true;
 }
 async warmup(){
  if(this.disposed||this.warmSurface)return;
  // World compiles its actual room, lights and visible outfits through ScenePrograms.
  if(this.host.cardinalCamera){
   this.crewAtlas.begin([]);await this.crewAtlas.warmup();if(!this.disposed)await this.outline.warmup();return;
  }
  const painter=this.host.outfitPainter;
  const surface=this.warmSurface=createHeroSurface(painter.raster??HERO_RASTER);this.scene.add(surface);
  try{
   if(this.distanceFog)bindSceneDistanceFog(this.scene,this.distanceFog);
   await preparePrograms(this.renderer,this.scene,this.camera,this.outline.color,{draw:()=>!this.disposed});
   if(this.disposed)return;
   // P45 keeps drawing while this context prepares. Never add warmup actors to its scene.
   if(painter.library){const scene=new THREE.Scene();for(const light of painter.scene.children.filter(o=>o.isLight))scene.add(light.clone());this.heroWarmup=new HeroProgramWarmup(painter.library,scene);await this.heroWarmup.prepare(this.renderer,this.camera,this.crewAtlas.target);}
   this.crewAtlas.begin([]);await this.crewAtlas.warmup();await this.outline.warmup();
  }finally{surface.removeFromParent();}
 }
 template(key,model,revision=''){
  let entry=this.templates.get(key);
  if(entry?.revision!==revision){entry={revision,parts:surfaceTemplate(model)};this.templates.delete(key);this.templates.set(key,entry);}
  if(this.templates.size>160)this.templates.delete(this.templates.keys().next().value);
  return entry.parts;
 }
 marineBatch(kind){
  const key='Marine:'+kind,existing=this.batches.get(key);if(existing)return existing;
  // All fish share a depth pass, so hidden fins and overlapping body parts never stack opacity.
  if(!this.marineMaterial){
   this.marineMaterial=new THREE.MeshLambertMaterial({flatShading:true,transparent:true,depthFunc:THREE.EqualDepth,depthWrite:false});
   this.marineDepthMaterial=new THREE.MeshBasicMaterial({transparent:true,colorWrite:false,blending:THREE.NoBlending,depthWrite:true});
   for(const material of [this.marineMaterial,this.marineDepthMaterial])material.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,this.seaUniforms);
    shader.vertexShader=SEA_SURFACE_GLSL+'varying float fishHeight;\n'+shader.vertexShader.replace('#include <project_vertex>',`#include <project_vertex>
     vec3 fishPoint=(modelMatrix*instanceMatrix*vec4(transformed,1.0)).xyz;
     fishHeight=fishPoint.y-seaHeight(vec2(fishPoint.x,-fishPoint.z));`);
    const shade=material.colorWrite?`
     float under=1.0-clamp((fishHeight+.04)/.08,0.0,1.0);
     diffuseColor.a*=mix(1.0,${SUBMERGED_ALPHA}*exp(min(fishHeight,0.0)*${WATER_ATTENUATION}),under);
     diffuseColor.rgb*=mix(vec3(1.0),vec3(.48,.82,.86),under);`:'';
    shader.fragmentShader='varying float fishHeight;\n'+shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
     if(fishHeight<-${INVISIBLE_WATER_DEPTH})discard;${shade}`);
   };
  }
  const source=this.batches.get(kind).mesh.geometry,geometry=new THREE.BufferGeometry(),capacity=64;
  geometry.setIndex(source.index);
  for(const attr of ['position','normal','uv'])geometry.setAttribute(attr,source.getAttribute(attr));
  const mesh=new THREE.InstancedMesh(geometry,this.marineMaterial,capacity);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);mesh.count=0;mesh.renderOrder=1.2;mesh.frustumCulled=false;
  const depth=new THREE.InstancedMesh(geometry,this.marineDepthMaterial,0);
  depth.renderOrder=1.1;depth.frustumCulled=false;depth.visible=false;
  this.scene.add(mesh,depth);
  const batch={kind,mesh,depth,capacity,owners:[]};this.batches.set(key,batch);return batch;
 }
 syncMarineDepth(batch){
  batch.depth.instanceMatrix=batch.mesh.instanceMatrix;
  batch.depth.count=batch.mesh.count;batch.depth.visible=batch.mesh.visible=batch.mesh.count>0;
 }
 add(kind,matrix,color,owner){
  if(this.collecting){this.queue.push({kind,matrix:matrix.clone(),color,owner});return;}
  const batch=owner?.type==='creature'?this.marineBatch(kind):this.batches.get(kind);if(!batch)throw Error('Perspective scene exceeded its bounded primitive budget.');
  if(batch.mesh.count>=batch.capacity){
   const capacity=Math.min(instanceLimits[kind],batch.capacity*2);
   if(capacity<=batch.capacity)throw Error('Perspective scene exceeded its bounded primitive budget.');
   const old=batch.mesh,mesh=new THREE.InstancedMesh(old.geometry,old.material,capacity);
   mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);mesh.instanceMatrix.array.set(old.instanceMatrix.array);
   if(old.instanceColor){mesh.instanceColor=new THREE.InstancedBufferAttribute(new Float32Array(capacity*3),3);mesh.instanceColor.array.set(old.instanceColor.array);}
   mesh.count=old.count;mesh.renderOrder=old.renderOrder;mesh.frustumCulled=false;this.scene.add(mesh);this.scene.remove(old);old.dispose();
   batch.mesh=mesh;batch.capacity=capacity;
  }
  const index=batch.mesh.count++;batch.mesh.setMatrixAt(index,matrix);
  const r=(color&255)/255,g=(color>>>8&255)/255,b=(color>>>16&255)/255;
  this.color.setRGB(r,g,b,THREE.SRGBColorSpace);batch.mesh.setColorAt(index,this.color);batch.owners[index]=owner;
 }
 deckKind(outline){
  if(!outline)return 'Cube';const kind='Deck:'+JSON.stringify(outline);if(this.batches.has(kind))return kind;
  const shape=new THREE.Shape();outline.forEach(([x,y],i)=>i?shape.lineTo(x,y):shape.moveTo(x,y));shape.closePath();
  const geometry=new THREE.ExtrudeGeometry(shape,{depth:1,bevelEnabled:false}).translate(0,0,-.5),capacity=256;
  const mesh=new THREE.InstancedMesh(geometry,this.material,capacity);mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);mesh.frustumCulled=false;mesh.count=0;
  mesh.instanceColor=new THREE.InstancedBufferAttribute(new Float32Array(capacity*3),3).setUsage(THREE.DynamicDrawUsage);
  this.scene.add(mesh);instanceLimits[kind]=1024;this.batches.set(kind,{kind,mesh,capacity,owners:[]});return kind;
 }
 model(key,model,transform,owner,revision=''){
  const parts=this.template(key,model,revision);
  if(this.collecting){
   const entry=this.templates.get(key);
   if(!entry.bounds){entry.bounds=new THREE.Box3();for(const part of parts)entry.bounds.union(unitBox.clone().applyMatrix4(part.matrix));}
   const world=new THREE.Matrix4().multiplyMatrices(NAVAL_BASIS,transform),bounds=entry.bounds.clone().applyMatrix4(world);
   this.queue.push({parts,world,bounds,owner});return;
  }
  for(const part of parts){
   this.matrix.multiplyMatrices(transform,part.matrix).premultiply(NAVAL_BASIS);this.add(part.kind,this.matrix,part.color,owner);
  }
 }
 flush(){
  this.collecting=false;this.culled=0;this.visibility.update(this.camera);
  for(const command of this.queue){
   const bounds=command.bounds??unitBox.clone().applyMatrix4(command.matrix);
   if(!this.visibility.box(bounds)){this.culled++;continue;}
   if(command.parts)for(let i=0;i<command.parts.length;i++){const part=command.parts[i],matrix=this.matrix.multiplyMatrices(command.world,part.matrix);this.add(part.kind,matrix,part.color,command.owner);}
   else this.add(command.kind,command.matrix,command.color,command.owner);
  }
  this.queue.length=0;
 }
 ship(ship,before,alpha){
  if(ship.phase==='inactive'||Math.hypot(ship.x-this.camera.position.x,-ship.y-this.camera.position.z)>RENDER_DISTANCE.far+shipClass(ship).length)return;
  const h=this.host,scale=ship.visualScale??1,pose=ship.visualPose??{},objects=h.objectsFor(ship);
  const root=navalTransform(ship.x+(pose.driftX??0),ship.y+(pose.driftY??0),ship.visualSink??ship.heave??0,ship.heading+(pose.yaw??0),scale);
  root.multiply(new THREE.Matrix4().makeRotationY(pose.pitch??0)).multiply(new THREE.Matrix4().makeRotationX(pose.roll??0));
  let blueprint=this.blueprints.get(ship.id);const revision=[ship.classId,ship.hardwareRevision,ship.equipmentRevision,ship.deckRevision].join(':');
  if(blueprint?.revision!==revision){blueprint={revision,parts:createCaravelBlueprint(ship)};this.blueprints.set(ship.id,blueprint);}
  blueprint.geometry??=new ShipGeometry(blueprint.parts,ship.id);
  const geometry=blueprint.geometry,weapons=new Map(allWeapons(ship).map(w=>[w.id,w])),byId=new Map(objects.map(o=>[o.id,o]));
  const retainedRoot=new THREE.Matrix4().multiplyMatrices(NAVAL_BASIS,root);
  blueprint.dynamic??=blueprint.parts.filter(p=>isSailModel(p.kind)||weapons.has(p.objectId)||p.kind==='rudder'||p.kind==='construction-rudder-large'||/^oar-/.test(p.kind));
  const cutaway=constructionCutaway(ship,this.shipViewer),view={x:this.camera.position.x-ship.x,y:-this.camera.position.z-ship.y},c=Math.cos(ship.heading),s=Math.sin(ship.heading);
  const visibility=cutaway?[-c*view.x-s*view.y,-s*view.x+c*view.y,s*view.x-c*view.y].map(v=>v>0?1:0).join(''):'';
  const staticKey=[ship.damageRevision??0,cutaway,visibility].join(':');
  const reuse=blueprint.staticKey===staticKey&&this.retainedShips.reuse(ship.id,retainedRoot);
  for(const piece of reuse?blueprint.dynamic:blueprint.parts){
   if(!constructionPieceVisible(piece,ship,this.shipViewer,{x:this.camera.position.x-ship.x,y:-this.camera.position.z-ship.y}))continue;
   const object=byId.get(piece.objectId),owner={type:piece.kind==='deck'?'deck':object?'object':'structure',shipId:ship.id,object};
   if(piece.kind==='deck'){
    const bottom=piece.thickness?piece.z-piece.thickness:piece.z>.9?.85:0;
    const kind=this.deckKind(piece.outline);this.retainedShips.retain(ship.id,piece,`${bottom}:${JSON.stringify(piece.outline)}`,()=>[{kind,matrix:navalTransform(piece.x,piece.y,(piece.z+bottom)/2).scale(new THREE.Vector3(1,1,piece.z-bottom)),color:0xff49759e}],retainedRoot,owner);continue;
   }
   let kind=piece.kind,heading=(piece.rotation??0)*radians,model,animation=null;
   if(isSailModel(kind)){const sail=sailAppearance(ship,piece.objectId);kind=sail.kind;heading+=sail.trim;}
   const weapon=weapons.get(piece.objectId);if(weapon)heading+=weapon.yaw;
   if(kind==='pirate-heavy-mortar'){
    if(h.equipment&&componentOperational(ship,piece.objectId,'mortar')){
     const point={...localToWorld(ship,piece),z:piece.z+(ship.heave??0)};
     this.mortarPlacements.push({key:ship.id+':'+piece.objectId,point,heading:ship.heading+heading,pitch:weapon?.pitch??0,owner});
    }continue;
   }
   if(kind==='rudder'||kind==='construction-rudder-large')heading+=ship.rudderAngle??0;
   model=h.painter.models.get(kind)?.model;if(!model)continue;
   if(weapon){animation={kind:'weapon',pitch:Math.round((weapon.pitch??0)*100)/100};model=weaponModelAtPitch(model,kind,animation.pitch);}
   const roles=brokenRoles(ship,piece),variant=damageVariant(kind,roles);if(variant)model=weapon?weaponModelAtPitch(variant,kind,animation.pitch):variant;if(!model.scene.parts.length)continue;
   if(ship.oars?.some(o=>o.id===piece.objectId)&&!kind.endsWith('-lock')){
    const oar=ship.oars.find(o=>o.id===piece.objectId),old=before?.oars?.find(o=>o.id===oar.id)??oar;
    animation=oarPose(old.phase+(oar.phase-old.phase)*alpha,old.effort+(oar.effort-old.effort)*alpha);model=surfaceModelAtPose(model,animation);
   }
   const key=animation?ship.id+':'+piece.objectId:kind+':'+roles.join(',');
   const local=new THREE.Matrix4().fromArray(geometry.localMatrix(piece,heading-(piece.rotation??0)*radians));
   if(!animation&&!isSailModel(kind)&&kind!=='rudder'&&kind!=='construction-rudder-large'){
    this.retainedShips.retain(ship.id,piece,model,()=>this.template(key,model).map(part=>({...part,matrix:new THREE.Matrix4().multiplyMatrices(local,part.matrix)})),retainedRoot,owner);continue;
   }
   // A fixed pose can still change geometry through destruction, repair or refitting.
   this.model(key,model,local.premultiply(root),owner,animation?JSON.stringify([kind,roles,animation]):'',true);
  }
  blueprint.staticKey=staticKey;
  for(const object of objects.filter(o=>o.kind==='stern-net')){
   const p=localToWorld(ship,object),matrix=navalTransform(p.x,p.y,object.z+.2+(ship.heave??0),ship.heading).scale(new THREE.Vector3(.6,.6,.3)).premultiply(NAVAL_BASIS);
   this.add('Cube',matrix,0xb39762,{type:'object',shipId:ship.id,object});
  }
  for(const fitting of ship.fittings?.anchors??[]){
   if(!componentOperational(ship,fitting.id,'anchor-body'))continue;
   const active=h.viewState.anchors?.find(a=>a.shipId===ship.id&&a.partId===fitting.id);if(active?.phase==='broken')continue;
   const mount=hardwareAnchorMount(ship,fitting.id),body=active?.position??{...mount,z:mount.z+(ship.heave??0)-ANCHOR_EYE_HEIGHT},model=h.painter.models.get('anchor-body')?.model;
   if(model)this.model('anchor-body',model,navalTransform(body.x,body.y,body.z,ship.heading+fitting.rotation*radians),{type:'structure',shipId:ship.id});
  }
 }
 entities(effects){if(this.underground)return;
  const h=this.host;
  // Bound against the lowest possible wave trough so a surfacing fin cannot pop in.
  let lowestSea=(effects?.seaLevel??0)-Math.max(0,effects?.vortex?.depth??0);
  for(const wave of effects?.waves??[])lowestSea-=Math.abs(wave.amplitude);
  const invisibleBelow=lowestSea-INVISIBLE_WATER_DEPTH;
  for(const c of h.viewCreatures??[]){
   const radius=Math.max(5,c.length*2);
   if(c.z+radius<invisibleBelow||!this.visibility.sphere(navalPoint(c),radius))continue;
   const kind=c.serpentine?'sea-leviathan-chain':creatureFrameKey(c,c.speciesId==='sea-kraken'?'sea-kraken-linked':c.speciesId);
   let model=h.painter.models.get(kind)?.model;if(!model)continue;
   let scale=c.length/(h.creatureExtents.get(c.speciesId)??c.length)*32,heading=c.heading,revision='';
   if(c.serpentine){const pose=h.leviathanPose(c);model=surfaceModelAtPose(model,pose);scale=c.length/LEVIATHAN_MODEL_EXTENT*32/model.options.scale;heading=0;revision=pose.revision;}
   this.model(c.serpentine?'creature:'+c.id:kind,model,navalTransform(c.x,c.y,c.z,heading,scale),{type:'creature',creature:c},revision);
  }
  for(const arm of h.viewArms??[]){
   if(!this.visibility.sphere(navalPoint({...arm,z:h.seaLevelAt(arm)}),arm.reach*3+10))continue;
   const render=h.tentaclePose(arm,{smooth:true}),kind='kraken-arm:'+arm.variant,source=h.painter.models.get(kind)?.model;if(!source)continue;
   const key='arm:'+arm.id,revision=render.pose.revision??[render.pose.clip,render.pose.time].join(':');
   let cached=this.posed?.get(key);this.posed??=new Map();
   if(cached?.revision!==revision){cached={revision,model:surfaceModelAtPose(source,render.pose)};this.posed.set(key,cached);}
   const scale=arm.reach/TENTACLE_LENGTH*32/source.options.scale;
   this.model(key,cached.model,navalTransform(arm.x,arm.y,h.seaLevelAt(arm)+render.offset,render.heading,scale),{type:'creature',creature:arm},revision);
  }
  const alive=new Set((h.viewArms??[]).map(a=>'arm:'+a.id));for(const key of this.posed?.keys()??[])if(!alive.has(key)){this.posed.delete(key);this.templates.delete(key);}
 }
 crew({state,ships,alpha,now,player},pose){
  const h=this.host,active=new Set(state.crew.map(a=>a.id)),raster=h.outfitPainter.raster??HERO_RASTER,visible=[];
  if(!this.presented&&h.outfitPainter.prepareCapturePrograms?.(this)===false)return;
  this.landShadows??=new Map();for(const shadow of this.landShadows.values())shadow.visible=false;
  if(h.perspectiveActive)h.crewAnchors?.clear();
  for(const mesh of this.crews.values())mesh.visible=false;
  for(const source of state.crew){
   const actor=source.id===h.selected?player:source,ship=ships.find(s=>s.team===actor.team);if(!ship&&!actor.water&&!actor.krakenMotion)continue;
   if(actor.water?.consumed||actor.sharkForm)continue;
   const p=h.crewPosition(actor,ship,alpha),floor=actorSourceFloor(actor,p,h.landClient?.world);if(!floorIsVisible(this.floorVisibility,floor)||this.floorVisibility?.floor<=7&&floor>7&&h.landClient?.world?.coveredOcean?.(p))continue;const water=actor.water?waterPose(actor,now):null;
   if(this.visibility&&!this.visibility.sphere(navalPoint({...p,z:p.z+(raster.size/WORLD_PIXELS_PER_METRE)/2}),raster.size/WORLD_PIXELS_PER_METRE))continue;
   visible.push({actor,p,water,floor,d:(p.x-(this.eye?.x??0))**2+(p.y+(this.eye?.z??0))**2+(p.z-(this.eye?.y??0))**2});
  }
  visible.sort((a,b)=>Number(b.actor.id===h.selected)-Number(a.actor.id===h.selected)||Number(Boolean(a.actor.npc))-Number(Boolean(b.actor.npc))||a.d-b.d);
  const admitted=visible.slice(0,this.crewAtlas.maxTiles??64);this.crewAtlas.begin(admitted.map(({actor})=>actor.id));this.visibleCrew=admitted.length;this.deferredCrew=visible.length-admitted.length;
  for(const {actor,p,water,floor}of admitted){
   if(!h.worldLights&&(actor.terrainSupport||actor.flight)&&h.landClient.world){const ground=h.landClient.world.support(p,{rise:.03,drop:30});if(ground){let shadow=this.landShadows.get(actor.id);if(!shadow){this.landShadowGeometry??=new THREE.CircleGeometry(.26,12);shadow=new THREE.Mesh(this.landShadowGeometry,new THREE.MeshBasicMaterial({color:0x151411,transparent:true,opacity:.22,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1}));this.scene.add(shadow);this.landShadows.set(actor.id,shadow);}const normal=ground.r.length===10?surfaceNormal(ground.r,p.x,p.y):{x:0,y:0,z:1};shadow.quaternion.setFromUnitVectors(new THREE.Vector3(0,0,1),new THREE.Vector3(normal.x,normal.z,-normal.y));shadow.position.set(p.x,ground.z+.012,-p.y);shadow.material.opacity=.22/(1+Math.max(0,p.z-ground.z)*.25);shadow.visible=true;}}
   if(water&&!actor.water.carrierId)p.z=water.z+(actor.water.swimming?p.z:(actor.water.surfaceZ??h.seaLevelAt(p)));

   const tile=h.outfitPainter.perspectiveTile?.(actor,now,this.camera,p,this.width,this.height,()=>{
    const target=this.crewAtlas.target,region=this.crewAtlas.region(actor.id);
    let surface=this.crews.get(actor.id);if(!surface){surface=createHeroSurface(raster,{target,region,colorTexture:this.crewAtlas.colorTexture},h.worldLights?.crewUniforms);this.scene.add(surface);this.crews.set(actor.id,surface);}
    else setHeroSurfaceTarget(surface,target,region,this.crewAtlas.colorTexture);
    return {renderer:this.renderer,programs:this.programs,target,region,changed:r=>this.crewAtlas.changed(r)};
   });if(!tile)continue;
   const mesh=this.crews.get(actor.id);
   active.add(actor.id);mesh.material.uniforms.colorMap.value=this.crewAtlas.colorTexture;const visibility=h.landClient.world&&actor.id===h.selected&&pose.mode==='third'&&!h.cinematicView&&!this.controller.ragdoll?cameraBodyOpacity(pose.arm):1;mesh.material.uniforms.opacity.value=bodyOpacity(actor)*visibility;mesh.material.depthWrite=visibility>=.999;const skyLight=this.environment.crewLight??1;
   mesh.material.uniforms.crewFoot?.value.set(p.x,p.y,p.z,floor);
   const depth=this.floorVisibility?.localCutaway?THREE.MathUtils.clamp((landFloorHeight(7)-p.z)/LAND_STOREY_HEIGHT,0,1):0;
   mesh.material.uniforms.light.value=THREE.MathUtils.lerp(skyLight,.85,depth);mesh.visible=true;
   mesh.material.uniforms.depthShift.value.set(tile.projectionA,tile.projectionB,tile.depthDelta);
   mesh.material.uniforms.bridgeDepth.value=this.projectionMix>0&&tile.depthTransform?1:0;if(tile.depthTransform)mesh.material.uniforms.depthTransform.value.copy(tile.depthTransform);
   mesh.material.uniforms.screenBillboard.value=this.projectionMix>0?1:0;if(this.projectionMix>0){mesh.material.uniforms.screenFoot.value.copy(tile.screenFoot);mesh.material.uniforms.screenExtent.value.set(2*raster.size*tile.screenScale/this.width,2*raster.size*tile.screenScale/this.height);}
   mesh.quaternion.copy(this.camera.quaternion);
   if(h.crewAnchors&&h.perspectiveActive){
    const clip=tile.screenFoot;
    const foot={x:(1+clip.x/clip.w)*this.width/2,y:(1-clip.y/clip.w)*this.height/2};
    h.crewAnchors.set(actor.id,{world:p,foot,scale:tile.screenScale});
   }
   mesh.position.copy(tile.point);
   const offset=new THREE.Vector3((raster.size/2-raster.x)/WORLD_PIXELS_PER_METRE,(raster.y-raster.size/2)/WORLD_PIXELS_PER_METRE,0).applyQuaternion(mesh.quaternion);
   mesh.position.add(offset);mesh.scale.set(raster.size/WORLD_PIXELS_PER_METRE,raster.size/WORLD_PIXELS_PER_METRE,1);
  }
  this.crewAtlas.flush();
  for(const [id,mesh]of this.crews)if(!active.has(id)){
   this.crews.delete(id);mesh.removeFromParent();
   const pending=this.programs?.pending;
   if(pending)void pending.then(()=>disposeHeroSurface(mesh));else disposeHeroSurface(mesh);
  }
 }
 cables(frame){
  let count=0;const h=this.host,segment=(a,b,color=[.68,.59,.37],alpha=1)=>{if(count+6>this.linePositions.length)return;if(this.visibility&&!this.visibility.segment(a,b))return;this.linePositions.set([a.x,a.z,-a.y,b.x,b.z,-b.y],count);this.lineColors.set([...color,...color],count);if(this.lineOpacity){this.lineOpacity[count/3]=alpha*waterAppearance(a.z-(a.waterZ??h.seaLevelAt(a))).alpha;this.lineOpacity[count/3+1]=alpha*waterAppearance(b.z-(b.waterZ??h.seaLevelAt(b))).alpha;}count+=6;};
  const ring=(p,r,color)=>{for(let i=0;i<32;i++){const a=i*Math.PI/16,b=(i+1)*Math.PI/16;segment({x:p.x+Math.cos(a)*r,y:p.y+Math.sin(a)*r,z:p.z},{x:p.x+Math.cos(b)*r,y:p.y+Math.sin(b)*r,z:p.z},color);}};
  if(frame.state.forcePrototype&&frame.own?.extraction&&frame.own.phase==='sailing'){const home=frame.own.extraction;ring({...home,z:h.seaLevelAt(home)+.04},20,[.85,.73,.48]);}
  if(h.interactor&&!h.overview&&!h.refitting){const target=h.interactor,color=target.busy?[.94,.6,.5]:target.kind==='repair-target'?[.47,.88,.77]:[1,.88,.63];
    for(const [a,b]of interactionHighlight(target))segment(target.world?a:{...localToWorld(frame.own,a),z:a.z+(frame.own.heave??0)},target.world?b:{...localToWorld(frame.own,b),z:b.z+(frame.own.heave??0)},color);
  }
  for(const cable of frame.state.cables??[]){
   const ship=frame.ships.find(s=>s.id===cable.shipId),creature=(h.viewCreatures??[]).find(c=>c.id===cable.targetId);if(!ship||!creature)continue;
   const {a,b}=cableAttachment(ship,creature,cable);segment(a,b);
  }
  if(h.sternNetVisuals&&frame.ships.some(s=>s.sternNet?.phase==='deployed'))this.netRopeMesh??=new RopePatternMesh(this.scene,this.lines.material.onBeforeCompile);
  this.netRopeMesh?.begin(this.camera);
  if(h.sternNetVisuals)for(const ship of frame.ships){
   const stations=h.sternNetVisuals.stations(ship),net=h.sternNetVisuals.geometry(ship,h.encounterTime,{previous:h.frameBeforeShips.get(ship.id)?.sternNet,alpha:frame.alpha,sea:h.netSea});
   for(const l of stations){const style=netLineStyle(l.kind,l.ratio);segment(l.a,l.b,style.rgb,style.alpha);}
   for(const l of net){if(this.visibility&&!this.visibility.segment(l.a,l.b))continue;const style=netLineStyle(l.kind,l.ratio),color=l.ratio>.7?style.rgb:ROPE_WHITE;this.netRopeMesh.add(l,color,style.alpha*waterAppearance(l.a.z-l.a.waterZ).alpha,style.alpha*waterAppearance(l.b.z-l.b.waterZ).alpha);}
  }
  this.netRopeMesh?.finish();
  for(const rope of frame.state.tethers??[]){
   const source=frame.ships.find(s=>s.team===rope.team),target=tetherTarget({...frame.state,ships:frame.ships},rope),gun=source&&shipObjects(source).find(o=>o.id===rope.weaponId);
   if(gun&&target){const a=harpoonMount(source,rope.weaponId),b=tetherEnd(target,rope);if(rope.material==='chain'){const count=Math.max(1,Math.ceil(Math.hypot(a.x-b.x,a.y-b.y)*4));for(let n=0;n<count;n++){const point=t=>({x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t,z:a.z+(b.z-a.z)*t});segment(point(n/count),point((n+.65)/count),[.72,.8,.85]);}}else segment(a,b,rope.reeling?[.96,.84,.63]:[.72,.64,.49]);}
  }
  for(const ship of frame.ships)for(const site of extractionSites(frame.state,ship)){const p=localToWorld(ship,site),z=site.z+(ship.heave??0);segment({x:p.x-.12,y:p.y,z:z+.02},{x:p.x+.12,y:p.y,z:z+.35},[1,.6,.35]);ring({...p,z:z+.03},.2,[1,.6,.35]);}
  for(const p of interpolateProjectiles(frame.before,frame.state,frame.alpha)){
   if(!this.visibility.sphere(navalPoint(p),Math.max(.5,Math.hypot(p.vx,p.vy,p.vz)*.035)))continue;
   if(p.kind==='mortar'){const mesh=h.equipment?.place(this.scene,p.id,'pirate-mortar-cannonball',p,Math.atan2(p.vy,p.vx),0,{type:'projectile'});if(mesh)this.rigidObjects.push(mesh);}
   if(p.kind==='harpoon'){const ship=frame.ships.find(s=>s.team===p.team),mount=ship&&harpoonMount(ship,p.weaponId);if(mount)segment(mount,p,p.material==='chain'?[.72,.8,.85]:[.72,.64,.49]);}
   segment(p,{x:p.x-p.vx*.035,y:p.y-p.vy*.035,z:p.z-p.vz*.035},p.kind==='harpoon'?[.85,.93,.92]:[1,.87,.6]);
  }
  let splashCount=0;
  for(const e of frame.state.effects??[])if(isImpactSplash(e)){
   if(this.visibility&&!this.visibility.sphere(navalPoint(e),12*(e.scale??1)+4))continue;
   const shape=splashGeometry(e,{detail:h.presentation?.budget.splashDetail??1});for(const [a,b]of shape.lines)segment(a,b,[.74,.93,.97],shape.alpha);
   for(const p of shape.droplets)segment({...p,z:p.z-p.radius*2},{...p,z:p.z+p.radius*2},[.91,.98,1],shape.alpha);
   if(this.splashPositions)for(const tri of shape.triangles)for(const p of tri){if(splashCount+3>this.splashPositions.length)break;this.splashPositions.set([p.x,p.z,-p.y],splashCount);this.splashOpacity[splashCount/3]=shape.alpha*.38;splashCount+=3;}
  }
  for(const leak of h.deckLeakFrames??[]){
   if(this.visibility&&!this.visibility.sphere(navalPoint(leak.position),2))continue;
   for(const [a,b]of leak.lines)segment(a,b,[.83,.94,.93],.48);
   if(this.splashPositions)for(const indices of [[0,1,2],[0,2,3]])for(const i of indices){if(splashCount+3>this.splashPositions.length)break;const p=leak.quad[i];this.splashPositions.set([p.x,p.z,-p.y],splashCount);this.splashOpacity[splashCount/3]=leak.alpha;splashCount+=3;}
  }
  if(this.splashMeshGeometry){markActiveRange(this.splashMeshGeometry.attributes.position,splashCount);markActiveRange(this.splashMeshGeometry.attributes.opacity,splashCount/3);this.splashMeshGeometry.setDrawRange(0,splashCount/3);}
  let bloodCount=0;
  for(const cloud of frame.state.bloodClouds??[])for(const puff of bloodPuffs(cloud)){
   const cos=Math.cos(puff.heading),sin=Math.sin(puff.heading),z=h.seaLevelAt(puff)+.03;
   const at=a=>{const x=Math.cos(a)*puff.rx,y=Math.sin(a)*puff.ry;return [puff.x+x*cos-y*sin,z,-puff.y-x*sin-y*cos];};
   const sides=h.presentation?.budget.bloodSegments??16;
   for(let i=0;i<sides;i++){
    if(bloodCount+9>this.bloodPositions.length)break;
    this.bloodPositions.set([puff.x,z,-puff.y,...at(i*Math.PI*2/sides),...at((i+1)*Math.PI*2/sides)],bloodCount);
    this.bloodOpacity.set([puff.alpha,0,0],bloodCount/3);bloodCount+=9;
   }
  }
  markActiveRange(this.bloodGeometry.attributes.position,bloodCount);markActiveRange(this.bloodGeometry.attributes.opacity,bloodCount/3);this.bloodGeometry.setDrawRange(0,bloodCount/3);
  const weapon=allWeapons(frame.own).find(w=>w.id===frame.player.stationId),aim=weapon&&h.weaponAim(frame.own,weapon);
  if(aim){const points=trajectoryPoints(aim);for(let i=1;i<points.length;i++)segment(points[i-1],points[i],aim.clamped?[1,.6,.3]:[.9,.81,.6],.65);ring(aim.target,.25,aim.clamped?[1,.6,.3]:[.9,.81,.6]);}
  h.netPreview=h.netAimPreview(frame);for(const path of netPreviewPaths(h.netPreview,h.netPreview?.seaLevel)){for(let i=1;i<path.points.length;i++)if(path.kind!=='arc'||i%2)segment(path.points[i-1],path.points[i],[.95,.82,.55],path.kind==='area'?.95:.65);}
  for(const ship of frame.ships)if(ship.phase==='sailing'&&h.presentation.budget.deckLines)for(const piece of this.blueprints.get(ship.id)?.parts??[])if(piece.kind==='deck'&&constructionPieceVisible(piece,ship,frame.player,{x:this.camera.position.x-ship.x,y:-this.camera.position.z-ship.y})){
   if(!this.visibility.sphere(navalPoint({...localToWorld(ship,piece),z:piece.z+(ship.heave??0)}),Math.max(1,ship.visualScale??1)))continue;
   const at=(x,y)=>({...localToWorld(ship,{x,y}),z:piece.z+(ship.heave??0)+.006});
   for(const y of [-.49,-.17,.17,.49])segment(at(piece.x-.49,piece.y+y),at(piece.x+.49,piece.y+y),[.12,.065,.025]);
   for(const x of [-.49,.49])segment(at(piece.x+x,piece.y-.49),at(piece.x+x,piece.y+.49),[.12,.065,.025]);
  }
  for(const ship of frame.ships)for(const fitting of ship.fittings?.anchors??[]){
   const mount=hardwareAnchorMount(ship,fitting.id),active=frame.state.anchors?.find(a=>a.shipId===ship.id&&a.partId===fitting.id);mount.z+=ship.heave??0;
   const base=localToWorld(ship,fitting);segment({...base,z:fitting.z+.3+(ship.heave??0)},mount);
   if(active?.phase!=='broken'){const body=active?.position??{...mount,z:mount.z-ANCHOR_EYE_HEIGHT};segment(mount,{...body,z:body.z+ANCHOR_EYE_HEIGHT});}
  }
  for(const arm of h.viewArms??[]){
   const held=['holding','carrying','whipping'].includes(arm.state),warning=arm.state==='warning';
   if((held||warning)&&arm.tip)ring({...arm.tip,z:arm.tip.z+.04},warning?.6:.35,held?[1,.25,.17]:[1,.65,.17]);
   if(arm.attack&&h.encounterTime<arm.attack.impactAt){const path=strikePath(arm);for(let i=1;i<path.length;i++)segment({...path[i-1],z:h.seaLevelAt(path[i-1])+.08},{...path[i],z:h.seaLevelAt(path[i])+.08},[1,.42,.12]);}
  }
  for(const c of h.viewCreatures??[])if(c.attackAt!==null&&c.attackPoint)ring({...c.attackPoint,z:h.seaLevelAt(c.attackPoint)+.08},2,[1,.42,.12]);
  for(const c of h.viewCreatures??[])if(c.breach?.phase==='warning')ring({...c.breach.landing,z:h.seaLevelAt(c.breach.landing)+.08},c.breach.radius,[1,.42,.12]);
  markActiveRange(this.lineGeometry.attributes.position,count);markActiveRange(this.lineGeometry.attributes.color,count);if(this.lineGeometry.attributes.opacity)markActiveRange(this.lineGeometry.attributes.opacity,count/3);this.lineGeometry.setDrawRange(0,count/3);
 }
 repairGhosts(frame){
  const preview=this.host.repairPreview;if(!preview)return;const ship=frame.ships.find(s=>s.id===preview.shipId);if(!ship)return;
  this.repairMaterial??=new THREE.MeshBasicMaterial({color:0xffffff,transparent:true,opacity:.42,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1});
  const add=(kind,matrix)=>{
   const name='Repair:'+kind;if(!this.batches.has(name)){const geometry=this.batches.get(kind).mesh.geometry.clone(),capacity=256,mesh=new THREE.InstancedMesh(geometry,this.repairMaterial,capacity);mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);mesh.frustumCulled=false;mesh.instanceColor=new THREE.InstancedBufferAttribute(new Float32Array(capacity*3),3).setUsage(THREE.DynamicDrawUsage);mesh.count=0;this.scene.add(mesh);this.batches.set(name,{kind:name,mesh,capacity,owners:[]});instanceLimits[name]=4096;}
   this.add(name,matrix,0xff45ff8a,null);
  };
  const root=navalTransform(ship.x,ship.y,ship.heave??0,ship.heading,ship.visualScale??1),weapons=new Map(allWeapons(ship).map(w=>[w.id,w]));
  for(const piece of preview.pieces){
   if(!constructionPieceVisible(piece,ship,frame.player))continue;
   const weapon=weapons.get(piece.objectId);let kind=piece.kind,heading=(piece.rotation??0)*radians+(weapon?.yaw??0);
   if(isSailModel(kind)){const sail=sailAppearance(ship,piece.objectId);kind=sail.kind;heading+=sail.trim;}
   if(kind==='rudder'||kind==='construction-rudder-large')heading+=ship.rudderAngle??0;
   const transform=new THREE.Matrix4().multiplyMatrices(root,navalTransform(piece.x,piece.y,piece.z,heading));
   if(kind==='deck'){add('Cube',transform.premultiply(NAVAL_BASIS).scale(new THREE.Vector3(1,1,.12)));continue;}
   if(kind==='pirate-heavy-mortar'){
    const p={...localToWorld(ship,piece),z:piece.z+(ship.heave??0)};
    if(!this.visibility.sphere(navalPoint(p),1.5))continue;
    const mesh=this.host.equipment?.place(this.scene,'repair:'+ship.id+':'+piece.objectId,kind,p,ship.heading+heading,weapon?.pitch??0,null);
    if(mesh){mesh.traverse(o=>{if(o.isMesh)o.material=this.repairMaterial;});this.rigidObjects.push(mesh);}continue;
   }
   let model=this.host.painter.models.get(kind)?.model;if(!model)continue;if(weapon)model=weaponModelAtPitch(model,kind,Math.round((weapon.pitch??0)*100)/100);
   for(const part of this.template('repair:'+kind,model,weapon?String(Math.round((weapon.pitch??0)*100)/100):''))add(part.kind,new THREE.Matrix4().multiplyMatrices(transform,part.matrix).premultiply(NAVAL_BASIS));
  }
 }
 positionCamera(pose,frame){
  const cinematic=this.host.cinematicView;this.follow=pose.arm;this.renderedPitch=pose.pitch;
  const forward=new THREE.Vector3(-Math.sin(pose.yaw)*Math.cos(pose.pitch),-Math.sin(pose.pitch),-Math.cos(pose.yaw)*Math.cos(pose.pitch));
  if(cinematic){this.camera.position.copy(navalPoint(cinematic.position));this.camera.quaternion.copy(cinematic.rotation);}
  else{
   this.camera.position.copy(this.eye).addScaledVector(forward,-pose.arm);
   const water=frame?.player?.water;
   if(pose.mode==='third'&&water?.diving){
    const depth=Math.max(0,water.surfaceZ-frame.playerWorld.z),blend=Math.min(1,depth/1.5)*(1-(pose.p45Mix??0));
    const limit=Math.max(this.eye.y+.12,water.surfaceZ-.15);
    this.camera.position.y-=Math.max(0,this.camera.position.y-limit)*blend;
    // A diver can fit in a channel narrower than the third-person orbit.
    // Sweep the lens from the swimmer so it cannot look out from behind the bank.
    const start={...navalFromPoint(this.eye),floor:water.floor},end=navalFromPoint(this.camera.position);
    const hit=this.host.landClient?.world?.sweep?.(start,end,{radius:.12,height:.12});
    if(hit){
     const distance=this.camera.position.distanceTo(this.eye);
     this.camera.position.lerp(this.eye,1-Math.max(0,hit.t-.08/Math.max(.08,distance)));
     this.follow=this.camera.position.distanceTo(this.eye);
    }
   }
   this.camera.lookAt(this.eye.clone().add(forward));
  }
  if(frame){this.camera.updateMatrixWorld();bridgeP45Projection(this,frame,pose);}
  const local=this.floorVisibility?.localCutaway&&(frame?.player?.terrainSupport||frame?.player?.water);
  this.occlusion?.room?.update(this.host.landClient?.world,local&&!cinematic?frame.playerWorld:null,this.floorVisibility?.floor);
  if(local)this.occlusion.updateProjected(this.eye,this.camera,!cinematic);
  else this.occlusion?.update(this.eye,this.camera.position,pose.mode==='third'&&!cinematic);
 }
 prepareWhileWarming(frame){
  if(!frame.state.map?.coast?.raster?.stream||this.disposed)return;
  // Keep arriving geometry out of the scene Three is compiling.
  if(!this.coast){this.stagedCoast=new THREE.Group();this.coast=new PerspectiveCoast(this.stagedCoast,this.material);}
  this.prepareWorld(frame,this.controller.target('p45'),new PreparationBudget(8),false,true);
 }
 prepareWorld(frame,pose,budget,standby=false,warming=false){
  const h=this.host,p=h.cinematicView?.target??h.crewPosition(frame.player,frame.own,frame.alpha);
  const water=frame.player?.water,depth=water?.diving?Math.max(0,water.surfaceZ-p.z):0;
  const eyeHeight=h.cinematicView?0:CAMERA_SETTINGS.eye*Math.max(0,1-depth);
  this.eye??=new THREE.Vector3();this.eye.set(p.x,p.z+eyeHeight,-p.y);
  this.floorVisibility=h.floorVisibility??(h.resolveFloorVisibility??floorVisibility)(frame.player,p,h.landClient.world);
  if(!warming&&this.stagedCoast&&!this.stagedCoast.parent)this.scene.add(this.stagedCoast);
  const coldEntry=!this.firstWorldShown&&Boolean(standby||warming||h.perspectivePreparing||h.cardinalCamera&&(this.presented||this.controller.transition));
  const width=this.width||h.width,height=this.height||h.height;
  const nativeClip=pose.p45Mix===1&&frame.u>0&&width>0&&height>0&&(standby||h.perspectivePreparing||coldEntry);
  let clipKey='';
  if(frame.state.map.coast||this.coast){this.coast??=new PerspectiveCoast(this.scene,this.material);this.coast.sync(frame.state.map.coast,h.nativeCoastView);this.coast.world.floorVisibility=this.coast.profile?.land?this.floorVisibility:null;this.coast.world.poolMaterial=this.floorVisibility.localCutaway?this.environment.poolMaterial:null;this.coast.world.placements=h.landClient.placements;this.coast.world.renderEye=this.camera.position;this.coast.world.land=h.landClient.world;this.coast.world.floor=this.floorVisibility.floor;if(h.perspectivePreparing||coldEntry||standby){
      this.preloadCamera??=new THREE.PerspectiveCamera();this.preloadCamera.fov=this.camera.fov;this.preloadCamera.aspect=this.camera.aspect;this.preloadCamera.near=this.camera.near;this.preloadCamera.far=this.camera.far;this.preloadCamera.updateProjectionMatrix();
      const {yaw,pitch,arm}=pose,forward=new THREE.Vector3(-Math.sin(yaw)*Math.cos(pitch),-Math.sin(pitch),-Math.cos(yaw)*Math.cos(pitch));this.preloadCamera.position.copy(this.eye).addScaledVector(forward,-arm);this.preloadCamera.lookAt(this.eye);this.preloadCamera.updateMatrixWorld();
      this.preloadFrustum??=new THREE.Frustum();this.preloadFrustum.setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(this.preloadCamera.projectionMatrix,this.preloadCamera.matrixWorldInverse));if(nativeClip){
       // Round outward and leave a tile of margin while the native camera follows its target.
       const unit=Math.max(1,Math.floor(frame.u)),camera={x:Math.round(h.camera.x),y:Math.round(h.camera.y),offsetY:Math.round(h.camera.offsetY)};
       this.preloadFrustum.setFromProjectionMatrix(p45WorldClip(width+2*unit,height+2*unit,unit,camera));
       clipKey=[width,height,unit,camera.x,camera.y,camera.offsetY].join(':');
      }
      this.coast.world.loadFrustum=this.preloadFrustum;if(standby)this.coast.world.renderEye=this.preloadCamera.position;
    }else this.coast.world.loadFrustum=null;
    // A padded, quantized view keeps nearby turns instant without preparing the whole city behind the camera.
    this.streamCamera??=new THREE.PerspectiveCamera();const step=Math.PI/12,yaw=Math.round(pose.yaw/step)*step,pitch=Math.round(pose.pitch/step)*step;
    const streamForward=new THREE.Vector3(-Math.sin(yaw)*Math.cos(pitch),-Math.sin(pitch),-Math.cos(yaw)*Math.cos(pitch));
    Object.assign(this.streamCamera,{fov:Math.min(150,this.camera.fov+30),aspect:this.camera.aspect*1.1,near:this.camera.near,far:this.camera.far});this.streamCamera.updateProjectionMatrix();this.streamCamera.position.copy(this.eye).addScaledVector(streamForward,-pose.arm);this.streamCamera.lookAt(this.eye.clone().add(streamForward));this.streamCamera.updateMatrixWorld();
    this.streamFrustum??=new THREE.Frustum();this.streamFrustum.setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(this.streamCamera.projectionMatrix,this.streamCamera.matrixWorldInverse));this.coast.world.viewFrustum=h.perspectivePreparing||coldEntry?null:this.streamFrustum;this.coast.world.viewKey=[yaw,pitch,this.camera.fov,this.camera.aspect,this.coast.world.loadFrustum?pose.arm:null,clipKey].join(':');
    this.coast.world.coldEntry=coldEntry;
    this.coast.world.prioritizeEntry=Boolean(coldEntry||h.perspectivePreparing);
    this.coast.world.travelVelocity=!standby&&!this.coast.world.prioritizeEntry&&frame.player.terrainSupport?frame.player.moveVelocity:null;
    this.coast.world.batchScenery=this.multiDrawScenery;this.coast.world.update(this.eye,budget);
    if(standby&&!this.standbyNearReady)this.standbyNearReady=this.coast.world.readyNear(this.eye);
  }
  this.preparationMs=budget.milliseconds;this.preparationSteps=budget.steps;
 }
 prepareLand(p){const h=this.host;if(!h.landClient.world||!this.coast)return;this.landScene??=new LandScene(this.scene);this.landScene.update(h.landClient.world,p,this.coast.world.floorVisibility);for(const view of this.coast.world.regions?.values()??[])bindLandCutaway(view.material,this.landScene.uniform);for(const entry of this.coast.world.scenery?.pages.values()??[])for(const material of [entry.material,entry.plantMaterial,entry.flatMaterial])bindLandCutaway(material,this.landScene.uniform,{clipCeiling:true});}
 prepareEntryActors(frame,pose){
  if(this.entryActorsReady||this.firstWorldShown)return;
  this.positionCamera(pose,frame);
  this.visibility.update(this.camera);this.crew(frame,{...pose,arm:this.follow});
  this.entryActorsReady=!this.programs.pending;
 }
 prepareWhenIdle(frame,pose){
  if(typeof requestIdleCallback!=='function')return;
  this.idleFrame={frame,pose};
  if(this.idleRequest!=null)return;
  this.idleRequest=requestIdleCallback(deadline=>{
   const latest=this.idleFrame;this.idleRequest=this.idleFrame=null;
   const ms=Math.min(6,deadline.timeRemaining()-1);
   const travelling=this.firstWorldShown&&this.host.perspectiveActive&&this.host.cameraController?.mode==='third';
   if(!latest||ms<=0||this.disposed||this.programs.pending||(!this.host.perspectivePreparing&&!travelling)||globalThis.document?.hidden)return;
   try{this.prepareWorld(latest.frame,latest.pose,new PreparationBudget(ms));}
   catch(error){this.host.cameraFailure('Perspective preparation failed: '+error.message);}
  });
 }
 prepareStandby(frame,budget=new PreparationBudget(2)){
  if(this.programs.pending)return;
  this.prepareWorld(frame,this.controller.target('p45'),budget,true);if(!budget.available)return;
  const error=this.coast?.world.stats.error;if(error)throw Error(error);
  this.prepareLand(this.host.crewPosition(frame.player,frame.own,frame.alpha));if(!budget.available)return;
  let itemsReady=true;
  if(this.standbyNearReady&&!this.presented&&this.host.prepareWorldItems){
   const cell=[Math.floor(this.eye.x),Math.floor(this.eye.y),Math.floor(this.eye.z)].join(':');
   if(cell!==this.standbyItemCell){
    this.standbyProgramsReady=false;
    itemsReady=this.host.prepareWorldItems(frame.state,this);
    if(itemsReady)this.standbyItemCell=cell;
   }
   if(!budget.available)return;
  }
  this.host.worldLights?.prepareMaterials(this,[...(this.coast?.chunks??[]),...(this.coast?.world.chunks??[]),this.landScene?.mesh]);
  const worldReady=this.programs.ready(this.scene,this.camera,this.outline.color);
  if(!this.standbyProgramsReady&&worldReady&&itemsReady&&this.standbyNearReady&&!this.presented&&budget.available){
   this.standbyProgramsReady=this.host.outfitPainter?.prepareCapturePrograms?.(this)!==false;
  }
  this.backgroundPreparations=(this.backgroundPreparations??0)+1;
 }
 render(frame,pose){
  // Three's compileAsync polls live material programs. Retiring one mid-compile
  // leaves its polling promise pending; pin this scene until compilation settles.
  if(!this.programs.pending&&!this.coldBaseStarted&&!this.presented&&this.host.perspectivePreparing&&this.host.worldLights&&
     (!this.coast||this.stagedCoast&&!this.stagedCoast.parent)){
   this.coldBaseStarted=true;
   this.host.worldLights.prepareMaterials(this,[...this.batches.values()].map(b=>b.mesh));
   if(!this.programs.ready(this.scene,this.camera,this.outline.color))this.baseCompilation=this.programs.pending;
  }
  if(this.programs.pending){
   if(this.programs.pending===this.baseCompilation&&this.host.perspectivePreparing)this.prepareWhileWarming(frame);
   this.sceneReady=false;this.canvas.style.opacity=String(pose.opacity);return;
  }
  this.baseCompilation=null;
  this.renderMode='third';
  if(!this.resize())return;const h=this.host,cinematic=h.cinematicView,p=cinematic?.target??h.crewPosition(frame.player,frame.own,frame.alpha);this.eye=navalPoint(cinematic?cinematic.target:{...p,z:p.z+CAMERA_SETTINGS.eye});
  this.floorVisibility=h.floorVisibility??(h.resolveFloorVisibility??floorVisibility)(frame.player,p,h.landClient.world);
  this.outline.floorUniform.value.set(this.floorVisibility.first,this.floorVisibility.last);
  this.underground=h.water.nativeWater&&(frame.player.terrainSupport||frame.player.water)?h.viewLandFloor>7:Boolean(frame.player.water?.floor>7||frame.player.terrainSupport&&frame.player.groundSurface?.floor>7||h.landClient.world?.underground(p));this.renderer.info.reset();this.collecting=true;this.queue.length=0;
  this.shipTracking=!cinematic&&this.controller.trackShip(frame.player.krakenMotion,{...p,z:p.z+CAMERA_SETTINGS.eye},{x:frame.own.x,y:frame.own.y,z:(frame.own.heave??0)+1.2},frame.dt);
  if(this.shipTracking){pose=this.controller.sample(frame.now/1000);h.cameraPose=pose;}
  for(const batch of this.batches.values()){batch.mesh.count=0;batch.owners.length=0;}
  const shipIds=new Set(frame.ships.map(s=>s.id));for(const id of this.blueprints.keys())if(!shipIds.has(id))this.blueprints.delete(id);
  this.retainedShips.begin(shipIds);
  h.equipment?.clearView();this.rigidObjects=[];
  this.prepareWorld(frame,pose,new PreparationBudget(h.perspectivePreparing?(this.firstWorldShown?4:8):2));
  // Build the nearby working set before compiling its material variants. Otherwise
  // each arriving chunk stalls streaming behind another full scene compilation.
  if(h.perspectivePreparing&&this.coast){const world=this.coast.world,stats=world.stats;if(stats.error)throw Error(stats.error);if(!world.readyNear(this.eye)){this.prepareEntryActors(frame,pose);this.prepareWhenIdle(frame,pose);this.sceneReady=false;this.canvas.style.opacity='0';return;}}
  if(this.firstWorldShown&&h.perspectiveActive&&this.coast?.world.pendingPreparation)this.prepareWhenIdle(frame,pose);
  if(this.coast){
    if(h.landClient.world){this.prepareLand(p);
     if(this.floorVisibility.localCutaway){
      this.caveSeabed??=new CaveSeabed(this.scene,this.mappedOcean,this.environment.mappedWaterMaterial);
      this.caveSeabed.update(h.landClient.world,p,new PreparationBudget(2));
      for(const {mesh} of this.caveSeabed.sectors.values())if(mesh){mesh.visible=!this.underground;if(mesh.visible)this.rigidObjects.push(mesh);}
     }
     if(this.landScene.mesh)this.rigidObjects.push(this.landScene.mesh);}this.rigidObjects.push(...this.coast.chunks,...this.coast.world.chunks);}
  if(h.terrainFoundations){const entries=h.terrainFoundations.sync(frame.state.map);this.foundations.sync(entries,h.terrainFoundations.revision);this.rigidObjects.push(...this.foundations.chunks);}
  for(const island of terrainView(frame.state,frame.before,frame.alpha)){const model=h.painter.models.get(island.model)?.model,base=h.terrainFoundations?.entries.get(island.id)?.geometry;if(model)this.model(island.model,model,navalTransform(island.x,island.y,terrainElevation(island,h.seaLevelAt(island)),island.heading,island.scale),{type:'terrain',islandId:island.id,...(base?{seabed:base.seabed}:{})},'');}
  this.shipViewer=frame.player;
  const geometryStart=performance.now();for(const ship of this.underground?[]:frame.ships)this.ship(ship,frame.before.ships.find(s=>s.id===ship.id),frame.alpha);this.retainedShips.end();this.shipGeometryMs=performance.now()-geometryStart;
  this.positionCamera(pose,frame);
  this.flush();
  for(const {key,point,heading,pitch,owner} of this.mortarPlacements){
   if(!this.visibility.sphere(navalPoint(point),1.5))continue;
   const mesh=h.equipment.place(this.scene,key,'pirate-heavy-mortar',point,heading,pitch,owner);
   if(mesh)this.rigidObjects.push(mesh);
  }
  this.mortarPlacements.length=0;this.entities(frame.state.oceanEffects);this.repairGhosts(frame);
  this.renderBatches=new Map([...this.batches,...this.retainedShips.batches]);
  const counts=new Map();for(const batch of this.renderBatches.values())counts.set(batch.kind,(counts.get(batch.kind)??0)+batch.mesh.count);
  for(const [kind,count]of counts)if(count>instanceLimits[kind])throw Error('Perspective scene exceeded its bounded primitive budget.');

  for(const batch of this.renderBatches.values())if(batch.retained){batch.mesh.updateMatrixWorld();batch.mesh.visible=this.visibility.box(batch.mesh.boundingBox.clone().applyMatrix4(batch.mesh.matrixWorld));}
  this.rigidBox??=new THREE.Box3();for(const mesh of this.rigidObjects)mesh.visible=this.visibility.box(this.rigidBox.setFromObject(mesh));
  this.environment.update(frame);
  const room=this.occlusion.room;
  const enclosed=this.underground&&!(room?.onSlope&&room.bounds.w===0);
  this.scene.background.set(enclosed?0x151310:0x18333f);this.environment.sky.visible=!enclosed;this.water.visible=!this.underground;this.mappedOcean.visible=Boolean(this.coast?.profile?.land&&this.floorVisibility.localCutaway);this.oceanPlane.visible=!this.mappedOcean.visible;
  if(enclosed){
   this.scene.fog.color.set(0x211d19);
   if(!this.floorVisibility.localCutaway||!h.worldLights?.field.enabled){this.hemi.intensity=.85;this.environment.crewLight=.85;this.sun.intensity=.15;}
  }
  this.gpuTimer.begin();
  (this.heroEffects??=new HeroEffects3D(this.scene)).update(frame.state,frame.player?.id,this.camera.position);
  this.crew(frame,{...pose,arm:this.follow});this.cables(frame);
  for(const batch of this.batches.values()){
   markActiveRange(batch.mesh.instanceMatrix,batch.mesh.count*16);batch.mesh.boundingSphere=null;if(batch.mesh.instanceColor)markActiveRange(batch.mesh.instanceColor,batch.mesh.count*3);
   if(batch.depth){this.syncMarineDepth(batch);continue;}
   let seabeds=batch.mesh.geometry.getAttribute('seabed');if(!seabeds||seabeds.count<batch.capacity){seabeds=new THREE.InstancedBufferAttribute(new Float32Array(batch.capacity),1);batch.mesh.geometry.setAttribute('seabed',seabeds);}
   for(let i=0;i<batch.mesh.count;i++)seabeds.array[i]=batch.owners[i]?.seabed??-10000;markActiveRange(seabeds,batch.mesh.count);
  }
  const sea=this.seaUniforms,effects=frame.state.oceanEffects;sea.uSeaBase.value=this.underground?(h.landClient.world?.waterLevel(p)??-1000):(effects?.seaLevel??0);sea.uSeaTime.value=h.oceanTime;sea.uWaveCount.value=this.underground?0:Math.min(6,effects?.waves?.length??0);
  for(let i=0;i<sea.uWaveCount.value;i++){const w=effects.waves[i];sea.uWaves.value[i].set(w.amplitude,Math.PI*2/w.wavelength,w.direction,w.speed);}
  const vortex=effects?.vortex;sea.uVortex.value.set(vortex?.x??0,vortex?.y??0,vortex?.radius??0,vortex?.core??1);sea.uVortexDepth.value=this.underground?0:vortex?.depth??0;
  const {waterSegments:segments,waterSize}=this.rangeBudget;
  if(this.oceanPlane.visible&&(this.waterSegments!==segments||this.waterSize!==waterSize)){this.waterGeometry.dispose();this.waterGeometry=new THREE.PlaneGeometry(waterSize,waterSize,segments,segments).rotateX(-Math.PI/2);this.oceanPlane.geometry=this.waterGeometry;this.waterSegments=segments;this.waterSize=waterSize;this.waterAt=null;}
  if(this.oceanPlane.visible&&(!this.waterAt||frame.now-this.waterAt>65||Math.hypot(this.oceanPlane.position.x-p.x,this.oceanPlane.position.z+p.y)>5)){
   this.waterAt=frame.now;this.oceanPlane.position.set(p.x,0,-p.y);const positions=this.waterGeometry.attributes.position;
   for(let i=0;i<positions.count;i++){const point={x:p.x+positions.getX(i),y:p.y-positions.getZ(i)};positions.setY(i,h.seaLevelAt(point));}
   // Water shading derives its normal from world-position derivatives in the fragment shader.
   positions.needsUpdate=true;
  }
  const depth=Math.max(0,h.seaLevelAt(navalFromPoint(this.camera.position))-this.camera.position.y);
  const storm=this.environment.state.storm;this.scene.fog.near=depth>0?0:RENDER_DISTANCE.near;this.scene.fog.far=depth>0?Math.max(4,17.5-depth):RENDER_DISTANCE.far;
  if(enclosed){this.scene.fog.near=CAVE_DISTANCE.near;this.scene.fog.far=CAVE_DISTANCE.far;}this.distanceFog.renderFogRange.value.set(this.scene.fog.near,this.scene.fog.far);this.environment.waterUniforms.uFogRange.value.copy(this.distanceFog.renderFogRange.value);this.outline.maskMaterial.uniforms.distanceFogRange.value.copy(this.distanceFog.renderFogRange.value);this.canvas.style.opacity=String(pose.opacity);h.worldLights?.perspective(this,frame);this.sceneReady=this.programs.ready(this.scene,this.camera,this.outline.color);
  const draw=()=>this.outline.render(this.scene,this.camera,this.renderBatches,this.rigidObjects);
  if(this.sceneReady){
   draw();this.programs.rendered(this.scene,this.outline.color);this.presented=true;if(pose.opacity>=1)this.firstWorldShown=true;
  }else if(this.firstWorldShown&&this.floorVisibility.localCutaway){
   this.programs.drawPrepared(this.scene,this.outline.color,draw);
  }
  this.gpuTimer.end();this.frame=frame;this.lastCinematicSceneId=cinematic?.sceneId??null;
 }
 stats(){
  const samples=[...(this.host.frameSamples??[])].sort((a,b)=>a-b),info=this.renderer.info;
  return {sceneReady:this.sceneReady,shaderPending:Boolean(this.programs.pending),shaderCompilations:this.programs.compilations??0,contextCreations:this.host.perspectiveLifecycle?.creations??0,contextReuses:this.host.perspectiveLifecycle?.reuses??0,preparationMs:this.preparationMs??0,preparationSteps:this.preparationSteps??0,backgroundPreparations:this.backgroundPreparations??0,standby:Boolean(this.host.perspectiveLifecycle?.standby),selfOpacity:this.crews.get(this.host.selected)?.material.uniforms.opacity.value??1,cameraArm:this.follow,renderedPitch:this.renderedPitch,far:this.camera.far,waterSegments:this.waterSegments,waterTriangles:!this.water.visible?0:this.mappedOcean.visible?this.mappedOcean.children.reduce((count,mesh)=>count+mesh.geometry.index.count/3,0):this.waterGeometry.index.count/3,submittedInstances:[...(this.renderBatches??this.batches).values()].reduce((n,b)=>n+b.mesh.count,0),instanceUploadBytes:this.retainedShips.uploadBytes+[...this.batches.values()].reduce((n,b)=>n+b.mesh.count*20*4,0),frameP50:samples[Math.floor(samples.length*.5)]??0,frameP95:samples[Math.min(samples.length-1,Math.floor(samples.length*.95))]??0,
   frameP99:samples[Math.min(samples.length-1,Math.floor(samples.length*.99))]??0,samples:samples.length,shipGeometryMs:this.shipGeometryMs,staticBuilds:this.retainedShips.builds,staticUploadBytes:this.retainedShips.uploadBytes,staticInstances:[...this.retainedShips.batches.values()].reduce((n,b)=>n+b.mesh.count,0),drawCalls:info.render.calls,triangles:info.render.triangles,geometries:info.memory.geometries,textures:info.memory.textures,templates:this.templates.size,culled:this.culled,pixelRatio:this.ratio,gpuMs:this.gpuTimer.milliseconds,gpuTimingSupported:Boolean(this.gpuTimer.extension),crewReadbacks:this.crewAtlas.frameReads??0,crewReadbackBytes:0,crewAtlasBytes:this.crewAtlas.target.width*this.crewAtlas.target.height*12,crewGpuTiles:this.crewAtlas.frameTiles,
   visibleCrew:this.visibleCrew??0,deferredCrew:this.deferredCrew??0,shipTracking:this.shipTracking,sky:this.host.skyMode??'auto',instanceBytes:[...(this.renderBatches??this.batches).values()].reduce((n,b)=>n+b.mesh.instanceMatrix.array.byteLength+(b.mesh.instanceColor?.array.byteLength??0),0)};
 }
 project(point){const p=navalPoint(point).project(this.camera);return {x:(p.x+1)*this.width/2,y:(1-p.y)*this.height/2};}
 ray(x,y){
  this.pointer.set(x/this.width*2-1,1-y/this.height*2);
  if(this.projectionMix>0){
   const ray=this.raycaster.ray;ray.origin.set(this.pointer.x,this.pointer.y,-1).unproject(this.camera);ray.direction.set(this.pointer.x,this.pointer.y,1).unproject(this.camera).sub(ray.origin).normalize();
   // The P45 depth range starts far above the visible floors; keep local terrain queries bounded.
   const top=Math.max(this.eye.y+4,landFloorHeight(this.floorVisibility?.first??0)+4);if(ray.direction.y<0&&ray.origin.y>top)ray.origin.addScaledVector(ray.direction,(top-ray.origin.y)/ray.direction.y);
  }else this.raycaster.setFromCamera(this.pointer,this.camera);
  return this.raycaster;
 }
 pick(x,y,accept=()=>true){
  let hits;
  if(this.frame&&this.pickCache?.frame===this.frame&&this.pickCache.x===x&&this.pickCache.y===y)hits=this.pickCache.hits;
  else{const ray=this.ray(x,y);hits=ray.intersectObjects([...(this.renderBatches??this.batches).values()].map(b=>b.mesh).concat(this.rigidObjects??[]),true);if(this.frame)this.pickCache={frame:this.frame,x,y,hits};}
  for(const hit of hits){if(Math.hypot(hit.point.x-this.camera.position.x,hit.point.z-this.camera.position.z)>=RENDER_DISTANCE.far)continue;const batch=[...(this.renderBatches??this.batches).values()].find(b=>b.mesh===hit.object),owner=hit.object.userData.foundationOwners?.[hit.faceIndex]??hit.object.userData.owner??batch?.owners[hit.instanceId],point=navalFromPoint(hit.point);if(cameraOccluder(owner)&&this.occlusion?.contains(hit.point,hit.object.geometry?.attributes.sourceFloor?.getX(hit.face?.a)??hit.object.userData.sourceFloor,hit.object.geometry?.attributes.orbitGround?.getX(hit.face?.a)))continue;if(owner&&owner.type!=='projectile')return accept(owner,point)?{...owner,point}:null;}return null;
 }
 deckPoint(x,y,z){return rayPlanePoint(this.ray(x,y).ray,z);}
 ground(x,y){
  const hit=this.pick(x,y);if(hit?.type==='deck')return hit.point;
  const ray=this.ray(x,y).ray;let point=rayPlanePoint(ray,0);if(!point)return null;
  for(let i=0;i<3;i++)point=rayPlanePoint(ray,this.host.seaLevelAt(point))??point;return point;
 }
 dispose(){
  if(this.disposal)return this.disposal;
  if(this.idleRequest!=null){globalThis.cancelIdleCallback?.(this.idleRequest);this.idleRequest=this.idleFrame=null;}
  if(this.programs.pending){this.canvas.style.opacity='0';this.canvas.remove();this.programs.dispose();this.disposal=this.programs.pending.then(()=>{this.disposal=null;this.dispose();});return this.disposal;}
  if(this.disposed)return;this.disposed=true;this.frame=this.pickCache=null;
  for(const shadow of this.landShadows?.values()??[]){shadow.removeFromParent();shadow.material.dispose();}this.landShadowGeometry?.dispose();this.landShadows?.clear();
  this.occlusion?.room?.dispose();this.landScene?.dispose();this.caveSeabed?.dispose();this.heroEffects?.dispose();this.netRopeMesh?.dispose();this.coast?.dispose();this.stagedCoast?.removeFromParent();this.heroWarmup?.dispose();this.host.equipment?.releaseView?.();
  if(this.warmSurface){disposeHeroSurface(this.warmSurface);this.warmSurface=null;}
  this.host.landClient?.geometry?.releaseVisuals();this.programs.dispose();this.outline.dispose();this.gpuTimer.dispose();this.crewAtlas.dispose();this.foundations.dispose();this.retainedShips?.dispose();this.renderBatches?.clear();this.queue.length=0;
  this.canvas.removeEventListener('webglcontextlost',this.onLost);
  for(const b of this.batches.values()){b.depth?.dispose();b.mesh.geometry.dispose();b.mesh.dispose();}this.marineDepthMaterial?.dispose();this.marineMaterial?.dispose();this.material.dispose();this.repairMaterial?.dispose();
  for(const mesh of this.crews.values())disposeHeroSurface(mesh);
  this.environment.dispose();this.waterGeometry.dispose();this.lineGeometry.dispose();this.lines.material.dispose();this.renderer.dispose();if(!this.renderer.getContext().isContextLost())this.renderer.forceContextLoss();this.canvas.remove();
  this.splashMeshGeometry.dispose();this.splashMesh.material.dispose();this.bloodGeometry.dispose();this.bloodMesh.material.dispose();
  this.templates.clear();this.posed?.clear();this.crews.clear();
 }
}
