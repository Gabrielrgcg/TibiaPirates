import {readNativeSector} from './native-sector-read.mjs';
import {fidelityOverrides} from './native-fidelity.mjs';
import {floorVisibility} from '../../naval/src/floor-visibility.mjs';
import {pixelContext} from '../../naval/src/pixel-canvas.mjs';
import {NativeCoastView} from './native-coast-view.mjs';
import {validateStreamManifest,NATIVE_STREAM_LIMITS} from './native-stream.mjs';
import {validateAtlasCommands} from './native-atlas.mjs';
import {LAND_GROUND_HEIGHT} from '../../naval/src/land-surfaces.mjs';
import {readNativeAsset,recoverableNativeError} from './native-asset-read.mjs';
import {nativeRasterJob,NativeRasterizer} from './native-raster.mjs';
import {NATIVE_ORDER_BYTES,compareNativeEntities} from '../../naval/src/native-draw-order.mjs';
const key=r=>r.key??r.file;

/** One shared atlas and bounded sector/raster caches, independent of continent size. */
export class StreamedCoastView extends NativeCoastView{
 urlFor(file){const url=super.urlFor(file);const fidelity=this.manifest?.fidelity;return fidelity&&[fidelity.filename,fidelity.atlas].includes(file)?url.split('?')[0]+'?v='+fidelity.revision:file===this.manifest?.drawOrder?.filename?url.split('?')[0]+'?v='+this.manifest.drawOrder.revision:url;}
 constructor(options={}){super(options);this.sectorCache=new Map();this.sectorPending=new Map();this.sectorFailed=new Set();this.sectorBytes=0;this.sectorRequests=0;this.retryAt=new Map();this.prefetchRejected=new Map();this.now=options.now??(()=>performance.now());this.readConfig=options.readConfig??{};this.rasterOptions=options.rasterOptions??{};}
 get stats(){return {...super.stats,commandBytes:this.sectorBytes,totalCommandBytes:this.manifest?.commandBytes??0,sectors:this.sectorCache.size,sectorPending:this.sectorPending.size,sectorRequests:this.sectorRequests,visibleMissing:this.visibleMissing??0,animationRefreshes:this.animationRefreshes??0,rasterPending:[...this.pending.values()].filter(r=>r.record?.range).length};}
 source(url){
  if(url===this.url&&(!this.sourceRetryAt||this.now()<this.sourceRetryAt))return;this.clear();this.url=url;if(!url)return;const generation=this.generation,controller=new AbortController();this.controllers.add(controller);
  this.loading=(async()=>{let bitmap;try{
   const text=await this.read(url,{credentials:'same-origin',cache:'no-cache',signal:controller.signal},async response=>{if(!response.ok)throw Error('Mainland index unavailable.');return response.text();});if(text.length>2*1048576)throw Error('Mainland index exceeds its budget.');const m=validateStreamManifest(JSON.parse(text));if(generation!==this.generation)return;
   this.manifest=m;this.index=new Map(m.chunks.map(([x,y,sector,start,count])=>[x+':'+y,{x,y,sector,range:[start,count],file:`c${x/256}_${y/256}.png`,width:256,height:256,pixelWidth:256,pixelHeight:256}]));
   for(const [x,y,sector,virtualFloors]of m.fidelity?.virtualChunks??[]){if(this.index.has(x+':'+y))throw Error('Duplicate native virtual chunk.');this.index.set(x+':'+y,{x,y,sector,virtualFloors,range:[0,0],file:'c'+x/256+'_'+y/256+'.png',width:256,height:256,pixelWidth:256,pixelHeight:256});}
   this.water={x:0,y:0,file:m.water.filename,width:m.water.width,height:m.water.height,pixelWidth:m.water.width,pixelHeight:m.water.height};const o=m.overview;this.overview={x:o.x,y:o.y,file:o.filename,width:o.width,height:o.height,pixelWidth:Math.ceil(o.width/o.stride),pixelHeight:Math.ceil(o.height/o.stride)};const factor=Math.min(1,256/this.overview.pixelWidth);this.loadingOverview={...this.overview,key:'overview-preview',pixelWidth:Math.ceil(this.overview.pixelWidth*factor),pixelHeight:Math.ceil(this.overview.pixelHeight*factor),preview:true};
   const blob=await this.read(this.urlFor(m.atlas.filename),{credentials:'same-origin',signal:controller.signal},async image=>{if(!image.ok)throw Error('Mainland atlas unavailable.');return image.blob();});if(blob.size>16*1048576)throw Error('Mainland atlas exceeds its budget.');bitmap=await this.decode(blob);
   if(generation!==this.generation){bitmap.close();return;}if(bitmap.width!==m.atlas.width||bitmap.height!==m.atlas.height)throw Error('Mainland atlas dimensions mismatch.');
   const canvas=new OffscreenCanvas(bitmap.width,bitmap.height),ctx=pixelContext(canvas,{willReadFrequently:true});ctx.drawImage(bitmap,0,0);const pixels=ctx.getImageData(0,0,bitmap.width,bitmap.height).data;this.atlas={width:bitmap.width,height:bitmap.height,pixels,close(){this.pixels=null;}};bitmap.close();bitmap=null;canvas.width=canvas.height=0;
   if(m.fidelity){const d=m.fidelity,blob=await this.read(this.urlFor(d.atlas),{credentials:'same-origin',signal:controller.signal},async response=>{if(!response.ok)throw Error('Native phase atlas unavailable.');const blob=await response.blob();if(blob.size>16*1048576)throw Error('Native phase atlas exceeds its budget.');return blob;});const extra=await this.decode(blob);if(generation!==this.generation){extra.close();return;}try{if(extra.width!==d.width||extra.height!==d.height)throw Error('Native phase atlas dimensions mismatch.');const c=new OffscreenCanvas(extra.width,extra.height),ctx=pixelContext(c,{willReadFrequently:true});ctx.drawImage(extra,0,0);const bytes=ctx.getImageData(0,0,c.width,c.height).data,original=this.atlas.pixels;if(original.length+bytes.length>NATIVE_STREAM_LIMITS.atlasBytes)throw Error('Combined native atlases exceed budget.');this.fidelityOffset=m.atlas.width*m.atlas.height/1024;const combined=new Uint8ClampedArray(original.length+bytes.length);combined.set(original);combined.set(bytes,original.length);this.atlas.pixels=combined;this.atlas.height+=extra.height;if(d.water){this.waterFrames=d.water.frames.map(commands=>{const frame=new OffscreenCanvas(d.water.width,d.water.height),ctx=pixelContext(frame);for(const [x,y,index]of commands)ctx.drawImage(extra,index%32*32,Math.floor(index/32)*32,32,32,x,y,32,32);return frame;});this.waterAnimationBytes=d.water.width*d.water.height*4*this.waterFrames.length;this.bytes+=this.waterAnimationBytes;this.waterPatterns=[];}c.width=c.height=0;}finally{extra.close();}if(generation!==this.generation)return;}
   if(this.pixelAtlas)this.rasterizer=new NativeRasterizer(this.atlas,{...this.rasterOptions,...(this.workerDisabled?{WorkerImpl:null}:{}),onFailure:()=>{this.workerDisabled=true;this.sourceRetryAt=this.now()+1;}});
  }catch(error){bitmap?.close();if(!controller.signal.aborted){this.error=error.message;if(recoverableNativeError(error))this.sourceRetryAt=this.now()+2000;}}finally{this.controllers.delete(controller);if(generation===this.generation)this.loading=null;}})();
 }
 async prepare(url){this.source(url);await this.loading;if(this.error)throw Error(this.error);for(const r of [this.water,this.loadingOverview])if(r)this.load(r);await Promise.all([...this.pending.values()].map(r=>r.promise));if(this.error)throw Error(this.error);}
 read(url,options,consume){return readNativeAsset(this.fetch,url,options,consume,this.readConfig);}
 draw(host,state){
  if(host.overview)return;
  this.source(state.map?.coast?.raster?.url??null);
  const actor=state.crew?.find(a=>a.id===host.selected),visibility=host.floorVisibility??floorVisibility(actor,actor?.worldPosition,host.landClient?.world);
  const geometry=host.landClient?.world?.geometry,underground=visibility.floor>7;
  const cavePolicyChanged=this.underground!==underground||this.landGeometry!==geometry;
  if(this.landGeometry!==geometry){
   this.landGeometry=geometry;this.caveStairs=new Set();
   for(const r of [...(geometry?.index?.stairs??[]),...(geometry?.index?.landings??[])])if(r[9]>7)
    for(let x=Math.floor(r[0]);x<r[0]+r[2];x++)for(let y=Math.floor(r[1]);y<r[1]+r[3];y++)this.caveStairs.add(x+':'+y+':'+r[9]);
  }
  this.underground=underground;this.cutFloor=visibility.first;this.lastFloor=visibility.last;
  const changedItems=(state.worldItems??[]).filter(i=>i.hiddenDraws?.length),itemKey=state.itemMasks?.key??changedItems.map(i=>i.id).sort().join('|'),draws=state.itemMasks?.draws??changedItems.flatMap(i=>i.hiddenDraws),changed=new Map();
  const mark=(sector,index)=>{if(!changed.has(sector))changed.set(sector,new Set());changed.get(sector).add(index);};
  if(itemKey!==this.itemKey){
   const masks=new Map();for(const [sector,index]of draws){if(!masks.has(sector))masks.set(sector,new Set());masks.get(sector).add(index);}
   for(const [sector,indices]of this.itemMasks??[])for(const index of indices)if(!masks.get(sector)?.has(index))mark(sector,index);
   for(const [sector,indices]of masks)for(const index of indices)if(!this.itemMasks?.get(sector)?.has(index))mark(sector,index);
   this.itemKey=itemKey;this.itemMasks=masks;
  }
  const revision=host.landClient?.world?.doorRevision??state.landDoors?.revision??0,doors=host.landClient?.world?.doors??new Map(state.landDoors?.values??[]);
  if(revision!==this.doorRevision||doors!==this.appliedDoors){for(const [sector,data]of this.sectorCache)for(const [index,id,initial]of data.doors??[])if((this.doorStates?.get(id)??Boolean(initial))!==(doors.get(id)??Boolean(initial)))mark(sector,index);this.doorRevision=revision;this.appliedDoors=doors;this.doorStates=new Map(doors);}
  const affected=r=>r?.range&&(cavePolicyChanged&&(!r.availableFloors||r.availableFloors.some(f=>f>7))||[...changed.get(r.sector)??[]].some(i=>i>=r.range[0]&&i<r.range[0]+r.range[1])||r.extraMasks?.some(([sector,index])=>changed.get(sector)?.has(index)));
  for(const [id,e]of this.cache)if(affected(e.record)){e.bitmap.close();this.bytes-=e.bytes;this.cache.delete(id);}
  for(const [id,r]of this.pending)if(affected(r.record)){r.controller.abort();this.pending.delete(id);}
  this.drawn=this.fallbacks=this.streamed=this.visibleMissing=0;
  const {ctx}=host;ctx.save();ctx.fillStyle=this.underground?'#171411':'#174caa';ctx.fillRect?.(0,0,host.width,host.height);ctx.restore();if(!this.manifest||!this.atlas)return;
  const m=this.manifest,scale=host.unit*host.camera.zoom*m.tileSize/32,p=host.project(m.origin?.x??0,m.origin?.y??m.worldHeight,m.floorCommands?LAND_GROUND_HEIGHT:0),plan=this.visibility(host,p,scale);
  // All visible detail is asynchronous. Keep nearby chunks warm once the viewport is complete.
  const overview=plan.coarse?this.overview:this.loadingOverview;this.rasterPriority=new Set(plan.visible.map(key));if(this.prefetchPlan!==plan){this.prefetchRejected.clear();this.prefetchPlan=plan;}
  const complete=plan.visible.every(r=>this.complete(r)),extra=complete?(plan.nearby??[]).slice(0,4):[],wanted=[...new Set([...plan.wanted,...plan.visible,...extra,...(!this.underground&&overview?[overview]:[])])];
  this.wanted=new Set(wanted.map(key));plan.wanted=wanted;
  for(const [id,r]of this.pending)if(!this.wanted.has(id)){r.controller.abort();this.pending.delete(id);this.cancelled++;}
  for(const r of wanted)this.load(r);
  if(this.manifest?.fidelity)for(const r of plan.visible){const cached=this.cache.get(key(r)),rows=this.sectorCache.get(r.sector)?.fidelity;if(cached&&this.now()-(cached.animationAt??0)>=500&&rows&&this.fidelityRows(r,this.sectorCache.get(r.sector)).some(row=>row[2].length>1))this.load(r,true);}
  const sectors=new Set(wanted.map(r=>r.sector));for(const [id,r]of this.sectorPending)if(!sectors.has(id)){r.controller.abort();this.sectorPending.delete(id);}
  ctx.save();ctx.imageSmoothingEnabled=false;
  const water=!this.underground&&this.water&&this.cache.get(this.water.file);
  if(water&&ctx.createPattern){const phase=Math.floor(this.now()/500)%(this.waterFrames?.length??1),pattern=this.waterFrames?(this.waterPatterns[phase]??=ctx.createPattern(this.waterFrames[phase],'repeat')):(water.pattern??=ctx.createPattern(water.bitmap,'repeat'));if(pattern){ctx.save();ctx.translate(p.x,p.y);ctx.scale(scale,scale);ctx.fillStyle=pattern;ctx.fillRect(-p.x/scale,-p.y/scale,host.width/scale,host.height/scale);ctx.restore();}}
  const paint=r=>{const e=this.cache.get(key(r));if(!e)return false;this.cache.delete(key(r));this.cache.set(key(r),e);const x=Math.round(p.x+r.x*scale),y=Math.round(p.y+r.y*scale),w=Math.round(p.x+(r.x+r.width)*scale)-x,h=Math.round(p.y+(r.y+r.height)*scale)-y;this.paintChunk(host,e.bitmap,x,y,w,h,false);return true;};
  if(!this.underground&&!plan.coarse&&overview&&plan.visible.some(r=>!this.complete(r))&&paint(overview))this.fallbacks++;
  for(const r of plan.visible){if(paint(r))this.drawn++;if(!this.complete(r))this.visibleMissing++;}
  ctx.restore();
 }
 fidelityRows(record,sector){const extra=sector?.extraIndices?.get(record.x+':'+record.y)??[];return (sector?.fidelity??[]).filter(r=>r[0]>=record.range[0]&&r[0]<record.range[0]+record.range[1]||extra.includes(r[0]));}
 requested(record){
  if(!record.availableFloors){
   const sector=this.sectorCache.get(record.sector);
   if(sector){
    const extra=sector.extraIndices?.get(record.x+':'+record.y)??[];
    const floors=new Set(sector.floors?.subarray(record.range[0],record.range[0]+record.range[1])??[7]);
    for(const i of extra)floors.add(sector.floors[i]);
    record.availableFloors=[...floors].sort((a,b)=>b-a);
   }
  }
  const available=record.availableFloors??(record.virtualFloors?[...new Set(record.virtualFloors)].sort((a,b)=>b-a):[7]);
  return available.filter(f=>f<=(this.lastFloor??7)&&(!this.underground||f>=this.cutFloor));
 }
 complete(record){const bitmap=this.cache.get(key(record))?.bitmap;return Boolean(bitmap&&(!record.range||!bitmap.covered||this.requested(record).every(f=>bitmap.covered.has(f))));}
 descriptor(record,sector){
  const doorOverrides=new Map(),doorRanks=new Map(),phase=fidelityOverrides(this.fidelityRows(record,sector),this.now(),this.fidelityOffset??0),extraIndices=sector.extraIndices?.get(record.x+':'+record.y)??[],skipCommands=new Set(this.itemMasks?.get(record.sector)??[]);record.extraMasks=extraIndices.flatMap(i=>sector.extraMasks?.has(i)?[sector.extraMasks.get(i)]:[]);for(const i of extraIndices){const mask=sector.extraMasks?.get(i);if(mask&&this.itemMasks?.get(mask[0])?.has(mask[1]))skipCommands.add(i);}
  for(const [i,id,initial,closed,opened]of sector.doors??[]){const open=this.doorStates?.get(id)??Boolean(initial),ranks=sector.orders?.[i*NATIVE_ORDER_BYTES+5]??0;doorOverrides.set(i,open?opened:closed);if(ranks){const pair=ranks-1;doorRanks.set(i,open?pair%5:Math.floor(pair/5));}}
  if(this.underground===false&&sector.orders&&sector.floors&&this.manifest.origin){
   const order=new DataView(sector.orders.buffer,sector.orders.byteOffset,sector.orders.byteLength),origin=this.manifest.origin;
   const filter=i=>{
    const floor=sector.floors[i];if(floor<=7)return;
    const at=i*NATIVE_ORDER_BYTES,x=origin.x+order.getInt16(at,true),y=origin.y-1-order.getInt16(at+2,true);
    if(this.caveStairs?.has(x+':'+y+':'+floor))return;
    const rank=order.getUint8(at+4)&7;
    if(rank>1||this.landGeometry?.walkableCell(x,y,floor)===false)skipCommands.add(i);
   };
   for(let i=record.range[0];i<record.range[0]+record.range[1];i++)filter(i);
   for(const i of extraIndices)filter(i);
  }
  return {...this.manifest.atlas,floors:sector.floors,orders:sector.orders,requestedFloors:this.requested(record),animatedCommands:new Set(this.fidelityRows(record,sector).filter(row=>row[2].length>1).map(row=>row[0])),animationOverrides:phase.sprites,positionOverrides:phase.positions,redraw:phase.redraw,pieceOrders:phase.pieces,extraIndices,doorOverrides,doorRanks,skipCommands};
 }
 compose(record,atlas){
  const sector=this.sectorCache.get(record.sector);if(!sector){this.load(record);return null;}
  const descriptor=this.descriptor(record,sector),job=nativeRasterJob({...atlas,width:descriptor.width},sector.bytes,record,descriptor);let step;do{step=job.next();}while(!step.done);return rasterBitmap(step.value,record,descriptor.requestedFloors);
 }
 paintChunk(host,bitmap,x,y,w,h,temporary){
  if(!bitmap.layers)return super.paintChunk(host,bitmap,x,y,w,h);
  const layers=bitmap.layers.filter(l=>l.floor>=(this.cutFloor??0)&&l.floor<=(this.lastFloor??15)&&(l.bitmap||l.nativeOrder?.redraw));
  const paint=(layer,ctx=host.ctx)=>{if(layer.bitmap)ctx.drawImage(layer.bitmap,x+(layer.x??0)*w/bitmap.width,y+(layer.y??0)*h/bitmap.height,(layer.width??bitmap.width)*w/bitmap.width,(layer.height??bitmap.height)*h/bitmap.height);};
  if(!host.nativeFloorItems){for(const layer of layers)paint(layer);return false;}
  layers.forEach((layer,index)=>host.nativeFloorItems.push({floor:layer.floor,nativeOrder:layer.nativeOrder,maskLight:host.worldLights?ctx=>paint(layer,ctx):undefined,layer:layer.nativeOrder&&!layer.nativeOrder.base?0:-Infinity,depth:layer.nativeOrder&&!layer.nativeOrder.base?0:-Infinity,covers:(sx,sy)=>{if(!layer.alpha||layer.nativeOrder?.base)return false;const px=Math.floor((sx-x)*bitmap.width/w-layer.x),py=Math.floor((sy-y)*bitmap.height/h-layer.y);return px>=0&&py>=0&&px<layer.width&&py<layer.height&&Boolean(layer.alpha[(py*layer.width+px)>>3]&(1<<((py*layer.width+px)&7)));},draw:()=>{paint(layer);if(temporary&&index===layers.length-1)bitmap.close();}}));
  return layers.length>0;
 }
 load(record,refresh=false){
  const id=key(record);if(record.range&&this.plan?.nextSide<this.plan?.side)return;
  if(!refresh&&this.complete(record)||this.pending.has(id)||this.failed.has(id)||this.now()<(this.retryAt.get(id)??0)||this.pending.size>=2||!this.rasterPriority?.has(id)&&this.prefetchRejected.has(id)&&this.prefetchRejected.get(id)===this.plan)return;
  if(record.range&&!this.sectorCache.has(record.sector)){this.loadSector(record);return;}if(record.range&&!this.atlas)return;
  const generation=this.generation,controller=new AbortController(),request={controller,record};this.controllers.add(controller);this.pending.set(id,request);
  request.promise=(async()=>{let bitmap;try{
   if(record.range){
    const sector=this.sectorCache.get(record.sector);this.sectorCache.delete(record.sector);this.sectorCache.set(record.sector,sector);
    if(!this.pixelAtlas)bitmap=await this.bake(record,this.atlas);
    else{
     const descriptor=this.descriptor(record,sector),previous=refresh&&sector.orders&&this.complete(record)?this.cache.get(id)?.bitmap:null;
     if(previous?.layers)descriptor.reuseGroups=new Set(previous.layers.map(l=>l.groupKey).filter(k=>k!==undefined));
     const result=await this.rasterizer.run(sector.bytes,record,descriptor,controller.signal);
     if(controller.signal.aborted||generation!==this.generation||descriptor.reuseGroups?.size&&this.cache.get(id)?.bitmap!==previous)return;
     bitmap=rasterBitmap(result,record,descriptor.requestedFloors,previous);
    }this.localChunks++;
   }else{
    this.pngRequests++;const blob=await this.read(this.urlFor(record.file),{credentials:'same-origin',signal:controller.signal},async response=>{if(!response.ok)throw Error('Native image unavailable.');const blob=await response.blob();if(blob.size>(record.file==='overview.png'?4*1048576:524288))throw Error('Native image exceeds its budget.');return blob;});bitmap=await this.decode(blob);
    if(record.preview){if(bitmap.width!==this.overview.pixelWidth||bitmap.height!==this.overview.pixelHeight)throw Error('Invalid native overview dimensions.');const canvas=new OffscreenCanvas(record.pixelWidth,record.pixelHeight),ctx=pixelContext(canvas);ctx.imageSmoothingEnabled=false;ctx.drawImage(bitmap,0,0,record.pixelWidth,record.pixelHeight);bitmap.close();canvas.close=()=>{canvas.width=canvas.height=0;};bitmap=canvas;}
   }
   const bytes=bitmap.byteLength??bitmap.width*bitmap.height*4;
   if(generation!==this.generation||controller.signal.aborted){bitmap.close();return;}
   if(bitmap.width===record.pixelWidth&&bitmap.height===record.pixelHeight&&record.range&&bytes>this.byteBudget&&this.rasterPriority?.has(id)&&this.plan.side>16){
    this.reduceRasterDetail();bitmap.close();return;
   }
   if(bitmap.width!==record.pixelWidth||bitmap.height!==record.pixelHeight||bytes>this.byteBudget)throw Error('Invalid native image dimensions.');
   const protectedImage=!record.range||this.rasterPriority?.has(id),evictable=[...this.cache].filter(([k])=>!this.wanted?.has(k)).reduce((sum,[,e])=>sum+e.bytes,0);
   if(!protectedImage&&this.bytes+bytes-evictable>this.byteBudget){bitmap.close();bitmap=null;this.prefetchRejected.set(id,this.plan);return;}
   const previous=this.cache.get(id);bitmap.commit?.();if(previous){previous.bitmap.close();this.bytes-=previous.bytes;this.cache.delete(id);}
   while((this.bytes+bytes>this.byteBudget||this.cache.size>=128)&&this.cache.size){const entries=[...this.cache],old=entries.find(([k])=>!this.wanted?.has(k))??entries.find(([k])=>!this.rasterPriority?.has(k)&&k!==this.water?.file&&k!==key(this.loadingOverview??{}))??entries.find(([k])=>k!==this.water?.file&&k!==key(this.loadingOverview??{}))??entries[0];
    // Ordered sprite layers can cost more than a flat chunk. Keep the whole viewport resident.
    if(this.rasterPriority?.has(old[0]))this.reduceRasterDetail();
    old[1].bitmap.close();this.bytes-=old[1].bytes;this.cache.delete(old[0]);this.evictions++;}
   if(refresh)this.animationRefreshes=(this.animationRefreshes??0)+1;this.cache.set(id,{bitmap,bytes,record,animationAt:this.now()});this.bytes+=bytes;bitmap=null;this.retryAt.delete(id);if(!this.retryAt.size&&!this.sectorFailed.size&&!this.failed.size)this.error=null;
  }catch(error){bitmap?.close();if(generation===this.generation&&!controller.signal.aborted){if(recoverableNativeError(error))this.retryAt.set(id,this.now()+2000);else this.failed.add(id);this.error=error.message;}}
  finally{this.controllers.delete(controller);if(this.pending.get(id)===request)this.pending.delete(id);if(generation===this.generation)this.pump();}})();
 }
 reduceRasterDetail(){if(this.plan)this.plan.nextSide=Math.max(16,Math.floor(this.plan.side*.75/16)*16);}
 loadSector(record){

  if(!this.atlas||this.sectorCache.has(record.sector))return;
  const id=record.sector;if(this.sectorPending.has(id)||this.sectorFailed.has(id)&&this.now()<(this.retryAt.get("sector:"+id)??Infinity)||this.sectorPending.size>=2)return;
  const generation=this.generation,controller=new AbortController(),request={controller};this.sectorPending.set(id,request);this.controllers.add(controller);this.sectorRequests++;
  request.promise=(async()=>{try{
   const packet=await readNativeSector(this.manifest,id,(...args)=>this.read(...args),file=>this.urlFor(file),controller.signal);if(generation!==this.generation)return;const {cost}=packet;if(cost>NATIVE_STREAM_LIMITS.commandCache)throw Error('Native ordered sector exceeds command cache.');
   const wanted=new Set([...(this.plan?.wanted??[]),...(this.plan?.visible??[])].map(r=>r.sector));while(this.sectorBytes+cost>NATIVE_STREAM_LIMITS.commandCache&&this.sectorCache.size){const old=[...this.sectorCache.keys()].find(k=>!wanted.has(k))??this.sectorCache.keys().next().value;this.sectorBytes-=this.sectorCache.get(old).cost;this.sectorCache.delete(old);}this.sectorCache.set(id,packet);this.sectorBytes+=cost;this.sectorFailed.delete(id);this.retryAt.delete("sector:"+id);if(!this.sectorFailed.size&&!this.retryAt.size&&!this.failed.size)this.error=null;
  }catch(error){if(generation===this.generation&&!controller.signal.aborted){this.sectorFailed.add(id);if(recoverableNativeError(error))this.retryAt.set("sector:"+id,this.now()+2000);this.error=error.message;}}finally{this.controllers.delete(controller);if(this.sectorPending.get(id)===request)this.sectorPending.delete(id);if(generation===this.generation)this.pump();}})();
 }
 clear(){for(const frame of this.waterFrames??[])frame.width=frame.height=0;this.waterFrames=this.waterPatterns=null;this.waterAnimationBytes=0;this.rasterizer?.dispose();this.rasterizer=null;super.clear();this.retryAt?.clear();this.prefetchRejected?.clear();this.sourceRetryAt=0;this.loadingOverview=null;this.rasterPriority=this.prefetchPlan=null;this.itemKey=null;this.itemMasks=null;this.appliedDoors=this.doorRevision=this.cutFloor=this.lastFloor=this.doorStates=null;this.cacheCostScale=1;this.sectorCache?.clear();this.sectorPending?.clear();this.sectorFailed?.clear();this.sectorBytes=0;}
}

