import {pixelContext} from '../../naval/src/pixel-canvas.mjs';
import {LAND_GROUND_HEIGHT} from '../../naval/src/land-surfaces.mjs';
import {validateNativeAtlas,validateAtlasCommands,sampleNativeAtlasChunk} from './native-atlas.mjs';
import {validateCoastWorldDescriptor} from './coast-world.mjs';
const finite=(n,min,max)=>Number.isFinite(n)&&n>=min&&n<=max;
const cacheKey=r=>r.key??r.file;
export function validateNativeManifest(value){
 if(!value||value.version!==1||value.chunkSize!==256||value.pixelsPerTile!==32||!finite(value.tileSize,1,6)||!finite(value.worldHeight,128,2048)||value.floors?.length!==2||value.floors[0]!==0||value.floors[1]!==7||!Array.isArray(value.chunks)||value.chunks.length>1200)throw Error('Invalid native surface manifest.');
 for(const r of value.chunks)if(!Array.isArray(r)||r.length!==3||!finite(r[0],-32768,32768)||!finite(r[1],-32768,32768)||r[0]%256||r[1]%256||r[2]!==`c${r[0]/256}_${r[1]/256}.png`)throw Error('Invalid native surface chunk.');
 const o=value.overview;if(o&&(o.filename!=='overview.png'||![8,16].includes(o.stride)||![o.x,o.y].every(n=>finite(n,-32768,32768))||!finite(o.width,1,16384)||!finite(o.height,1,16384)||Math.ceil(o.width/o.stride)*Math.ceil(o.height/o.stride)*4>8*1048576))throw Error('Invalid native surface overview.');
 if(value.origin&&(!finite(value.origin.x,-2048,2048)||!finite(value.origin.y,0,2048)||Object.keys(value.origin).length!==2))throw Error('Invalid native surface origin.');
 const water=value.water;if(water&&(water.filename!=='water.png'||![water.width,water.height].every(n=>finite(n,32,256)&&n%32===0)))throw Error('Invalid native sea pattern.');
 if(value.atlas)validateNativeAtlas(value.atlas,value.chunks.length);
 if(value.world)validateCoastWorldDescriptor(value.world);
 return value;
}

