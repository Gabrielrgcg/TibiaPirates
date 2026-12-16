import {HeroRagdoll,ragdollActive} from './hero-ragdoll.mjs';
import {RepairHammerModel} from './hammer-model.mjs';
import {HandheldModel} from './handheld-model.mjs';
import {equipmentPartSlot} from './hero-items.mjs';
import * as THREE from '../vendor/three/three.module.min.js';
import { GLTFLoader } from '../vendor/three/loaders/GLTFLoader.js';
import { clone } from '../vendor/three/utils/SkeletonUtils.js';
import { mergeGeometries } from '../vendor/three/utils/BufferGeometryUtils.js';
import { HEROES, heroById } from './heroes.mjs';
import {enemyById} from './ghost-crew.mjs';
import {playerColors,PLAYER_COLOR_FIELDS,DEFAULT_PLAYER_COLORS} from './player-colors.mjs';
import {outfitColor} from '../vendor/tibiaweb/tibia-sprites.mjs';

export const HERO_MODELS = Object.freeze(Object.fromEntries(HEROES.map(h => [h.id, h.id + '-rigged.glb'])));
export const MODEL_PIXELS_PER_METRE = 20;
export const WORLD_PIXELS_PER_METRE = 32;
export const MODEL_WORLD_SCALE = MODEL_PIXELS_PER_METRE / WORLD_PIXELS_PER_METRE;

