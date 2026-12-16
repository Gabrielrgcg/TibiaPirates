import {EMPTY_PLACEMENTS,validatePlacements} from '../../fishing/src/world-placements.mjs';
import {LandGeometry,LandWorld,LAND_LIMITS} from './land-world.mjs';
import {LAND_VERTICAL_LAYOUT} from './land-surfaces.mjs';
import {readNativeAsset,recoverableNativeError} from '../../fishing/src/native-asset-read.mjs';

/** Collision streaming remains resident in either view; optional graphics own no physics. */
export class LandClient{
 constructor({fetchImpl=globalThis.fetch.bind(globalThis),assetOptions={},now=Date.now,walkShoreBanks=false,frameInstalls=false}={}){this.walkShoreBanks=walkShoreBanks;this.frameInstalls=frameInstalls;this.ready=new Map();this.fetch=fetchImpl;this.assetOptions=assetOptions;this.now=now;this.generation=0;this.pending=new Map();this.failed=new Set();this.recoveries=new Map();}
 readJson(url,signal,max,message){return readNativeAsset(this.fetch,url,{credentials:'same-origin',signal},async response=>{if(!response.ok)throw Error(message);const bytes=await response.arrayBuffer();if(bytes.byteLength>max)throw Error('Collision metadata exceeds its budget.');const value=JSON.parse(new TextDecoder().decode(bytes));if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Invalid collision metadata.');return value;},this.assetOptions);}
 applyPlacements(document){const value=validatePlacements(document??EMPTY_PLACEMENTS),key=JSON.stringify(value);if(key!==this.placementKey){this.placementKey=key;this.placements=value;}this.geometry?.setPlacements(this.placements);}
 setPlacements(state){
  this.placementState=state;if(!state?.revision){if(this.error===this.placementError)this.error=null;this.placementError=null;this.placementController?.abort();this.placementRequested=null;this.placementLoading=false;this.placementFailed=false;this.applyPlacements(state);return;}
  if(state.version!==1||!/^[a-f0-9]{64}$/.test(state.revision)||Object.keys(state).length!==2)throw Error('Invalid world placement descriptor.');
  if(this.placementRequested===state.revision)return;if(!this.descriptor)return;if(this.error===this.placementError)this.error=null;this.placementError=null;
  this.placementController?.abort();const controller=this.placementController=new AbortController(),revision=this.placementRequested=state.revision;
  this.placementLoading=true;this.placementFailed=false;
  void(async()=>{try{
   const url=this.descriptor.url.replace('land-index.json','placement-overrides.json')+'?v='+revision,result=await this.readJson(url,controller.signal,65536,'World model placements unavailable. Retry collision loading.');if(result.revision!==revision)throw Error('World placement revision mismatch.');
   if(!controller.signal.aborted){this.applyPlacements(result.document);this.placementFailed=false;}
  }catch(error){if(!controller.signal.aborted){this.placementFailed=true;this.error=this.placementError=error.message;if(recoverableNativeError(error))this.placementRetryAt=this.now()+2000;}}finally{if(this.placementController===controller)this.placementLoading=false;}})();
 }
 source(descriptor){
  const key=descriptor?descriptor.url+':'+descriptor.revision+':'+(descriptor.surfaceModels??0)+':'+(descriptor.surfaceRevision??'')+':'+(descriptor.oceanRise??0):null;if(key===this.key)return;this.dispose();this.key=key;this.descriptor=descriptor;if(!descriptor)return;
  const generation=this.generation,controller=this.controller=new AbortController();
  this.loading=(async()=>{try{
   const index=await this.readJson(descriptor.url+'?v='+descriptor.revision+(descriptor.surfaceModels?'&models='+descriptor.surfaceRevision:''),controller.signal,LAND_LIMITS.index,'Land collision index unavailable.');if(index.revision!==descriptor.revision)throw Error('Land collision revision mismatch.');
   if(descriptor.layout&&index.vertical?.version!==LAND_VERTICAL_LAYOUT.version)throw Error('Land vertical layout mismatch.');
   let depthRuns=null;
   if(descriptor.oceanDepth===1){
    const url=descriptor.url.replace('land-index.json','ocean-depth.bin')+'?v='+descriptor.surfaceRevision;
    depthRuns=await readNativeAsset(this.fetch,url,{credentials:'same-origin',signal:controller.signal},async response=>{
     if(!response.ok)throw Error('Ocean depth sources unavailable.');
     const bytes=await response.arrayBuffer();if(bytes.byteLength>16*1048576||bytes.byteLength%12)throw Error('Invalid ocean depth source data.');
     return new Int16Array(bytes);
    },this.assetOptions);
   }
   if(generation!==this.generation)return;this.geometry=new LandGeometry(index,{budget:LAND_LIMITS.clientCache,depthRuns,oceanRise:descriptor.oceanRise});this.geometry.setPlacements(this.placements??EMPTY_PLACEMENTS);this.world=new LandWorld(this.geometry,{walkShoreBanks:this.walkShoreBanks});this.update(this.point,this.state);
  }catch(error){if(!controller.signal.aborted){this.error=error.message;if(recoverableNativeError(error))this.sourceRetryAt=this.now()+2000;}}finally{if(generation===this.generation)this.loading=null;}})();
 }
 update(point,state){this.point=point;this.state=state;if(this.placementRetryAt&&this.now()>=this.placementRetryAt){this.placementRetryAt=0;this.placementRequested=null;this.setPlacements(this.placementState);}if(!this.world&&this.sourceRetryAt&&this.now()>=this.sourceRetryAt){const descriptor=this.descriptor;this.key=null;this.source(descriptor);}if(!this.world||!point)return;this.world.applyDoors(state);this.geometry.prefetch(point.x-36,point.y-36,point.x+36,point.y+36,point);for(const key of this.ready.keys())if(!this.geometry.admitted.has(key))this.ready.delete(key);for(const [key,controller]of this.pending)if(!this.geometry.admitted.has(key)){controller.abort();this.pending.delete(key);}for(const [key,recovery]of this.recoveries)if(this.now()>=recovery.at){this.failed.delete(key);this.recoveries.delete(key);if(this.error===recovery.message)this.error=null;}this.pump();}
 movement(actor,input){
  if(!actor?.terrainSupport)return input;
  const p=actor.worldPosition,n=Math.max(1,Math.hypot(input.moveX,input.moveY)),x=p.x+input.moveX/n*.7,y=p.y+input.moveY/n*.7;
  this.blocked=Boolean(this.error||this.placementLoading||this.placementFailed||!this.world||this.geometry.query(Math.min(p.x,x)-.2,Math.min(p.y,y)-.2,Math.max(p.x,x)+.2,Math.max(p.y,y)+.2).missing);
  return this.blocked?{...input,moveX:0,moveY:0}:input;
 }
 retry(){if(!this.geometry&&this.descriptor){const descriptor=this.descriptor;this.dispose();this.source(descriptor);return;}this.error=null;this.failed.clear();this.recoveries.clear();if(this.placementFailed){this.placementRequested=null;this.setPlacements(this.placementState);}this.pump();}
 pump(){
  if(!this.geometry)return;const jobs=[...this.geometry.requests].filter(k=>!this.pending.has(k)&&!this.ready.has(k)&&!this.failed.has(k)&&this.distance(k)<90).sort((a,b)=>this.distance(a)-this.distance(b));
  for(const key of jobs){if(this.pending.size+this.ready.size>=2)break;this.load(key);}
 }
 distance(key){const [x,y]=key.split(':').map(Number);return Math.hypot(x*32+16-(this.point?.x??0),y*32+16-(this.point?.y??0));}
 load(key){
  const generation=this.generation,controller=new AbortController();this.pending.set(key,controller);
  void(async()=>{try{
   let bytes;
   if(this.descriptor.surfaceModels===1){
    const url=this.descriptor.url.replace('land-index.json','land-sector.json')+'?key='+encodeURIComponent(key)+'&v='+this.descriptor.revision+'&models='+this.descriptor.surfaceRevision;
    bytes=await readNativeAsset(this.fetch,url,{credentials:'same-origin',signal:controller.signal},async response=>{if(!response.ok)throw Error('Surface-aware land sector unavailable.');const bytes=await response.arrayBuffer();if(bytes.byteLength>LAND_LIMITS.sector)throw Error('Land sector exceeds its budget.');return bytes;},this.assetOptions);
   }else{
    const [,,start,length]=this.geometry.descriptors.get(key),url=this.descriptor.url.replace('land-index.json','land-sectors.bin')+'?v='+this.descriptor.revision;
    bytes=await readNativeAsset(this.fetch,url,{credentials:'same-origin',signal:controller.signal,headers:{Range:`bytes=${start}-${start+length-1}`}},async response=>{if(response.status!==206)throw Error('Land collision sector unavailable.');const bytes=await response.arrayBuffer();if(bytes.byteLength!==length||length>LAND_LIMITS.sector)throw Error('Invalid land collision sector response.');return bytes;},this.assetOptions);
   }
   if(generation===this.generation&&!controller.signal.aborted){
    if(this.frameInstalls)this.ready.set(key,bytes);
    else this.installBytes(key,bytes);
   }
  }catch(error){if(generation===this.generation&&!controller.signal.aborted){this.failed.add(key);this.error=error.message;if(recoverableNativeError(error))this.recoveries.set(key,{at:this.now()+2000,message:error.message});}}finally{if(generation===this.generation){if(this.pending.get(key)===controller)this.pending.delete(key);this.pump();}}})();
 }
 installBytes(key,bytes){
  let data=JSON.parse(new TextDecoder().decode(bytes));
  if(this.descriptor.surfaceModels===1){
   if(data.revision!==this.descriptor.revision||data.surfaceRevision!==this.descriptor.surfaceRevision||data.key!==key||!data.data?.surfaceItems||!Array.isArray(data.data.surfaceTiles))throw Error('Land surface identity mismatch.');
   data=data.data;
  }
  this.geometry.install(key,data);
 }
 installNextSector(){
  if(!this.ready.size)return;
  let nearest,minimum=Infinity;
  for(const key of this.ready.keys()){
   const distance=this.distance(key);
   if(distance<minimum){nearest=key;minimum=distance;}
  }
  const bytes=this.ready.get(nearest);this.ready.delete(nearest);
  try{this.installBytes(nearest,bytes);}
  catch(error){this.failed.add(nearest);this.error=error.message;}
  this.pump();
 }
 dispose(){this.ready.clear();for(const owner of this.world?.routeJobs.keys()??[])this.world.cancelRoute(owner);this.generation++;this.controller?.abort();this.placementController?.abort();this.placementRequested=null;this.placementLoading=this.placementFailed=false;for(const c of this.pending.values())c.abort();this.pending.clear();this.failed.clear();this.recoveries.clear();this.sourceRetryAt=this.placementRetryAt=0;this.geometry?.clear();this.world=this.geometry=this.loading=null;this.key=null;this.error=null;this.blocked=false;}
 get stats(){return {ready:Boolean(this.world)&&!this.placementLoading&&!this.placementFailed,bytes:this.geometry?.bytes??0,sectors:this.geometry?.cache.size??0,installs:this.geometry?.installs??0,evictions:this.geometry?.evictions??0,pending:this.pending.size+this.ready.size+Number(Boolean(this.placementLoading)),error:this.error??null};}
}