/** Nearby precomposed original sprites; at most two requests and 8 MiB of decoded images. */
export class NativeCoastView{
 constructor({fetchImpl=globalThis.fetch.bind(globalThis),decode=blob=>createImageBitmap(blob),bake,byteBudget=8*1048576}={}){
  this.pixelAtlas=!bake;this.bake=bake??this.compose.bind(this);this.localChunks=0;this.pngRequests=0;
  this.fetch=fetchImpl;this.decode=decode;this.byteBudget=byteBudget;this.cache=new Map();this.pending=new Map();this.controllers=new Set();this.failed=new Set();this.bytes=0;this.generation=0;this.drawn=0;this.cancelled=0;this.plans=0;this.examined=0;this.evictions=0;
 }
 get stats(){const atlasBytes=this.atlas?this.atlas.width*this.atlas.height*4:0;return {bitmaps:this.cache.size,bytes:this.bytes,atlasBytes,commandBytes:this.commands?.byteLength??0,totalImageBytes:this.bytes+atlasBytes,detailPixels:this.plan?.side??256,coarse:this.plan?.coarse??false,streamed:this.streamed??0,localChunks:this.localChunks,pngRequests:this.pngRequests,pending:this.pending.size,chunks:this.manifest?.chunks.length??0,drawn:this.drawn,fallbacks:this.fallbacks??0,cancelled:this.cancelled,plans:this.plans,examined:this.examined,evictions:this.evictions,error:this.error??null};}
 compose(record,atlas,commands,descriptor){
  const canvas=new OffscreenCanvas(record.pixelWidth,record.pixelHeight),ctx=pixelContext(canvas),pixels=sampleNativeAtlasChunk(atlas.pixels,descriptor.width,commands,record.range,record.pixelWidth,descriptor);
  ctx.putImageData(new ImageData(pixels,record.pixelWidth,record.pixelHeight),0,0);
  canvas.close=()=>{canvas.width=canvas.height=0;};return canvas;
 }
 urlFor(file){return this.url.slice(0,this.url.lastIndexOf('/')+1)+file+(this.manifest?.atlas?'?v='+this.manifest.atlas.revision:'');}
 async prepare(url){this.source(url);await this.loading;if(this.error)throw Error(this.error);for(const r of [this.water,this.overview])if(r)this.load(r);await Promise.all([...this.pending.values()].map(r=>r.promise));if(this.error)throw Error(this.error);}
 source(url){
  if(url===this.url)return;this.clear();this.url=url;if(!url)return;
  const generation=this.generation,controller=new AbortController();this.controllers.add(controller);
  this.loading=(async()=>{try{
   const r=await this.fetch(url,{credentials:'same-origin',cache:'no-cache',signal:controller.signal});if(!r.ok)throw Error('Native coast manifest unavailable.');const text=await r.text();if(text.length>262144)throw Error('Native coast manifest exceeds its budget.');
   const manifest=validateNativeManifest(JSON.parse(text));if(generation!==this.generation)return;this.manifest=manifest;this.index=new Map(manifest.chunks.map(([x,y,file],i)=>[x+':'+y,{x,y,file,width:256,height:256,pixelWidth:256,pixelHeight:256,...(manifest.atlas?{range:manifest.atlas.ranges[i]}:{})}]));
   if(manifest.water){const w=manifest.water;this.water={x:0,y:0,file:w.filename,width:w.width,height:w.height,pixelWidth:w.width,pixelHeight:w.height};}
   if(manifest.overview){const o=manifest.overview;this.overview={x:o.x,y:o.y,file:o.filename,width:o.width,height:o.height,pixelWidth:Math.ceil(o.width/o.stride),pixelHeight:Math.ceil(o.height/o.stride)};}
   if(manifest.atlas){
    const a=manifest.atlas,read=async(file,limit)=>{const response=await this.fetch(this.urlFor(file),{credentials:'same-origin',cache:'default',signal:controller.signal});if(!response.ok)throw Error('Native atlas unavailable.');const blob=await response.blob();if(blob.size>limit)throw Error('Native atlas exceeds its budget.');return blob;};
    const [blob,binary]=await Promise.all([read(a.filename,8*1048576),read(a.commands,2*1048576)]),bitmap=await this.decode(blob);
    try{const commands=validateAtlasCommands(new Uint8Array(await binary.arrayBuffer()),a);if(generation!==this.generation||controller.signal.aborted){bitmap.close();return;}if(bitmap.width!==a.width||bitmap.height!==a.height)throw Error('Invalid native atlas dimensions.');
     if(this.pixelAtlas){const canvas=new OffscreenCanvas(a.width,a.height),ctx=pixelContext(canvas,{willReadFrequently:true});ctx.drawImage(bitmap,0,0);const pixels=ctx.getImageData(0,0,a.width,a.height).data;bitmap.close();canvas.width=canvas.height=0;this.atlas={width:a.width,height:a.height,pixels,close(){this.pixels=null;}};}else this.atlas=bitmap;this.commands=commands;
    }catch(error){bitmap.close();throw error;}
   }
  }catch(error){if(!controller.signal.aborted)this.error=error.message;}finally{this.controllers.delete(controller);if(generation===this.generation)this.loading=null;}})();
 }
 load(record){
  const key=cacheKey(record);if(this.cache.has(key)||this.pending.has(key)||this.failed.has(key)||this.pending.size>=2)return;
  const generation=this.generation,controller=new AbortController(),request={controller};this.controllers.add(controller);this.pending.set(key,request);
  let asynchronous=false;request.promise=(async()=>{try{
   let bitmap;
   if(record.range){if(!this.atlas)return;const composed=this.bake(record,this.atlas,this.commands,this.manifest.atlas);if(typeof composed?.then==='function'){asynchronous=true;bitmap=await composed;}else bitmap=composed;this.localChunks++;}
   else{asynchronous=true;this.pngRequests++;const response=await this.fetch(this.urlFor(record.file),{credentials:'same-origin',cache:'default',signal:controller.signal});if(!response.ok)throw Error('Native coast image unavailable.');const blob=await response.blob();if(blob.size>(record.file==='overview.png'?4*1048576:524288))throw Error('Native coast image exceeds its budget.');bitmap=await this.decode(blob);}
   const bytes=bitmap.byteLength??bitmap.width*bitmap.height*4;
   if(generation!==this.generation||controller.signal.aborted){bitmap.close();return;}
   if(bitmap.width!==record.pixelWidth||bitmap.height!==record.pixelHeight||bytes>this.byteBudget){bitmap.close();throw Error('Invalid native coast image dimensions.');}
   while(this.bytes+bytes>this.byteBudget&&this.cache.size){const entries=[...this.cache],oldest=entries.find(([file])=>!this.wanted?.has(file))??entries.find(([file])=>file!==this.water?.file&&file!==this.overview?.file)??entries[0], [old,value]=oldest;value.bitmap.close();this.bytes-=value.bytes;this.cache.delete(old);this.evictions++;}
   this.cache.set(key,{bitmap,bytes});this.bytes+=bytes;
  }catch(error){if(generation===this.generation&&!controller.signal.aborted){this.failed.add(key);this.error=error.message;}}finally{this.controllers.delete(controller);if(this.pending.get(key)===request)this.pending.delete(key);if(asynchronous&&generation===this.generation)this.pump();}})();
 }
 pump(){if(this.manifest?.atlas&&!this.atlas)return;for(const record of this.plan?.wanted??[])this.load(record);}
 visibility(host,p,scale){
  const left=Math.floor(-p.x/scale/256),top=Math.floor(-p.y/scale/256),right=Math.floor(((host.width-p.x)/scale-1e-7)/256),bottom=Math.floor(((host.height-p.y)/scale-1e-7)/256);
  // Small density steps retain screen detail without rebaking for every fractional zoom change.
  const packed=Boolean(this.atlas),requestedSide=packed?Math.min(256,Math.max(16,Math.ceil(scale*(host.dpr??1)*16)*16)):256;
  const previous=this.plan,sameView=previous&&previous.left===left&&previous.top===top&&previous.right===right&&previous.bottom===bottom&&previous.requestedSide===requestedSide;
  const side=sameView?Math.min(requestedSide,previous.nextSide??previous.side):requestedSide;
  const reserved=(!packed?(this.overview?.pixelWidth??0)*(this.overview?.pixelHeight??0)*4:0)+(this.water?.pixelWidth??0)*(this.water?.pixelHeight??0)*4,detailLimit=Math.max(1,Math.floor((this.byteBudget-reserved)/(side*side*4*(this.cacheCostScale??1))));
  if(sameView&&previous.detailLimit===detailLimit&&previous.side===side)return previous;
  const visible=[],nearby=[];let coarse=false;this.plans++;
  {
   const accept=r=>{const x=r.x/256,y=r.y/256;if(x<left-1||x>right+1||y<top-1||y>bottom+1)return;const image=packed&&side<256?{...r,key:r.file+'@'+side,pixelWidth:side,pixelHeight:side}:r;(x>=left&&x<=right&&y>=top&&y<=bottom?visible:nearby).push(image);};
   // Bound wide viewport queries by the manifest size; local views use direct grid lookups.
   if((right-left+3)*(bottom-top+3)>this.index.size){for(const r of this.index.values()){this.examined++;accept(r);}}
   else for(let x=left-1;x<=right+1;x++)for(let y=top-1;y<=bottom+1;y++){this.examined++;const r=this.index.get(x*256+':'+y*256);if(r)accept(r);}
   if(!packed&&visible.length>detailLimit&&this.overview){coarse=true;visible.length=nearby.length=0;visible.push(this.overview);}
  }
  const cx=(host.width/2-p.x)/scale,cy=(host.height/2-p.y)/scale,distance=r=>(r.x+r.width/2-cx)**2+(r.y+r.height/2-cy)**2;
  visible.sort((a,b)=>distance(a)-distance(b));nearby.sort((a,b)=>distance(a)-distance(b));
  const wanted=[...new Set([this.water,...(!packed||coarse?[this.overview]:[]),...visible.slice(0,packed&&!coarse?detailLimit:visible.length)].filter(Boolean))];
  this.wanted=new Set(wanted.map(cacheKey));
  return this.plan={left,top,right,bottom,requestedSide,side,detailLimit,visible,nearby,coarse,wanted,neighbour:!coarse&&visible.length<detailLimit?nearby[0]:null,prefetch:null};
 }
 draw(host,state){
  if(host.overview)return;
  this.source(state.map?.coast?.raster?.url??null);this.drawn=this.fallbacks=this.streamed=0;
  const {ctx}=host;ctx.save();ctx.fillStyle=this.underground?'#171411':'#174caa';ctx.fillRect?.(0,0,host.width,host.height);ctx.restore();if(!this.manifest||this.manifest.atlas&&!this.atlas)return;
  const m=this.manifest,scale=host.unit*host.camera.zoom*m.tileSize/32,p=host.project(m.origin?.x??0,m.origin?.y??m.worldHeight,m.floorCommands?LAND_GROUND_HEIGHT:0),plan=this.visibility(host,p,scale),{visible,coarse,wanted,neighbour}=plan;
  // Replace stale detail when full, but reserve enough room for every visible chunk.
  if(neighbour&&!plan.prefetch&&visible.every(r=>this.cache.has(cacheKey(r)))){plan.prefetch=neighbour;wanted.push(neighbour);this.wanted.add(cacheKey(neighbour));}
  for(const [key,request] of this.pending)if(!this.wanted.has(key)){request.controller.abort();this.cancelled++;this.pending.delete(key);}
  for(const r of wanted)this.load(r);
  ctx.save();ctx.imageSmoothingEnabled=false;
  const water=!this.underground&&this.water&&this.cache.get(this.water.file);
  if(water&&ctx.createPattern){
   const pattern=water.pattern??=(ctx.createPattern(water.bitmap,'repeat'));if(pattern){ctx.save();ctx.translate(p.x,p.y);ctx.scale(scale,scale);ctx.fillStyle=pattern;ctx.fillRect(-p.x/scale,-p.y/scale,host.width/scale,host.height/scale);ctx.restore();}
  }
  const draw=r=>{const key=cacheKey(r),cached=this.cache.get(key);let bitmap=cached?.bitmap,temporary=false;
   if(!bitmap&&r.range&&this.atlas&&!this.wanted.has(key)){bitmap=this.bake(r,this.atlas,this.commands,m.atlas);this.localChunks++;temporary=true;this.streamed++;}
   if(!bitmap)return false;if(cached){this.cache.delete(key);this.cache.set(key,cached);}
   const x=Math.round(p.x+r.x*scale),y=Math.round(p.y+r.y*scale),w=Math.round(p.x+(r.x+r.width)*scale)-x,h=Math.round(p.y+(r.y+r.height)*scale)-y;const deferred=this.paintChunk(host,bitmap,x,y,w,h,temporary);if(temporary&&!deferred)bitmap.close();return true;};
  if(!this.atlas&&!coarse&&this.overview&&visible.some(r=>!this.cache.has(cacheKey(r)))&&draw(this.overview))this.fallbacks++;
  for(const r of visible)if(draw(r))this.drawn++;
  ctx.restore();
 }
 paintChunk(host,bitmap,x,y,w,h){host.ctx.drawImage(bitmap,x,y,w,h);return false;}

 clear(){this.generation++;for(const controller of this.controllers)controller.abort();this.controllers.clear();for(const value of this.cache.values())value.bitmap.close();this.atlas?.close();this.atlas=this.commands=null;this.cache.clear();this.pending.clear();this.failed.clear();this.manifest=this.index=this.overview=this.water=this.wanted=this.loading=this.plan=null;this.error=null;this.bytes=0;}
 dispose(){this.clear();this.url=null;}
}
