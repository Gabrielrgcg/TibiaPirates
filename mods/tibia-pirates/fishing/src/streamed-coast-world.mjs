import {distanceForFloor,groundRectDistance,terrainPriority} from './render-distance.mjs';
import {PreparationBudget} from '../../naval/src/preparation-budget.mjs';
import {CoastWorldView} from './coast-world-view.mjs';import {validateStreamManifest} from './native-stream.mjs';
import {WorldSceneryView} from './world-scenery-view.mjs';
import {readWorldAsset} from './world-asset-read.mjs';
import {watchModelEdits} from '../../naval/src/model-edit-watch.mjs';
/** Nearby adaptive regions share 24 MiB geometry and 64 MiB decoded atlas allowances. */
export class StreamedCoastWorld{
 constructor(scene,{fetchImpl=globalThis.fetch.bind(globalThis),decode,byteBudget=24*1048576}={}){this.scene=scene;this.fetch=fetchImpl;this.decode=decode;this.byteBudget=byteBudget;this.regions=new Map();this.generation=0;this.scenery=new WorldSceneryView(scene,{fetchImpl,...(decode?{decode}:{})});}
 source(url,nativeView){
  if(url===this.url)return;this.clear();this.editorStructures=null;this.url=url;if(!url)return;
  this.stopWatching??=watchModelEdits(['scenery'],async()=>{
   if(!this.url?.includes('/coastal-native/mainland/'))return;
   const current=this.url;this.url=null;this.source(current);await this.loading;
   if(this.error)throw Error(this.error);
  });
  if(nativeView?.url===url&&nativeView.manifest?.version===2){this.manifest=nativeView.manifest;return;}
  const generation=this.generation,controller=this.controller=new AbortController();this.loading=(async()=>{try{const text=await readWorldAsset(this.fetch,url,{credentials:'same-origin',signal:controller.signal},async response=>{if(!response.ok)throw Error('Mainland 3D index unavailable.');return response.text();});if(text.length>2*1048576)throw Error('Mainland index exceeds its budget.');const manifest=validateStreamManifest(JSON.parse(text));if(generation===this.generation)this.manifest=manifest;}catch(error){if(!controller.signal.aborted)this.error=error.message;}finally{if(generation===this.generation)this.loading=null;}})();}
 update(eye,budget){
  if(!this.manifest)return;
  const distances=distanceForFloor(this.floorVisibility?.localCutaway?undefined:this.floor),velocity=this.travelVelocity;
  let focus=null;
  if(velocity&&(velocity.x||velocity.y)){
   const seconds=Math.min(4,16/Math.hypot(velocity.x,velocity.y));
   focus={x:eye.x+velocity.x*seconds,z:eye.z-velocity.y*seconds};
  }
  const selectionKey=[eye.x,eye.z,focus?.x,focus?.z,distances.prefetch].join(':');
  if(this.selectionKey!==selectionKey){
   this.selectionKey=selectionKey;
   const candidates=(this.manifest.worldRegions??[]).map(r=>{
    const z=-r.y-r.height,d=groundRectDistance(r.x,z,r.width,r.height,eye);
    return {r,d,priority:terrainPriority(d,r.x,z,r.width,r.height,focus)};
   }).filter(v=>v.d<distances.prefetch).sort((a,b)=>a.priority-b.priority||a.d-b.d);
   this.near=[];let textureBytes=0;
   for(const v of candidates){
    const bytes=v.r.textureBytes??16*1048576;
    if(this.near.length>=8||textureBytes+bytes>64*1048576)continue;
    this.near.push(v);textureBytes+=bytes;
   }
  }
  const near=this.near,wanted=new Set(near.map(v=>v.r.filename));
  this.scenery.coldEntry=this.coldEntry;this.scenery.loadFrustum=this.loadFrustum;this.scenery.viewFrustum=this.viewFrustum;this.scenery.viewKey=this.viewKey;this.scenery.floorVisibility=this.floorVisibility;this.scenery.selectable=this.selectable;this.scenery.placements=this.placements;this.scenery.onlyFloor=this.onlyFloor;this.scenery.renderEye=this.renderEye;this.scenery.land=this.land;this.scenery.floor=this.floor;this.scenery.source(this.url,this.manifest.scenery);
  this.scenery.batching=this.batchScenery!==false&&!this.selectable;
  for(const [key,view]of this.regions)if(!wanted.has(key)){view.dispose();this.regions.delete(key);}
  let pending=[...this.regions.values()].filter(v=>v.loading).length;
  for(const {r,d}of near){if(this.prioritizeEntry&&d>=12)break;if(this.regions.has(r.filename))continue;if(pending>=2)break;const view=new CoastWorldView(this.scene,{fetchImpl:this.fetch,...(this.decode?{decode:this.decode}:{}),byteBudget:this.byteBudget/Math.max(1,near.length)}),base=this.url.slice(0,this.url.lastIndexOf('/')+1)+r.filename.split('/')[0]+'/';view.editorStructures=this.editorStructures??=new Set(Object.entries(this.manifest.scenery?.editorModels??{}).filter(([,e])=>e.tiles).map(([id])=>Number(id)));view.source(base+'manifest.json',{filename:'world.json',atlas:'world-atlas.png',revision:r.revision});this.regions.set(r.filename,view);pending++;}
  // Start nearby reads while the CPU constructs terrain, within the same frame deadline.
  if(budget&&this.scenery.index){
   const slice=new PreparationBudget(Math.min(3,Math.max(0,budget.deadline-budget.now())/2),budget.now);
   this.scenery.update(eye,[...this.regions.values()].flatMap(v=>v.supportBounds),slice);
   budget.steps+=slice.steps;
  }
  // A player approaching a region boundary needs ground on both sides before outer terrain.
  // Reserve measured entry chunks before sharing prefetch space across regions.
  // A dense multi-storey entrance can need more than a single equal share.
  let reserved=0;
  const work=[];
  for(const {r,priority,d} of near){
   const view=this.regions.get(r.filename);
   if(!view)continue;
   let entryBytes=0;
   if(d<12)for(const e of view.near??[])if(e.d<12)entryBytes+=e.bytes??0;
   reserved+=entryBytes;work.push({view,d:priority,entryBytes});
  }
  const prefetchShare=Math.floor(Math.max(0,this.byteBudget-reserved)/Math.max(1,near.length));
  work.sort((a,b)=>Math.max(a.d,a.view.pendingDistance??a.d)-Math.max(b.d,b.view.pendingDistance??b.d));
  for(const {view,entryBytes} of work){view.travelFocus=focus;view.prioritizeEntry=this.prioritizeEntry;view.floorVisibility=this.floorVisibility;view.poolMaterial=this.poolMaterial;view.placements=this.placements;view.selectable=this.selectable;view.onlyFloor=this.onlyFloor;view.renderEye=this.renderEye;view.land=this.land;view.floor=this.floor;view.byteBudget=reserved>this.byteBudget?Math.floor(entryBytes*this.byteBudget/reserved):entryBytes+prefetchShare;view.update(eye,budget);if(view.error)this.error=view.error;}
  this.scenery.update(eye,[...this.regions.values()].flatMap(v=>v.supportBounds),budget);
 }
 readyNear(eye){if(!this.manifest)return false;const required=(this.manifest.worldRegions??[]).filter(r=>Math.hypot(Math.max(r.x-eye.x,0,eye.x-r.x-r.width),Math.max(r.y+eye.z,0,-eye.z-r.y-r.height))<12);return required.every(r=>this.regions.get(r.filename)?.readyNear(eye))&&this.scenery.readyNear(eye);}
 get pendingPreparation(){
  if(this.scenery.index&&(this.scenery.work||this.scenery.dirty||this.scenery.pageBatches?.pending))return true;
  for(const view of this.regions.values())if(view.pendingChunks)return true;
  return false;
 }
 get ready(){return Boolean(this.manifest);}
 get chunks(){return [...this.regions.values()].flatMap(v=>v.chunks).concat(this.scenery.chunks);}
 get bytes(){return [...this.regions.values()].reduce((n,v)=>n+v.bytes,0);}
 get stats(){const stats=[...this.regions.values()].map(v=>v.stats);return {ready:this.ready,regions:this.regions.size,chunks:stats.reduce((n,s)=>n+s.chunks,0),pendingChunks:stats.reduce((n,s)=>n+s.pendingChunks,0),bytes:this.bytes,textureBytes:stats.reduce((n,s)=>n+s.textureBytes,0),bitmapBytes:stats.reduce((n,s)=>n+s.bitmapBytes,0),records:stats.reduce((n,s)=>n+s.records,0),scenery:this.scenery.stats,error:this.error??this.scenery.error??null};}
 cameraBounds(eye){return [...this.regions.values()].flatMap(v=>v.cameraBounds(eye)).concat(this.scenery.cameraBounds(eye));}
 clear(){this.selectionKey=this.near=null;this.generation++;this.controller?.abort();for(const view of this.regions.values())view.dispose();this.regions.clear();this.scenery.dispose();this.manifest=this.loading=null;this.error=null;}
 dispose(){this.stopWatching?.();this.stopWatching=null;this.clear();this.url=null;}
}
