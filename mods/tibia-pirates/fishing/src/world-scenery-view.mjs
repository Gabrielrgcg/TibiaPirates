import {placementRenderMode,placementOffset} from './world-placements.mjs';
import {sourceBillboard,scenerySpritePage,decodeScenerySprite,spriteTexturePixels,billboardRaycast,flatSpriteGeometry,flatSpriteRaycast} from './scenery-sprites.mjs';
import {RENDER_DISTANCE,distanceForFloor} from './render-distance.mjs';
import {isBoundaryScenery} from './scenery-boundary.mjs';
import {fixedHullRim,CAVE_WALL_RENDER_HEIGHT,visibleFloorRange,floorAtHeight,landFloorHeight,LAND_SLAB_THICKNESS} from '../../naval/src/land-surfaces.mjs';
import * as THREE from '../../naval/vendor/three/three.module.min.js';
import {SCENERY_LIMITS,validateSceneryDescriptor,validateSceneryIndex,decodeSceneryPlacements,decodeSceneryGeometry,scenerySectors} from './world-scenery.mjs';
import {SceneryBatches} from './scenery-batches.mjs';
import {readWorldAsset} from './world-asset-read.mjs';
import {plantBillboardGeometry,bindPlantBillboard} from './plant-billboards.mjs';

export function createSceneryMaterial(map,paint){
 const material=new THREE.MeshLambertMaterial({map,emissiveMap:paint,side:THREE.DoubleSide,alphaTest:.01});
 material.onBeforeCompile=shader=>{
  // The editor stores matched sprite pixels in the glow atlas; in the world they are albedo.
  shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`#include <map_fragment>
#ifdef USE_EMISSIVEMAP
diffuseColor.rgb += texture2D(emissiveMap, vEmissiveMapUv).rgb;
#endif`).replace('#include <emissivemap_fragment>','');
 };
 material.customProgramCacheKey=()=> 'world-scenery-lighting-v1';return material;
}