export function pirateLoader() {
  return new GLTFLoader().register(parser => ({
    name: 'PirateEmbeddedPaint',
    async loadTexture(index) {
      const definition = parser.json.textures[index], image = parser.json.images[definition.source];
      if (image.bufferView === undefined || image.mimeType !== 'image/png') throw Error('Pirate paint must be an embedded PNG.');
      // Decode embedded bytes directly: no blob URL fetch and no broader CSP permissions.
      const bytes = await parser.getDependency('bufferView', image.bufferView);
      const bitmap = await createImageBitmap(new Blob([bytes], { type: image.mimeType }), { imageOrientation: 'none', premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
      const texture = new THREE.Texture(bitmap); texture.flipY = false; texture.needsUpdate = true;
      texture.minFilter = texture.magFilter = THREE.NearestFilter; texture.generateMipmaps = false;
      texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
      return texture;
    }
  }));
}

/** Explicit jump signals only: blast lift, Kraken carries and throws are not jump actions. */
export class HeroAnimator {
  constructor(durations) { this.durations = durations; this.time = 0; this.clip = null; }
  update(actor, now) {
    const dt = Math.max(0, (now - (this.now ?? now)) / 1000); this.now = now;
    const disabled = actor.dead || actor.water || actor.krakenMotion || actor.knockdown;
    const jumping = !disabled && Boolean(actor.jumping || actor.jump?.active);
    const jumpId = actor.jumpId ?? actor.jump?.id;
    const trigger = jumping && (!this.jumping || jumpId !== this.jumpId);
    if (trigger) { this.clip = 'Jump'; this.time = 0; this.externalHeight = Boolean(actor.lift > 0 || actor.jump?.worldHeight); }
    this.jumping = jumping; this.jumpId = jumpId;
    this.rate = this.clip === 'Jump' ? 1 : actor.moveSpeed>0?actor.moveSpeed/(actor.running?4.2:2.65):heroById(actor.heroId).speed;
    if (!trigger) this.time += dt * this.rate;
    const inJump = !disabled && this.clip === 'Jump' && this.time < this.durations.Jump;
    const next = disabled ? null : inJump ? 'Jump' : actor.moving ? actor.running ? 'Run' : 'Walk' : null;
    if (next !== this.clip) { this.clip = next; this.time = 0; }
    if (!this.clip) this.time = 0;
    this.rate = this.clip === 'Jump' ? 1 : actor.moveSpeed>0?actor.moveSpeed/(actor.running?4.2:2.65):heroById(actor.heroId).speed;
    if (this.clip && this.clip !== 'Jump') this.time %= this.durations[this.clip];
    return this;
  }
}

export {nativeOuterOutline} from './native-outline.mjs';

// All primitives share a bind space. Merge them once per hero; actors share the
// prepared geometry and paint textures while retaining independent skeletons.
function consolidate(gltf, heroId) {
  const meshes = []; gltf.scene.traverse(o => { if (o.isSkinnedMesh) meshes.push(o); });
  if (!meshes.length) throw Error('Pirate pack must contain skinned primitives.');
  const painted = Boolean(meshes[0].material.map);
  if (painted && meshes.some(m => m.material.map !== meshes[0].material.map || m.material.emissiveMap !== meshes[0].material.emissiveMap)) throw Error('Pirate primitives must share one paint atlas.');
  const weaponTransforms = new Map();
  if (!painted && heroId === 'quartermaster') {
    for (const hand of ['LeftHand', 'RightHand']) {
      const grip = meshes.find(m => m.geometry.userData.name === 'Leather blade grip' && m.geometry.userData.bone === hand);
      if (!grip) throw Error('Quartermaster is missing the ' + hand + ' sword grip.');
      grip.geometry.computeBoundingBox();
      const pivot = grip.geometry.boundingBox.getCenter(new THREE.Vector3());
      // Turn the weapon in the grip, leaving the neutral hand and every bone unchanged.
      weaponTransforms.set(hand, new THREE.Matrix4().makeTranslation(pivot.x, pivot.y, pivot.z)
        .multiply(new THREE.Matrix4().makeRotationX(Math.PI))
        .multiply(new THREE.Matrix4().makeTranslation(-pivot.x, -pivot.y, -pivot.z)));
    }
  }
  let start = 0; const parts = [];
  const pieces = meshes.map(mesh => {
    const geometry = mesh.geometry.clone();
    const { name, bone } = geometry.userData;
    if (weaponTransforms.has(bone) && ['Leather blade grip', 'Brass blade guard', 'Broad silver blade'].includes(name)) geometry.applyMatrix4(weaponTransforms.get(bone));
    const count = geometry.getAttribute('position').count;
    geometry.setAttribute('equipmentSlot',new THREE.BufferAttribute(new Float32Array(count).fill(equipmentPartSlot(name)),1));
    parts.push({ name, bone, start, count }); start += count;
    if (!painted) {
      const colors = new Float32Array(count * 3), c = mesh.material.color;
      for (let i = 0; i < colors.length; i += 3) colors.set([c.r, c.g, c.b], i);
      geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    }
    return geometry;
  });
  const geometry = mergeGeometries(pieces, false), material = new THREE.MeshLambertMaterial(painted
    ? { map: meshes[0].material.map, emissiveMap: meshes[0].material.emissiveMap, emissive: meshes[0].material.emissiveMap?0xffffff:0x000000 }
    : { vertexColors: true, flatShading: true });
  for (const texture of [material.map, material.emissiveMap].filter(Boolean)) { texture.minFilter = texture.magFilter = THREE.NearestFilter; texture.generateMipmaps = false; }
  geometry.userData.parts = parts;
  const mesh = new THREE.SkinnedMesh(geometry, material); mesh.name = 'Pirate'; mesh.frustumCulled = false;
  mesh.bind(meshes[0].skeleton, meshes[0].bindMatrix);
  for (const old of meshes) old.removeFromParent();
  gltf.scene.add(mesh); gltf.scene.updateMatrixWorld(true); mesh.skeleton.update();
  const oldGeometries = new Set(meshes.map(m => m.geometry)), oldMaterials = new Set(meshes.map(m => m.material));
  for (const g of [...pieces, ...oldGeometries]) g.dispose(); for (const m of oldMaterials) m.dispose();
  mesh.computeBoundingBox();
  return { scene: gltf.scene, mesh, clips: gltf.animations, footY: mesh.boundingBox.min.y };
}

export async function loadHeroAsset(buffer,id){
 const gltf=await pirateLoader().parseAsync(buffer,''),asset=consolidate(gltf,id),metadata=gltf.parser.json.extras;
 if(metadata?.standardPlayer?.version===1){asset.colorMask=await gltf.parser.getDependency('texture',metadata.standardPlayer.maskTexture);asset.colorMask.colorSpace=THREE.NoColorSpace;asset.retainDefaultPaint=metadata.standardPlayer.retainDefaultPaint===true;}
 asset.riggedOutfit=metadata?.riggedOutfit;return asset;
}

export class HeroModelLibrary {
  constructor({ base = new URL('../assets/pirates/', import.meta.url), enemyBase = new URL('../assets/ghost-crew/', import.meta.url), enemies = false, fetchImpl = globalThis.fetch.bind(globalThis) } = {}) {
    this.base = base;this.enemyBase=enemyBase;this.enemies=enemies; this.fetch = fetchImpl; this.assets = new Map(); this.pending = new Map(); this.disposed = false;
  }
  resolveId(id){return enemyById(id)?id:heroById(id).id;}
  prepare(heroId) {
    const id = this.resolveId(heroId),enemy=enemyById(id);
    if (this.disposed) return Promise.reject(Error('Hero appearances have been disposed.'));
    if (this.assets.has(id)) return Promise.resolve(this.assets.get(id));
    if (this.pending.has(id)) return this.pending.get(id);
    const work = (async () => {
      const response = await this.fetch(id==='adventurer'?new URL('../assets/outfits/134.glb',import.meta.url):new URL(enemy?id+'-rigged.glb':HERO_MODELS[id], enemy?this.enemyBase:this.base));
      if (!response.ok) throw Error('Unable to load pirate model: ' + id);
      const asset = await loadHeroAsset(await response.arrayBuffer(),id);
      if(id==='adventurer'&&!asset.colorMask){this.release(asset);throw Error('Import the saved standard player model.');}
      if (asset.mesh.skeleton.bones.length !== (id==='adventurer'?21:enemy?enemy.bones:24) || !asset.mesh.skeleton.getBoneByName('Hips') || asset.clips.map(c => c.name).join(',') !== 'Walk,Run,Jump') { this.release(asset); throw Error('Unexpected player rig: ' + id); }
      if (this.disposed) { this.release(asset); throw Error('Hero appearances have been disposed.'); }
      this.assets.set(id, asset); return asset;
    })().finally(() => this.pending.delete(id));
    this.pending.set(id, work); return work;
  }
  create(heroId) {
    const id = this.resolveId(heroId), asset = this.assets.get(id);
    if (!asset || this.disposed) throw Error('Prepare pirate before instantiating: ' + id);
    return id==='adventurer'?new StandardPlayerInstance(id,asset):new HeroModelInstance(id, asset);
  }
  release(asset) {
    asset.mesh.geometry.dispose();
    for (const texture of new Set([asset.mesh.material.map, asset.mesh.material.emissiveMap,asset.colorMask].filter(Boolean))) { texture.dispose(); texture.source.data?.close?.(); }
    asset.mesh.material.dispose(); asset.mesh.skeleton.dispose();
  }
  dispose() { if (this.disposed) return; this.disposed = true; for (const asset of this.assets.values()) this.release(asset); this.assets.clear(); }
}

export class HeroModelInstance {
  constructor(heroId, asset) {
    this.footY=asset.footY;this.heroId = heroId; this.scene = clone(asset.scene); this.scene.traverse(o => { if (o.isSkinnedMesh) this.mesh = o; });
    this.root = new THREE.Group(); this.root.scale.setScalar(MODEL_WORLD_SCALE); this.root.add(this.scene);
    this.scene.position.y = -asset.footY;
    this.mixer = new THREE.AnimationMixer(this.scene);
    this.animator = new HeroAnimator(Object.fromEntries(asset.clips.map(c => [c.name, c.duration])));
    this.actions = new Map(asset.clips.map(c => [c.name, this.mixer.clipAction(c)]));
    this.rest = this.mesh.skeleton.bones.map(b => ({ bone: b, position: b.position.clone(), quaternion: b.quaternion.clone(), scale: b.scale.clone() }));
    this.hip = this.mesh.skeleton.getBoneByName('Hips'); this.hipY = this.hip.position.y;this.ragdoll=new HeroRagdoll(this);
    this.hammer=new RepairHammerModel(this);
    this.handheld=new HandheldModel(this);
  }
  update(actor, now) {
    this.hammer.restore();
    this.handheld.restore();
    if(!ragdollActive(actor)&&this.ragdoll.active)this.ragdoll.reset();
    this.animator.update(actor, now);
    if (this.clip !== this.animator.clip) {
      this.blendAt=now;this.blendPose=actor.terrainSupport&&!actor.dead&&!actor.knockdown&&!actor.water&&!actor.krakenMotion&&this.clip!=='Jump'&&this.animator.clip!=='Jump'?this.rest.map(r=>({position:r.bone.position.clone(),quaternion:r.bone.quaternion.clone(),scale:r.bone.scale.clone()})):null;
      this.mixer.stopAllAction();
      for (const r of this.rest) { r.bone.position.copy(r.position); r.bone.quaternion.copy(r.quaternion); r.bone.scale.copy(r.scale); }
      this.clip = this.animator.clip;
      if (this.clip) { const action = this.actions.get(this.clip); action.reset().setLoop(this.clip === 'Jump' ? THREE.LoopOnce : THREE.LoopRepeat, this.clip === 'Jump' ? 1 : Infinity); action.clampWhenFinished = this.clip === 'Jump'; action.play(); }
    }
    if (this.clip) this.mixer.setTime(this.animator.time);
    if(this.blendPose){const blend=Math.min(1,Math.max(0,(now-this.blendAt)/100));for(let i=0;i<this.rest.length;i++){const bone=this.rest[i].bone,pose=this.blendPose[i];bone.position.lerpVectors(pose.position,bone.position,blend);this.blendQuaternion??=new THREE.Quaternion();bone.quaternion.copy(this.blendQuaternion.copy(pose.quaternion).slerp(bone.quaternion,blend));bone.scale.lerpVectors(pose.scale,bone.scale,blend);}if(blend===1)this.blendPose=null;}
    if (this.clip === 'Jump' && this.animator.externalHeight) this.hip.position.y = this.hipY;
    if(actor.heroLoadout||actor.itemSlot!==undefined){
      if(!this.itemMaterial){
        const appearanceCompile=this.mesh.material.onBeforeCompile,appearanceKey=this.mesh.material.customProgramCacheKey();
        this.itemMaterial=this.mesh.material.clone();this.itemUniform={value:actor.itemSlot};
        this.itemMaterial.onBeforeCompile=(shader,renderer)=>{
          appearanceCompile.call(this.itemMaterial,shader,renderer);
          shader.uniforms.selectedItemSlot=this.itemUniform;
          shader.vertexShader='attribute float equipmentSlot;varying float heldItemSlot;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nheldItemSlot=equipmentSlot;');
          shader.fragmentShader='uniform float selectedItemSlot;varying float heldItemSlot;\n'+shader.fragmentShader.replace('#include <clipping_planes_fragment>','#include <clipping_planes_fragment>\nif(heldItemSlot>0.5&&abs(heldItemSlot-selectedItemSlot)>0.1)discard;');
        };
        this.itemMaterial.customProgramCacheKey=()=> appearanceKey+':pirate-item-slot-v1';this.mesh.material=this.itemMaterial;
      }
      this.itemUniform.value=actor.hammer?3:1;
    }
    this.hammer.update(actor,now);
    this.handheld.update(actor,now);
    this.ragdoll.update(actor,now);
    this.root.updateMatrixWorld(true); this.mesh.skeleton.update();
    return this;
  }
  dispose() { if (this.disposed) return; this.disposed = true; this.hammer.dispose();this.handheld.dispose();this.itemMaterial?.dispose();this.root.removeFromParent(); this.mixer.stopAllAction(); this.mixer.uncacheRoot(this.scene); this.mesh.skeleton.dispose(); }
}

export class StandardPlayerInstance extends HeroModelInstance{
 constructor(id,asset){
  super(id,asset);this.playerMaterial=this.mesh.material.clone();this.mesh.material=this.playerMaterial;
  this.playerUniforms=Object.fromEntries(PLAYER_COLOR_FIELDS.map(field=>[field,{value:new THREE.Color()}]));
  this.playerRecolor={value:new THREE.Vector4(1,1,1,1)};this.retainDefaultPaint=asset.retainDefaultPaint;
  const baselines=PLAYER_COLOR_FIELDS.map(field=>{const rgb=outfitColor(DEFAULT_PLAYER_COLORS[field]),c=new THREE.Color().setRGB(...rgb.map(v=>v/255),THREE.SRGBColorSpace);return Math.max(c.r,c.g,c.b,.001);});
  this.playerMaterial.onBeforeCompile=shader=>{
   shader.uniforms.playerColorMask={value:asset.colorMask};shader.uniforms.playerBaseline={value:new THREE.Vector4(...baselines)};shader.uniforms.playerRecolor=this.playerRecolor;
   for(const field of PLAYER_COLOR_FIELDS)shader.uniforms['player'+field]=this.playerUniforms[field];
   shader.fragmentShader='uniform sampler2D playerColorMask;uniform vec4 playerBaseline;uniform vec4 playerRecolor;uniform vec3 playerhead;uniform vec3 playerbody;uniform vec3 playerlegs;uniform vec3 playerfeet;\n'+shader.fragmentShader.replace('#include <map_fragment>',`#include <map_fragment>
    float playerRegion=floor(texture2D(playerColorMask,vMapUv).r*255.0+0.5);
    if(playerRegion>0.5){vec3 tint;float baseline;float recolor;
      if(playerRegion<1.5){tint=playerhead;baseline=playerBaseline.x;recolor=playerRecolor.x;}else if(playerRegion<2.5){tint=playerbody;baseline=playerBaseline.y;recolor=playerRecolor.y;}else if(playerRegion<3.5){tint=playerlegs;baseline=playerBaseline.z;recolor=playerRecolor.z;}else{tint=playerfeet;baseline=playerBaseline.w;recolor=playerRecolor.w;}
      if(recolor>0.5)diffuseColor.rgb=vec3(max(diffuseColor.r,max(diffuseColor.g,diffuseColor.b))/baseline)*tint;
    }`);
  };
  this.playerMaterial.customProgramCacheKey=()=> 'standard-player-four-colors-v1';
 }
 update(actor,now){const colors=playerColors(actor);for(const [i,field]of PLAYER_COLOR_FIELDS.entries()){const rgb=outfitColor(colors[field]);this.playerUniforms[field].value.setRGB(...rgb.map(v=>v/255),THREE.SRGBColorSpace);this.playerRecolor.value.setComponent(i,this.retainDefaultPaint&&colors[field]===DEFAULT_PLAYER_COLORS[field]?0:1);}return super.update(actor,now);}
 dispose(){if(this.disposed)return;super.dispose();this.playerMaterial.dispose();}
}