function rasterBitmap(result,record,requestedFloors,previous){
 // Borrow static canvases until admission commits; rejected refreshes must leave the old raster intact.
 const layers=[],borrowed=new Set(),prior=new Map(previous?.layers.map(l=>[l.groupKey,l]));
 try{for(const {pixels,reuse,...l}of result){if(reuse!==undefined){const layer=prior.get(reuse);if(!layer)throw Error('Native animation group is no longer resident.');layers.push(layer);borrowed.add(layer);continue;}let bitmap,alpha;if(l.width&&l.height){bitmap=new OffscreenCanvas(l.width,l.height);pixelContext(bitmap).putImageData(new ImageData(pixels,l.width,l.height),0,0);bitmap.close=()=>{bitmap.width=bitmap.height=0;};if(l.nativeOrder&&!l.nativeOrder.base){alpha=new Uint8Array(Math.ceil(l.width*l.height/8));for(let i=0;i<l.width*l.height;i++)if(pixels[i*4+3]>20)alpha[i>>3]|=1<<(i&7);}}layers.push({...l,bitmap,alpha});}}
 catch(error){for(const l of layers)if(!borrowed.has(l))l.bitmap?.close();throw error;}
 layers.sort((a,b)=>b.floor-a.floor||compareNativeEntities(a,b));
 return {width:record.pixelWidth,height:record.pixelHeight,layers,covered:new Set(requestedFloors),byteLength:layers.reduce((sum,l)=>sum+l.width*l.height*4+(l.alpha?.byteLength??0)+(l.nativeOrder?128:0)+(l.groupKey===undefined?0:16+l.groupKey.length*2),0),commit(){if(previous&&borrowed.size){previous.layers=previous.layers.filter(l=>!borrowed.has(l));borrowed.clear();}previous=null;},close(){for(const l of this.layers)if(!borrowed.has(l))l.bitmap?.close();this.layers=[];borrowed.clear();previous=null;}};
}