/** Repeated scenery shares baked geometry/materials; only the nearby working set is resident. */
export class WorldSceneryView{
 constructor(scene,{fetchImpl=globalThis.fetch.bind(globalThis),decode=blob=>createImageBitmap(blob,{imageOrientation:'flipY'}),geometryBudget=SCENERY_LIMITS.geometryCache,textureBudget=SCENERY_LIMITS.textureCache,radius=RENDER_DISTANCE.far,maxInstances=SCENERY_LIMITS.instances}={}){Object.assign(this,{scene,fetch:fetchImpl,decode,geometryBudget,textureBudget,radius,maxInstances});this.sectors=new Map();this.geometries=new Map();this.pages=new Map();this.meshes=new Map();this.generation=0;this.pending=0;this.geometryBytes=0;this.textureBytes=0;this.tick=0;}
 source(url,descriptor){
  const key=url+':'+(descriptor?.revision??'')+':'+(descriptor?.editorRevision??'');if(key===this.sourceKey)return;this.clear();this.sourceKey=key;if(!descriptor)return;this.descriptor=validateSceneryDescriptor(descriptor);this.base=url.slice(0,url.lastIndexOf('/')+1);this.files=new Map(descriptor.files.map(f=>[f.filename,f]));this.controller=new AbortController();
  const generation=this.generation;this.loading=this.request(async()=>{const bytes=await this.read(descriptor.filename);if(!this.current(generation))return;const index=validateSceneryIndex(JSON.parse(new TextDecoder().decode(bytes)));if(index.revision!==descriptor.revision)throw Error('World scenery revision mismatch.');for(const p of index.pages)for(const name of [p.lit,p.glow])if(!this.files.has(name))throw Error('Undeclared world scenery atlas.');for(const m of index.models)if(m.sprite&&(!this.files.has('scenery/sprites.bin')||m.sprite.offset+m.sprite.length>this.files.get('scenery/sprites.bin').bytes))throw Error('Undeclared scenery sprite range.');for(const model of index.models){
   const origin=descriptor.nativeSpriteOrigins?.[model.id];
   if(origin){if(model.sprite)model.sprite.nativeOrigin??=origin;if(model.billboard)model.billboard.nativeOrigin??=origin;}
  }
  const editorTiles=new Map(),variants=new Map(),variantEdits=new Map();
   for(const [id,edit] of Object.entries(descriptor.editorModels??{})){
    if(edit.cells){
     const original=index.models.find(m=>m.id===edit.server);
     if(!original)throw Error('Missing joined scenery item '+edit.server);
     const model=index.models.push({...original})-1;
     variantEdits.set(index.models[model],edit);
     for(const [x,y,z,elevation] of edit.cells)variants.set([edit.server,x,y,z,elevation].join(':'),model);
     continue;
    }
    if(!edit.tiles)continue;
    if(!/^[a-f0-9]{64}$/.test(edit.tiles))throw Error('Invalid saved terrain placements.');
    const bytes=await this.read('model-edits/'+edit.tiles+'.bin');
    if(!this.current(generation))return;
    if(bytes.length%5||bytes.length>4*1048576)throw Error('Invalid saved terrain placement size.');
    const model=index.models.push({id:Number(id),placementKind:'tile',offset:0})-1;
    const data=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    for(let at=0;at<bytes.length;at+=5){
     const x=data.getUint16(at,true),y=data.getUint16(at+2,true),z=data.getUint8(at+4);
     let sector=index.sectors.find(([sx,sy,,,,size=64])=>x>=sx&&y>=sy&&x<sx+size&&y<sy+size);
     if(!sector){sector=[x-x%16,y-y%16,0,0,0,16];index.sectors.push(sector);}
     const key=sector[0]+':'+sector[1];
     if(!editorTiles.has(key))editorTiles.set(key,[]);
     editorTiles.get(key).push({x,y,z,model,elevation:0});
    }
   }
   this.editorTiles=editorTiles;this.editorVariants=variants;
   for(const model of index.models){
    const edit=variantEdits.get(model)??descriptor.editorModels?.[model.id];
    if(!edit)continue;
    const {geometry,lit,glow,width,height,vertices,indices,bounds}=edit;
    if(![geometry,lit,glow].every(v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v))||
       ![width,height,vertices,indices].every(n=>Number.isSafeInteger(n)&&n>0)||width>1024||height>1024||
       !Array.isArray(bounds)||bounds.length!==6||!bounds.every(Number.isFinite)||
       vertices*32+indices*4>SCENERY_LIMITS.range)throw Error('Invalid saved model '+model.id);
    model.page=index.pages.push({lit:'model-edits/'+lit+'.png',glow:'model-edits/'+glow+'.png',width,height})-1;
    Object.assign(model,{vertices,indices,bounds,length:vertices*32+indices*4,editorGeometry:'model-edits/'+geometry+'.bin'});
   }
   this.spritePages=new Map(index.models.filter(m=>m.sprite).map(m=>[scenerySpritePage(m),m.sprite]));this.index=index;this.heights=new Map((index.heights??[]).map(h=>[h.slice(0,3).join(':'),h[3]/1000]));});
 }
 current(generation=this.generation){return generation===this.generation&&Boolean(this.controller)&&!this.controller.signal.aborted;}
 request(task){
  if(this.pending>=2)return null;const generation=this.generation;this.pending++;
  return (async()=>{try{await task();}catch(error){if(this.current(generation)){this.error=error.message;this.diagnostic=error.cause??null;}}finally{if(this.current(generation)){this.pending--;this.dirty=true;this.loading=null;this.pumpModelReads();}}})();
 }
 async read(name,start,length,spans){
  if(/^model-edits\/[a-f0-9]{64}\.(bin|png)$/.test(name)){
   const response=await this.fetch(this.base+name,{signal:this.controller.signal,credentials:'same-origin'});
   if(!response.ok)throw Error('Saved model unavailable: '+name);
   const bytes=new Uint8Array(await response.arrayBuffer());
   if(length!==undefined&&bytes.length!==length)throw Error('Saved model size changed.');
   return bytes;
  }
  const f=this.files.get(name);if(!f)throw Error('Undeclared world scenery file.');const range=length!==undefined&&!spans,generation=this.generation;
  return readWorldAsset(this.fetch,this.base+name+'?v='+this.descriptor.revision+(spans?'&spans='+spans:''),{credentials:'same-origin',signal:this.controller.signal,headers:range?{Range:`bytes=${start}-${start+length-1}`} :{}},async response=>{
   if(range?response.status!==206:!response.ok)throw Error('World scenery resource unavailable: '+name);if(name===this.descriptor?.filename&&this.current(generation))this.packedGeometry=response.headers.get('X-Scenery-Spans')==='1';const expected=length??f.bytes,declared=response.headers.get('content-length');if(declared!==null&&Number(declared)!==expected)throw Error('World scenery byte length mismatch.',{cause:{name,expected,declared:Number(declared)}});const bytes=new Uint8Array(await response.arrayBuffer());if(bytes.length!==expected)throw Error('World scenery byte length mismatch.',{cause:{name,expected,received:bytes.length}});return bytes;
  });
 }
 ensureSector(s){
  const key=s[0]+':'+s[1];if(this.sectors.has(key)||this.pending>=2)return;const generation=this.generation,entry={};this.sectors.set(key,entry);
  this.request(async()=>{const items=s[3]?decodeSceneryPlacements(await this.read('scenery/placements.bin',s[2],s[3]),this.index.models.length):[];if(items.length!==s[4]||items.some(p=>p.x<s[0]||p.x>=s[0]+(s[5]??64)||p.y<s[1]||p.y>=s[1]+(s[5]??64)))throw Error('World scenery sector mismatch.');if(this.current(generation)&&this.sectors.get(key)===entry){
   if(this.editorVariants?.size)for(const p of items){const id=this.index.models[p.model].id;p.model=this.editorVariants.get([id,p.x,p.y,p.z,p.elevation].join(':'))??p.model;}
   entry.items=items.concat(this.editorTiles?.get(key)??[]);entry.cameraCells=this.cameraCells(entry.items);}});
 }
 placementHeight(p){const o=this.index.origin,model=this.index.models[p.model];if(model.placementKind==='tile'){
   const offset=placementOffset(this.placements,'tile',model.id)[2];
   return landFloorHeight(p.z)+(p.z>7?Math.min(offset,CAVE_WALL_RENDER_HEIGHT-model.bounds[4]):offset);
  }
  const groundOffset=fixedHullRim(model.id,p.z)?0:this.heights?.get((o.x+p.x)+':'+(o.y-p.y-1)+':'+p.z)??0;
  return landFloorHeight(p.z)+(isBoundaryScenery(model.id)?0:p.elevation/16)+groundOffset+placementOffset(this.placements,model.placementKind??'scenery',model.id)[2];}
 hiddenItem(p){
  if(!this.hiddenItems?.size)return false;
  const {origin,models}=this.index;
  const key=[models[p.model].id,Math.floor(origin.x+p.x),Math.floor(origin.y-p.y-1),p.z].join(':');
  return this.hiddenItems.has(key)||this.hiddenItems.has(key+':'+(p.elevation??''));
 }
 cameraCells(items){
  const cells=new Map(),o=this.index.origin;for(const p of items){if(this.hiddenItem(p))continue;const b=this.index.models[p.model].bounds;if(b[4]-b[1]<.75||Math.max(b[3]-b[0],b[5]-b[2])<.4)continue;const offset=placementOffset(this.placements,this.index.models[p.model].placementKind??'scenery',this.index.models[p.model].id),x=o.x+p.x+offset[0],z=-o.y+p.y-offset[1],h=this.placementHeight(p),box=new THREE.Box3(new THREE.Vector3(x+b[0],h+b[1],z+b[2]),new THREE.Vector3(x+b[3],h+b[4],z+b[5]));box.sourceFloor=p.z;for(let cx=Math.floor((box.min.x-o.x)/16);cx<=Math.floor((box.max.x-o.x)/16);cx++)for(let cy=Math.floor((box.min.z+o.y)/16);cy<=Math.floor((box.max.z+o.y)/16);cy++){const key=cx+':'+cy;if(!cells.has(key))cells.set(key,[]);cells.get(key).push(box);}}return cells;
 }
 evictGeometries(required,incomingBytes){
  for(const [i,e]of [...this.geometries].sort((a,b)=>a[1].used-b[1].used))if(!required.has(i)&&!this.pinnedModels?.has(i)&&!e.loading){e.geometry?.dispose();this.geometries.delete(i);this.geometryBytes-=e.bytes;if(this.geometryBytes+incomingBytes<=this.geometryBudget)break;}
 }
 evictPages(required,incomingBytes){
  for(const [i,e]of [...this.pages].sort((a,b)=>a[1].used-b[1].used))if(!required.has(i)&&!this.pinnedPages?.has(i)&&!e.loading){const materials=new Set([e.material,e.plantMaterial,e.flatMaterial]);for(const [key,mesh]of this.meshes)if(materials.has(mesh.material))this.removeMesh(key,mesh);for(const [key,mesh]of this.pageBatches?.pages??[])if(materials.has(mesh.material))this.pageBatches.remove(key,mesh);this.releasePage(e);this.pages.delete(i);this.textureBytes-=e.bytes;if(this.textureBytes+incomingBytes<=this.textureBudget)break;}
 }
 representation(model){if(model.editorGeometry||model.placementKind==='tile')return 'model';return placementRenderMode(this.placements,'scenery',model.id)??(model.billboard?'billboard':'model');}
 billboardFor(model){if(this.representation(model)!=='billboard')return null;return this.selectable&&model.sprite?(model.sourceBillboard??=sourceBillboard(model)):model.billboard??(model.sourceBillboard??=sourceBillboard(model));}
 spriteFor(model){return this.representation(model)==='flat'?(model.sourceBillboard??=sourceBillboard(model))??model.billboard:this.billboardFor(model);}
 renderPage(model){const b=this.spriteFor(model);return b?(b===model.billboard?b.page:scenerySpritePage(model)):model.page;}
 pageBytes(i){const dynamic=typeof i==='string',p=dynamic?this.spritePages.get(i):this.index.pages[i];return p.width*p.height*(dynamic?4:8);}
 modelBytes(i){const m=this.index.models[i];return this.spriteFor(m)?4*(this.representation(m)==='flat'?48:60)+6*2:m.length+(m.placementKind==='tile'||this.land?.geometry.index.stairCarveItems?.includes(m.id)||this.batching?m.vertices*4:0);}
 representationKey(model){return this.representation(model)+':'+this.renderPage(model);}
 ensureGeometry(i,required){
  const m=this.index.models[i],mode=this.representationKey(m),b=this.spriteFor(m);let entry=this.geometries.get(i);if(entry&&entry.mode===mode){entry.used=this.tick;return entry.geometry;}if(entry){entry.geometry?.dispose();this.geometryBytes-=entry.bytes;this.geometries.delete(i);}
  if(b){const retained=this.modelBytes(i);if(this.geometryBytes+retained>this.geometryBudget)this.evictGeometries(required,retained);if(this.geometryBytes+retained>this.geometryBudget)return null;const geometry=(this.representation(m)==='flat'?flatSpriteGeometry:plantBillboardGeometry)({...b,nativeOrigin:m.sprite?.nativeOrigin??b.nativeOrigin},b===m.billboard?this.index.pages[b.page]:m.sprite);this.geometries.set(i,{bytes:retained,used:this.tick,geometry,mode});this.geometryBytes+=retained;return geometry;}
  if(this.pending>=2)return null;
  // Neighbouring admitted models share one bounded range read. Each retains its own buffer.
  const models=this.index.models,group=[i],near=this.modelReads?.near;
  let first=m.offset,end=m.offset+m.length;
  const packed=this.packedGeometry;
  if(packed&&!m.editorGeometry){
   let bytes=m.length;
   for(const j of required){
    const other=models[j];
    if(other.editorGeometry||j===i||this.geometries.has(j)||near?.has(i)!==near?.has(j)||this.spriteFor(other)||bytes+other.length>SCENERY_LIMITS.range)continue;
    group.push(j);bytes+=other.length;if(group.length===32)break;
   }
   group.sort((a,b)=>models[a].offset-models[b].offset);
  }else if(!m.editorGeometry)for(const dir of [-1,1]){
   for(let j=i+dir;j>=0&&j<models.length&&group.length<32;j+=dir){
    const other=models[j];
    if(Math.max(end,other.offset+other.length)-Math.min(first,other.offset)>SCENERY_LIMITS.range)break;
    const gap=dir<0?first-other.offset-other.length:other.offset-end;
    if(gap>4096)break;
    if(other.editorGeometry||!required.has(j)||near?.has(i)!==near?.has(j)||this.geometries.has(j)||this.spriteFor(other))continue;
    group.push(j);first=Math.min(first,other.offset);end=Math.max(end,other.offset+other.length);
   }
  }
  const incoming=group.reduce((sum,j)=>sum+this.modelBytes(j),0);
  if(this.geometryBytes+incoming>this.geometryBudget)this.evictGeometries(required,incoming);
  if(this.geometryBytes+incoming>this.geometryBudget)return null;
  const generation=this.generation,reserved=new Map();
  for(const j of group){
   const entry={bytes:this.modelBytes(j),used:this.tick,loading:true,mode:this.representationKey(models[j])};
   this.geometries.set(j,entry);this.geometryBytes+=entry.bytes;reserved.set(j,entry);
  }
  this.request(async()=>{
   try{
    const spans=packed&&group.length>1?group.map(j=>models[j].offset+'-'+(models[j].offset+models[j].length-1)).join(','):null;
    const length=spans?group.reduce((n,j)=>n+models[j].length,0):end-first;
    const bytes=await this.read(m.editorGeometry??'scenery/geometry.bin',first,length,spans);let cursor=0;
    if(!this.current(generation))return;
    for(const [j,entry]of reserved){
     const model=models[j],offset=spans?cursor:model.offset-first;cursor+=model.length;
     if(this.geometries.get(j)!==entry)continue;
     const data=decodeSceneryGeometry(group.length===1?bytes:bytes.slice(offset,offset+model.length),model);
     const geometry=new THREE.BufferGeometry();
     for(const name of ['position','normal','uv'])geometry.setAttribute(name,new THREE.BufferAttribute(data[name],name==='uv'?2:3));
     geometry.setIndex(new THREE.BufferAttribute(data.index,1));
     const carve=model.placementKind==='tile'||this.land?.geometry.index.stairCarveItems?.includes(model.id);
     if(carve||this.batching)geometry.setAttribute('landCarve',new THREE.BufferAttribute(new Float32Array(model.vertices).fill(carve?1:0),1));
     geometry.computeBoundingBox();geometry.computeBoundingSphere();entry.geometry=geometry;
    }
   }finally{for(const entry of reserved.values())entry.loading=false;}
  });
  return null;
 }
 ensurePage(i,required){
  let entry=this.pages.get(i);if(entry){entry.used=this.tick;return entry.material;}if(this.pending>=2)return null;const dynamic=typeof i==='string',p=dynamic?this.spritePages.get(i):this.index.pages[i],bytes=this.pageBytes(i);if(this.textureBytes+bytes>this.textureBudget)this.evictPages(required,bytes);if(this.textureBytes+bytes>this.textureBudget)return null;
  const generation=this.generation;entry={bytes,used:this.tick,loading:true,bitmaps:[],textures:[]};this.pages.set(i,entry);this.textureBytes+=bytes;
  this.request(async()=>{try{if(dynamic){const rgba=decodeScenerySprite(await this.read('scenery/sprites.bin',p.offset,p.length),p);if(!this.current(generation))return;entry.pixels=spriteTexturePixels(rgba,p.width,p.height);const t=new THREE.DataTexture(entry.pixels,p.width,p.height,THREE.RGBAFormat);t.colorSpace=THREE.SRGBColorSpace;t.minFilter=t.magFilter=THREE.NearestFilter;t.generateMipmaps=false;t.needsUpdate=true;entry.textures.push(t);entry.material=createSceneryMaterial(t,null);return;}for(const name of [p.lit,p.glow]){const bitmap=await this.decode(new Blob([await this.read(name)],{type:'image/png'}));entry.bitmaps.push(bitmap);if(bitmap.width!==p.width||bitmap.height!==p.height)throw Error('World scenery atlas dimensions mismatch.');if(!this.current(generation)){this.releasePage(entry);return;}const t=new THREE.Texture(bitmap);t.colorSpace=THREE.SRGBColorSpace;t.flipY=false;t.minFilter=t.magFilter=THREE.NearestFilter;t.generateMipmaps=false;t.needsUpdate=true;entry.textures.push(t);}entry.material=createSceneryMaterial(entry.textures[0],entry.textures[1]);}catch(error){this.releasePage(entry);throw error;}finally{entry.loading=false;}});return null;
 }
 // Fill the next free read slot directly from the latest spatial admission pass.
 // Disk/network completions can arrive many times between two rendered frames.
 pumpModelReads(){
  const plan=this.modelReads;
  if(!plan||this.error)return;
  for(const i of plan.waiting){
   if(this.pending>=2)break;
   const model=this.index.models[i],page=this.renderPage(model);
   if(!this.pages.has(page))this.ensurePage(page,plan.pages);
   if(!this.spriteFor(model)&&!this.geometries.has(i))this.ensureGeometry(i,plan.models);
   if(this.pages.has(page)&&(this.spriteFor(model)||this.geometries.has(i)))plan.waiting.delete(i);
  }
  if(!plan.waiting.size)this.modelReads=null;
 }
 ensureModel(i,required,requiredPages){
  const model=this.index.models[i],billboard=this.billboardFor(model),page=this.renderPage(model),baseMaterial=this.ensurePage(page,requiredPages),geometry=baseMaterial?this.ensureGeometry(i,required):null;
  const entry=this.pages.get(page),flat=this.representation(model)==='flat';let material=baseMaterial;
  if(baseMaterial&&billboard)material=entry.plantMaterial??=bindPlantBillboard(createSceneryMaterial(entry.textures[0],entry.textures[1]??null));
  if(baseMaterial&&flat){material=entry.flatMaterial??=createSceneryMaterial(entry.textures[0],entry.textures[1]??null);material.userData.sceneryFlat=true;material.polygonOffset=true;material.polygonOffsetFactor=material.polygonOffsetUnits=-1;}
  return {model,billboard,page,material,geometry,entry};
 }
 get sceneryFloorRange(){
  const visibility=this.floorVisibility;
  if(visibility?.localCutaway)return visibility.range;
  if(!visibility||visibility.floor>7||visibility.range[1]<=7)return visibility?.range;
  if(this.surfaceRange?.[0]!==visibility.range[0])this.surfaceRange=[visibility.range[0],7];
  return this.surfaceRange;
 }
 get streamFloor(){return this.floorVisibility?.localCutaway?undefined:this.floor;}
 get drawRadius(){return this.streamFloor>7?Math.min(this.radius,distanceForFloor(this.streamFloor).far):this.radius;}
 update(eye,supports=null,budget){
  if(!this.index)return;
  const range=this.sceneryFloorRange;
  this.pageBatches?.cull(this.renderEye??eye,this.drawRadius,range);
  if(this.meshFloorFirst!==range?.[0]||this.meshFloorLast!==range?.[1]){
   this.meshFloorFirst=range?.[0];this.meshFloorLast=range?.[1];
   for(const mesh of this.meshes.values())mesh.visible=this.meshFloorVisible(mesh);
  }
  const policy=[range?.join(':'),this.floorVisibility?.floor<=7,this.floorVisibility?.floor<=7?this.land?.geometry.collisionRevision:0,this.streamFloor,this.onlyFloor,this.batching,this.coldEntry].join('/');
  const key=[Math.floor(eye.x/2),Math.floor(eye.z/2),this.batching&&!this.coldEntry?'':this.viewKey].join('/');
  const supportRows=supports?.map(b=>b.x+':'+b.z+':'+b.floors?.join(',')).sort();
  const supportKey=supportRows?.join('|');
  this.supports=supports;
  const policyChanged=this.workPolicy!==policy||this.workPlacements!==this.placements||this.workHidden!==this.hiddenItems||this.workDoors!==this.land?.doorRevision;
  const moved=this.workKey!==key,supportChanged=this.workSupportKey!==supportKey;
  if(policyChanged||moved||supportChanged){
   // Finish the nearby batch while walking. Floor changes, teleports and lost supports
   // invalidate its placements immediately. Added supports join the following pass.
   const nextSupports=this.work&&supportChanged&&supportRows?new Set(supportRows):null;
   const lostSupport=nextSupports&&(!this.workSupports||this.workSupports.some(row=>!nextSupports.has(row)));
   const relocated=moved&&this.workEye&&Math.hypot(eye.x-this.workEye.x,eye.z-this.workEye.z)>=12;
   if(policyChanged||relocated||lostSupport||this.coldEntry){
    if(policyChanged||moved||!this.coldEntry)this.modelReads=null;
    this.work?.return();this.work=null;
   }
   this.dirty=true;
  }
  if(!this.work&&!this.dirty)return;
  if(!this.work){
   this.workPolicy=policy;this.workEye=eye.clone();this.workSupports=supportRows;this.workSupportKey=supportKey;
   this.workKey=key;this.workPlacements=this.placements;this.workHidden=this.hiddenItems;this.workDoors=this.land?.doorRevision;
   this.work=this.prepare(this.workEye,supports);
  }
  if(budget){if(budget.advance(this.work).done)this.work=null;}else{while(!this.work.next().done){}this.work=null;}
 }
 *prepare(eye,supports){
  if(!this.index)return;this.pageBatches?.cull(this.renderEye??eye,this.drawRadius,this.sceneryFloorRange);if(this.placements!==this.appliedPlacements||this.hiddenItems!==this.appliedHiddenItems){this.appliedPlacements=this.placements;this.appliedHiddenItems=this.hiddenItems;this.dirty=true;for(const e of this.sectors.values())if(e.items)e.cameraCells=this.cameraCells(e.items);}this.tick++;const center=this.batching?eye:(this.renderEye??eye),cell=Math.floor(center.x/2)+':'+Math.floor(center.z/2),currentFloor=this.floorVisibility?.floor??this.floor??floorAtHeight(eye.y),floorRange=this.sceneryFloorRange??(this.onlyFloor?[currentFloor,currentFloor]:visibleFloorRange(currentFloor)),supportKey=floorRange.join(':')+':'+(this.batching?'':this.viewKey??'')+':'+(supports??[]).map(b=>b.x+':'+b.z+':'+(b.floors?.join(',')??'*')).sort().join('|');if(cell===this.cell&&supportKey===this.supportKey&&!this.dirty)return;this.cell=cell;this.supportKey=supportKey;this.dirty=false;
  const supported=supports?new Set(supports.flatMap(b=>{const key=Math.round((b.x-this.index.origin.x)/16)+':'+Math.round((b.z+this.index.origin.y)/16);return (b.floors??['*']).map(f=>key+':'+f);})):null;
  const near=scenerySectors(this.index,eye,this.coldEntry?12:distanceForFloor(this.streamFloor).prefetch),wantedSectors=new Set(near.map(s=>s[0]+':'+s[1]));for(const key of this.sectors.keys())if(!wantedSectors.has(key))this.sectors.delete(key);for(const s of near)this.ensureSector(s);
  const reach=Math.min(this.drawRadius+12,distanceForFloor(this.streamFloor).prefetch);
  const placements=[],prefetch=new Map();this.deferred=0;
  const stairItems=new Set(this.land?.geometry.index.stairItems??[]);
  let visited=0;for(const e of this.sectors.values())for(const p of e.items??[]){
   if(++visited%32===0)yield;
   if(this.hiddenItem(p))continue;
   if(p.z<floorRange[0]||p.z>floorRange[1])continue;
   const model=this.index.models[p.model],bounds=this.spriteFor(model)?this.spriteBounds(model):model.bounds;
   if(!this.floorVisibility&&currentFloor>7&&p.z<currentFloor&&landFloorHeight(p.z)+p.elevation/16+bounds[1]>=landFloorHeight(currentFloor-1)-LAND_SLAB_THICKNESS)continue;
   if(stairItems.has(model.id))continue;
   const offset=placementOffset(this.placements,model.placementKind??'scenery',model.id),x=this.index.origin.x+p.x+offset[0],z=-this.index.origin.y+p.y-offset[1];
   const d=Math.hypot(Math.max(x+bounds[0]-center.x,0,center.x-x-bounds[3]),Math.max(z+bounds[2]-center.z,0,center.z-z-bounds[5]));
   if(d>=reach)continue;
   if(currentFloor<=7&&p.z>7&&this.land?.coveredOcean?.({x:x+.5,y:-z-.5}))continue;
   if(!this.coldEntry)prefetch.set(p.model,Math.min(prefetch.get(p.model)??Infinity,d));
   if(!this.batching&&d>=this.drawRadius)continue;
   let important=true;
   if(this.loadFrustum||this.viewFrustum){
    this.loadBox??=new THREE.Box3();const h=this.placementHeight(p);
    this.loadBox.min.set(x+bounds[0],h+bounds[1],z+bounds[2]);this.loadBox.max.set(x+bounds[3],h+bounds[4],z+bounds[5]);
    if(!this.batching&&this.viewFrustum&&d>=12&&!this.viewFrustum.intersectsBox(this.loadBox)){this.deferred++;continue;}
    if(this.loadFrustum)important=this.loadFrustum.intersectsBox(this.loadBox);
   }
   if(this.coldEntry&&!important)continue;
   const supportKey=Math.floor(p.x/16)+':'+Math.floor(p.y/16);
   if(supported&&(p.z<7||this.floorVisibility)&&!supported.has(supportKey+':*')&&!supported.has(supportKey+':'+p.z)){
    if(this.coldEntry&&d<12)prefetch.set(p.model,Math.min(prefetch.get(p.model)??Infinity,d));
    this.deferred++;continue;
   }
   placements.push({...p,worldX:x,worldZ:z,d,important});
  }
  placements.sort((a,b)=>Number(b.important)-Number(a.important)||a.d-b.d);
  const groups=new Map();
  for(const p of placements.slice(0,this.maxInstances)){
   const key=p.model+':'+Math.floor(p.worldX/16)+':'+Math.floor(p.worldZ/16)+(!this.batching&&this.floorVisibility?':'+p.z:'');
   if(!groups.has(key))groups.set(key,{model:p.model,items:[],near:false,d:Infinity});const group=groups.get(key);group.items.push(p);group.near||=p.d<12&&p.important;group.d=Math.min(group.d,p.d);
  }
  // Reserve nearby pages first: retaining every prefetched page can otherwise prevent
  // an arriving floor's required atlas from ever fitting, with no request left pending.
  const required=new Set(this.pinnedModels),requiredPages=new Set(this.pinnedPages),admitted=new Map();
  let geometryBytes=[...required].reduce((n,i)=>n+this.modelBytes(i),0),textureBytes=[...requiredPages].reduce((n,i)=>n+this.pageBytes(i),0);
  for(const [key,g]of [...groups].sort((a,b)=>Number(b[1].near)-Number(a[1].near)||a[1].d-b[1].d)){
   const page=this.renderPage(this.index.models[g.model]),geometry=required.has(g.model)?0:this.modelBytes(g.model),texture=requiredPages.has(page)?0:this.pageBytes(page);
   if(geometryBytes+geometry>this.geometryBudget||textureBytes+texture>this.textureBudget){this.deferred+=g.items.length;if(g.near)this.error='Nearby 3D scenery exceeds its residency budget.';continue;}
   admitted.set(key,g);required.add(g.model);requiredPages.add(page);geometryBytes+=geometry;textureBytes+=texture;
  }
  // Admit draw groups first. Only warm unsupported neighbours with the remaining capacity.
  for(const [i] of [...prefetch].sort((a,b)=>a[1]-b[1])){
   if(required.has(i))continue;
   const page=this.renderPage(this.index.models[i]),geometry=this.modelBytes(i),texture=requiredPages.has(page)?0:this.pageBytes(page);
   if(geometryBytes+geometry>this.geometryBudget||textureBytes+texture>this.textureBudget)continue;
   required.add(i);requiredPages.add(page);geometryBytes+=geometry;textureBytes+=texture;
  }
  const readOrder=this.coldEntry?required:[...required].sort((a,b)=>(prefetch.get(a)??Infinity)-(prefetch.get(b)??Infinity));
  this.modelReads={models:required,pages:requiredPages,near:new Set([...admitted.values()].filter(g=>g.near).map(g=>g.model)),waiting:new Set(readOrder)};
  this.pumpModelReads();
  for(const [key,mesh]of this.meshes)if(!admitted.has(key))this.removeMesh(key,mesh);
  this.nearRequired=[];this.visibleInstances=0;this.availableInstances=placements.length;
  let built=0;const matrix=new THREE.Matrix4(),batchEntries=[];
  for(const [key,{model:i,items}]of admitted){
   yield;
   items.sort((a,b)=>a.x-b.x||a.y-b.y||a.z-b.z||a.elevation-b.elevation);
   const signature=this.representationKey(this.index.models[i])+'|'+placementOffset(this.placements,this.index.models[i].placementKind??'scenery',this.index.models[i].id).join(':')+'|'+items.map(p=>p.x+':'+p.y+':'+p.z+':'+p.elevation).join('|');
   if(items.some(p=>p.d<12&&p.important))this.nearRequired.push([key,signature]);
   const {model,billboard,page,material,geometry,entry}=this.ensureModel(i,required,requiredPages);
   if(!geometry||!material)continue;
   if(this.batching){batchEntries.push({key,signature,model:i,page,flat:this.representation(model)==='flat',billboard:Boolean(billboard),geometry,material,items:items.map(p=>({x:p.worldX,y:this.placementHeight(p),z:p.worldZ,floor:p.z}))});this.visibleInstances+=items.length;continue;}
   let mesh=this.meshes.get(key);
   if(mesh?.userData.signature!==signature){
    if(built++>=8){this.dirty=true;continue;}
    if(mesh)this.removeMesh(key,mesh);
    mesh=new THREE.InstancedMesh(geometry,material,items.length);if(this.selectable&&billboard&&entry.pixels)mesh.raycast=billboardRaycast(billboard,{...model.sprite,pixels:entry.pixels,bottomUp:true});if(this.selectable&&material.userData.sceneryFlat&&entry.pixels)mesh.raycast=flatSpriteRaycast({...model.sprite,pixels:entry.pixels,bottomUp:true});
    for(let j=0;j<items.length;j++){const p=items[j];matrix.makeTranslation(p.worldX,this.placementHeight(p),p.worldZ);mesh.setMatrixAt(j,matrix);}
    mesh.instanceMatrix.needsUpdate=true;mesh.computeBoundingBox();mesh.computeBoundingSphere();
    mesh.userData={signature,sourceFloor:this.floorVisibility?items[0].z:null,owner:{type:'terrain',islandId:'world-scenery'},itemId:this.index.models[i].id,placementKind:model.placementKind??'scenery',...(this.selectable?{placements:items}: {})};this.scene.add(mesh);this.meshes.set(key,mesh);
   }
   this.visibleInstances+=mesh.count;
  }
  if(this.batching){for(const [key,mesh]of this.meshes)this.removeMesh(key,mesh);this.pageBatches??=new SceneryBatches(this.scene,{byteBudget:this.geometryBudget});yield* this.pageBatches.prepare(batchEntries);this.pageBatches.cull(this.renderEye??eye,this.drawRadius,this.sceneryFloorRange);if(this.pageBatches.pending)this.dirty=true;}
  else{this.pageBatches?.dispose();this.pageBatches=null;}
 }
 removeMesh(i,mesh){mesh.removeFromParent();mesh.dispose();this.meshes.delete(i);}
 spriteBounds(model){const key=this.representationKey(model);model.spriteBounds??=new Map();if(!model.spriteBounds.has(key)){const b=this.spriteFor(model),g=(this.representation(model)==='flat'?flatSpriteGeometry:plantBillboardGeometry)({...b,nativeOrigin:model.sprite?.nativeOrigin??b.nativeOrigin},b===model.billboard?this.index.pages[b.page]:model.sprite),box=g.boundingBox;model.spriteBounds.set(key,[...box.min.toArray(),...box.max.toArray()]);g.dispose();}return model.spriteBounds.get(key);}
 releasePage(e){e.material?.dispose();e.plantMaterial?.dispose();e.flatMaterial?.dispose();for(const t of e.textures??[])t.dispose();for(const b of e.bitmaps??[])b.close();e.textures=[];e.bitmaps=[];e.material=e.plantMaterial=e.flatMaterial=e.pixels=null;}
 readyNear(eye){
  if(!this.index||scenerySectors(this.index,eye,12).some(s=>!this.sectors.get(s[0]+':'+s[1])?.items))return false;
  // A distant chunk may start a new preparation pass while the exact entry view is still resident.
  const local=this.supports?.filter(b=>Math.hypot(Math.max(b.x-eye.x,0,eye.x-b.x-16),Math.max(b.z-eye.z,0,eye.z-b.z-16))<12);
  const key=[eye.x,eye.y,eye.z,this.sceneryFloorRange,this.floor,this.onlyFloor,this.batching,this.viewKey,
   local?.map(b=>[b.x,b.z,b.floors].join(':')).sort().join('|')].join('/');
  const last=this.readyView;
  if(this.work&&(last?.key!==key||last.placements!==this.placements||last.hidden!==this.hiddenItems||last.doors!==this.land?.doorRevision))return false;
  const required=this.work?last.required:this.nearRequired??[];
  if(!required.every(([group,signature])=>this.batching?this.pageBatches?.has(group,signature):this.meshes.get(group)?.userData.signature===signature))return false;
  if(!this.work)this.readyView={key,required,placements:this.placements,hidden:this.hiddenItems,doors:this.land?.doorRevision};
  return true;
 }
 meshFloorVisible(mesh){
  const floor=mesh.userData.sourceFloor;
  return floor==null||this.meshFloorFirst==null||floor>=this.meshFloorFirst&&floor<=this.meshFloorLast;
 }
 get chunks(){return this.batching?this.pageBatches?.chunks??[]:[...this.meshes.values()].filter(mesh=>this.meshFloorVisible(mesh));}
 cameraBounds(eye){
  if(!this.index)return [];const result=new Set(),x=Math.floor((eye.x-this.index.origin.x)/16),y=Math.floor((eye.z+this.index.origin.y)/16);for(const e of this.sectors.values())for(let cx=x-1;cx<=x+1;cx++)for(let cy=y-1;cy<=y+1;cy++)for(const box of e.cameraCells?.get(cx+':'+cy)??[])if(!(this.floorVisibility?.floor<=7&&box.sourceFloor>7)&&box.distanceToPoint(eye)<15)result.add(box);return [...result];
 }
 get stats(){return {ready:Boolean(this.index),models:this.geometries.size,draws:this.chunks.length,batchBytes:this.pageBatches?.bytes??0,instances:this.visibleInstances??0,nearby:this.availableInstances??0,deferred:this.deferred??0,sectors:this.sectors.size,bytes:this.geometryBytes,instanceBytes:this.batching?this.chunks.reduce((n,m)=>n+m.maxInstanceCount*80,0):[...this.meshes.values()].reduce((n,m)=>n+m.instanceMatrix.array.byteLength,0),textureBytes:this.textureBytes,bitmapBytes:this.textureBytes,pending:this.pending,pendingBatches:Boolean(this.index&&(this.work||this.dirty||this.pageBatches?.pending)),error:this.error??null,diagnostic:this.diagnostic??null};}
 clear(){this.packedGeometry=false;this.readyView=this.supports=this.modelReads=null;this.work?.return();this.work=this.workKey=this.workPolicy=this.workEye=this.workSupports=this.workPlacements=this.workHidden=this.workDoors=null;this.generation++;this.controller?.abort();this.pageBatches?.dispose();this.pageBatches=null;for(const [i,m]of this.meshes)this.removeMesh(i,m);for(const e of this.geometries.values())e.geometry?.dispose();for(const e of this.pages.values())this.releasePage(e);this.geometries.clear();this.pages.clear();this.sectors.clear();this.geometryBytes=this.textureBytes=this.pending=0;this.nearRequired=this.loadFrustum=this.loadBox=null;this.heights=this.spritePages=null;this.index=this.descriptor=this.files=this.controller=this.loading=this.cell=null;this.error=this.diagnostic=null;this.visibleInstances=this.availableInstances=this.deferred=0;this.supportKey=null;this.dirty=true;}
 dispose(){this.clear();this.sourceKey=null;}
}
