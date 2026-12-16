import * as T from '../vendor/three/three.module.min.js';
import {mergeGeometries} from '../vendor/three/utils/BufferGeometryUtils.js';
import {HeroModelLibrary,HeroModelInstance,StandardPlayerInstance,loadHeroAsset} from './hero-models.mjs';
import {outfitClips} from './outfit-animation.mjs';
import {OUTFIT_MODELS,RIGGED_OUTFITS,characterOutfit,colorRegion,addonVisibility} from './outfit-catalog.mjs';
import {outfitColor} from '../vendor/tibiaweb/tibia-sprites.mjs';

const basis=new T.Matrix4().set(-1,0,0,0,0,0,1,0,0,1,0,0,0,0,0,1),regions=['head','body','legs','feet'];
const rotation=p=>new T.Quaternion().setFromEuler(new T.Euler(...['rx','ry','rz'].map(k=>(p[k]??0)*Math.PI/180),'ZYX'));
const point=p=>new T.Vector3(p.x,p.y,p.z);
function geometryFor(p){
 let g;
 if(p.kind==='Mesh'){
  const m=p.mesh;g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(m.positions,3));
  if(m.indices)g.setIndex(m.indices);if(m.normals)g.setAttribute('normal',new T.Float32BufferAttribute(m.normals,3));else g.computeVertexNormals();
  g.scale(p.sx,p.sy,p.sz);
 }else if(p.kind==='Cube')g=new T.BoxGeometry(p.sx,p.sy,p.sz);
 else if(p.kind==='Sphere')g=new T.SphereGeometry(1,20,12).rotateX(Math.PI/2).scale(p.sx/2,p.sy/2,p.sz/2);
 else if(p.kind==='Cylinder')g=new T.CylinderGeometry(1,1,1,20).rotateX(Math.PI/2).scale(p.sx/2,p.sy/2,p.sz);
 else throw Error('Unsupported outfit geometry: '+p.kind);
 g.deleteAttribute('uv');g.clearGroups();return g;
}
export function buildOutfitAsset(document,motion){
 const model=document.model,scene=model.scene,nodes=scene.rig.nodes,rootNode=nodes.find(n=>!n.parent);
 if(!rootNode||rootNode.id!=='Hips')throw Error('Outfit requires a Hips-rooted rig');
 const origin=point(rootNode.pivot);origin.z=0;
 const worlds=new Map(nodes.map(n=>[n.id,basis.clone().multiply(new T.Matrix4().makeRotationFromQuaternion(rotation(n))).multiply(basis).setPosition(point(n.pivot).sub(origin).applyMatrix4(basis).multiplyScalar(.05))]));
 const bones=nodes.map(n=>{const b=new T.Bone();b.name=n.id;const local=n.parent?worlds.get(n.parent).clone().invert().multiply(worlds.get(n.id)):worlds.get(n.id);local.decompose(b.position,b.quaternion,b.scale);return b;}),boneBy=new Map(bones.map(b=>[b.name,b]));
 const group=new T.Group();nodes.forEach((n,i)=>(n.parent?boneBy.get(n.parent):group).add(bones[i]));
 const owner=new Map();nodes.forEach((n,i)=>(n.parts??[]).forEach(id=>owner.set(id,i)));
 const addons=model.wardrobe?.addons??{},baseline=addonVisibility(model,0),layer=new Map(),cover=new Map();
 for(const [slot,g] of Object.entries(addons)){for(const id of g.parts)layer.set(id,Number(slot));for(const id of g.replaces??[])cover.set(id,(cover.get(id)??0)|(1<<(Number(slot)-1)));}
 const pieces=[],parts=[];let start=0;
 for(const p of scene.parts){
  const slot=layer.get(p.id)??0,sourceVisibility=slot?addons[slot].visibility?.[p.id]?.value:baseline.get(p.id);
  if(sourceVisibility===false)continue;
  if(!owner.has(p.id))throw Error('Unbound outfit part: '+p.id);
  if(p.surfacePaint||p.importMaterial||p.material||p.texturePlacements||p.loft||p.vertexEdits)throw Error('Outfit needs baked geometry/material support: '+p.id);
  const g=geometryFor(p);g.applyQuaternion(rotation(p));g.translate(p.x-origin.x,p.y-origin.y,p.z);g.applyMatrix4(basis);g.scale(.05,.05,.05);
  const count=g.attributes.position.count,skin=new Uint16Array(count*4),weight=new Float32Array(count*4),colors=new Float32Array(count*3),region=regions.indexOf(document.regions&&Object.hasOwn(document.regions,p.id)?document.regions[p.id]:colorRegion(p))+1;
  const rgb=[p.color&255,p.color>>>8&255,p.color>>>16&255].map(v=>v/255),shade=Math.max(...rgb)/(region===1?.6:region===2?.204:region===3?.118:.032);
  for(let i=0;i<count;i++){skin[i*4]=owner.get(p.id);weight[i*4]=1;colors.set(region?[shade,shade,shade]:rgb,i*3);}
  g.setAttribute('skinIndex',new T.Uint16BufferAttribute(skin,4));g.setAttribute('skinWeight',new T.Float32BufferAttribute(weight,4));g.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  for(const [name,value] of [['equipmentSlot',0],['outfitRegion',region],['outfitLayer',slot],['outfitCover',cover.get(p.id)??0]])g.setAttribute(name,new T.Float32BufferAttribute(new Float32Array(count).fill(value),1));
  parts.push({name:p.name,bone:nodes[owner.get(p.id)].id,start,count,id:p.id});start+=count;pieces.push(g);
 }
 if(!pieces.length)throw Error('Outfit has no visible geometry');
 const geometry=mergeGeometries(pieces,false);for(const g of pieces)g.dispose();geometry.userData.parts=parts;
 const material=new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide}),mesh=new T.SkinnedMesh(geometry,material);mesh.frustumCulled=false;group.add(mesh);group.updateMatrixWorld(true);mesh.bind(new T.Skeleton(bones));mesh.skeleton.update();mesh.computeBoundingBox();
 const clips=new Map(outfitClips(motion,bones).map(clip=>[clip.name,clip]));
 for(const saved of document.editorClips??[])clips.set(saved.name,T.AnimationClip.parse(saved));
 return {scene:group,mesh,footY:mesh.boundingBox.min.y,clips:[...clips.values()],outfitAddons:addons};
}
export class OutfitModelInstance extends HeroModelInstance{
 constructor(id,asset){
  super(id,asset);this.outfitMaterial=this.mesh.material.clone();this.mesh.material=this.outfitMaterial;
  this.outfitUniforms=Object.fromEntries(regions.map(r=>[r,{value:new T.Color(1,1,1)}]));this.outfitUniforms.addons={value:new T.Vector2()};
  this.outfitMaterial.onBeforeCompile=shader=>{
   for(const r of regions)shader.uniforms['outfit'+r[0].toUpperCase()+r.slice(1)]=this.outfitUniforms[r];shader.uniforms.outfitAddons=this.outfitUniforms.addons;
   shader.vertexShader='attribute float outfitRegion;attribute float outfitLayer;attribute float outfitCover;varying float garmentRegion;varying float garmentVisible;uniform vec2 outfitAddons;\n'+shader.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
    garmentRegion=outfitRegion;garmentVisible=1.0;
    if(outfitLayer>0.5)garmentVisible=outfitLayer<1.5?outfitAddons.x:outfitAddons.y;
    if((mod(outfitCover,2.0)>0.5&&outfitAddons.x>0.5)||(outfitCover>1.5&&outfitAddons.y>0.5))garmentVisible=0.0;`);
   shader.fragmentShader='varying float garmentRegion;varying float garmentVisible;uniform vec3 outfitHead;uniform vec3 outfitBody;uniform vec3 outfitLegs;uniform vec3 outfitFeet;\n'+shader.fragmentShader.replace('#include <clipping_planes_fragment>','#include <clipping_planes_fragment>\nif(garmentVisible<0.5)discard;').replace('#include <color_fragment>',`#include <color_fragment>
    if(garmentRegion>0.5){if(garmentRegion<1.5)diffuseColor.rgb*=outfitHead;else if(garmentRegion<2.5)diffuseColor.rgb*=outfitBody;else if(garmentRegion<3.5)diffuseColor.rgb*=outfitLegs;else diffuseColor.rgb*=outfitFeet;}`);
  };
  this.outfitMaterial.customProgramCacheKey=()=> 'classic-outfit-v1';
 }
 update(actor,now){
  const o=characterOutfit(actor)??{head:0,body:0,legs:0,feet:0,addons:0};
  for(const r of regions){const c=outfitColor(o[r]);this.outfitUniforms[r].value.setRGB(c[0]/255,c[1]/255,c[2]/255,T.SRGBColorSpace);}
  this.outfitUniforms.addons.value.set(o.addons&1?1:0,o.addons&2?1:0);return super.update(actor,now);
 }
 dispose(){if(this.disposed)return;super.dispose();this.outfitMaterial.dispose();}
}
export class OutfitModelLibrary extends HeroModelLibrary{
 constructor(options={}){super(options);this.outfitBase=options.outfitBase??new URL('../assets/outfits/',import.meta.url);}
 resolveId(id){return /^outfit:\d+$/.test(id)&&OUTFIT_MODELS[id.slice(7)]?id:super.resolveId(id);}
 prepare(id){
  if(id==='adventurer')return this.prepare('outfit:134');
  if(!id.startsWith('outfit:'))return super.prepare(id);
  if(this.disposed)return Promise.reject(Error('Hero appearances have been disposed.'));
  if(this.assets.has(id))return Promise.resolve(this.assets.get(id));if(this.pending.has(id))return this.pending.get(id);
  const work=(async()=>{const looktype=Number(id.slice(7));if(!OUTFIT_MODELS[looktype])throw Error('Unknown outfit model');const rigged=RIGGED_OUTFITS[looktype],response=await this.fetch(new URL(rigged?rigged.file:looktype+'.json',this.outfitBase));if(!response.ok)throw Error('Unable to load outfit '+looktype+'. Import its local model.');let asset;
   if(rigged){asset=await loadHeroAsset(await response.arrayBuffer(),id);if(asset.riggedOutfit?.looktype!==looktype||!asset.colorMask||asset.mesh.skeleton.bones.length!==rigged.bones||!asset.mesh.skeleton.getBoneByName('Hips')||asset.clips.map(c=>c.name).join(',')!=='Walk,Run,Jump'){this.release(asset);throw Error('Unexpected outfit rig: '+looktype);}}
   else{const data=await response.json(),motion=await super.prepare('corsair');asset=buildOutfitAsset(data,motion);}
   if(this.disposed){this.release(asset);throw Error('Hero appearances have been disposed.');}this.assets.set(id,asset);return asset;})().finally(()=>this.pending.delete(id));
  this.pending.set(id,work);return work;
 }
 create(id){
  const key=id==='adventurer'?'outfit:134':id;
  if(!key.startsWith('outfit:'))return super.create(id);
  const asset=this.assets.get(key);
  if(!asset||this.disposed)throw Error('Prepare outfit before instantiating: '+id);
  return RIGGED_OUTFITS[key.slice(7)]?new StandardPlayerInstance(id,asset):new OutfitModelInstance(id,asset);
 }
}
