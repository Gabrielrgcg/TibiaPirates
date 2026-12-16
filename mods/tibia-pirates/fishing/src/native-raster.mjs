import {sampleNativeAtlasChunkJob} from './native-atlas.mjs';
import {NATIVE_ORDER_BYTES,compareNativeEntities} from '../../naval/src/native-draw-order.mjs';

/** Produce exact native pixels, cropping transparent margins without changing sampling. */
export function* nativeRasterJob(atlas,bytes,record,descriptor){
 if(descriptor.orders)return yield* orderedRasterJob(atlas,bytes,record,descriptor);
 const side=record.pixelWidth,layers=[];
 for(const floor of descriptor.requestedFloors){
  const pixels=yield* sampleNativeAtlasChunkJob(atlas.pixels,atlas.width,bytes,record.range,side,{...descriptor,minFloor:floor,maxFloor:floor});
  let left=side,top=side,right=0,bottom=0;
  for(let y=0;y<side;y++){for(let x=0;x<side;x++)if(pixels[(y*side+x)*4+3]){left=Math.min(left,x);top=Math.min(top,y);right=Math.max(right,x+1);bottom=y+1;}yield;}
  const width=Math.max(0,right-left),height=Math.max(0,bottom-top),data=new Uint8ClampedArray(width*height*4);
  for(let y=0;y<height;y++){data.set(pixels.subarray(((top+y)*side+left)*4,((top+y)*side+right)*4),y*width*4);yield;}
  layers.push({floor,x:width?left:0,y:height?top:0,width,height,pixels:data});
 }
 return layers;
}
function* orderedRasterJob(atlas,bytes,record,descriptor){
 const side=record.pixelWidth,scale=side/256,draws=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),orders=new DataView(descriptor.orders.buffer,descriptor.orders.byteOffset,descriptor.orders.byteLength),groups=new Map(),visible=new Set(descriptor.requestedFloors);
 const rank=i=>descriptor.doorRanks?.get(i)??orders.getUint8(i*NATIVE_ORDER_BYTES+4),stack=i=>orders.getUint16(i*NATIVE_ORDER_BYTES+6,true),tileX=i=>orders.getInt16(i*NATIVE_ORDER_BYTES,true),tileY=i=>orders.getInt16(i*NATIVE_ORDER_BYTES+2,true);
 for(let n=0,count=record.range[1],extra=descriptor.extraIndices??[];n<count+extra.length;n++){const i=n<count?record.range[0]+n:extra[n-count];
  const floor=descriptor.floors[i];if(!visible.has(floor)||descriptor.skipCommands?.has(i))continue;
  const at=i*NATIVE_ORDER_BYTES,x=orders.getInt16(at,true),y=orders.getInt16(at+2,true),r=rank(i),base=r>=8,phase=r===4?2:0,s=stack(i),id=base?floor+':base':[floor,x,y,r,s].join(':');
  let group=groups.get(id);if(!group){group={groupKey:id,floor,nativeOrder:base?{base:true}:{x,y,phase,rank:r,stack:r===3&&s?-s:s},indices:[],left:Infinity,top:Infinity,right:0,bottom:0};groups.set(id,group);if(groups.size>2048)throw Error('Native ordered layer budget exceeded.');}if(descriptor.animatedCommands?.has(i))group.animated=true;
  if(descriptor.redraw?.has(i))group.nativeOrder.redraw=descriptor.redraw.get(i);group.indices.push(i);const px=draws.getInt16(i*6,true),py=draws.getInt16(i*6+2,true),shift=descriptor.positionOverrides?.get(i)??0;group.left=Math.min(group.left,Math.ceil((Math.max(0,px)+shift)*scale-.5));group.top=Math.min(group.top,Math.ceil((Math.max(0,py)+shift)*scale-.5));group.right=Math.max(group.right,Math.ceil((Math.min(256,px+32)+shift)*scale-.5));group.bottom=Math.max(group.bottom,Math.ceil((Math.min(256,py+32)+shift)*scale-.5));yield;
 }
 const layers=[];
 for(const g of groups.values()){
  if(descriptor.reuseGroups?.has(g.groupKey)&&!g.animated){layers.push({reuse:g.groupKey});continue;}
  const region={x:g.left,y:g.top,width:Math.max(0,g.right-g.left),height:Math.max(0,g.bottom-g.top)};if(!region.width||!region.height)continue;
  g.indices.sort((a,b)=>(rank(a)&7)-(rank(b)&7)||(tileX(a)+tileY(a))-(tileX(b)+tileY(b))||tileX(a)-tileX(b)||((rank(a)&7)===3?stack(b)-stack(a):stack(a)-stack(b))||(descriptor.pieceOrders?.get(a)??orders.getUint16(a*NATIVE_ORDER_BYTES+8,true))-(descriptor.pieceOrders?.get(b)??orders.getUint16(b*NATIVE_ORDER_BYTES+8,true)));
  const pixels=yield* sampleNativeAtlasChunkJob(atlas.pixels,atlas.width,bytes,record.range,side,{...descriptor,indices:g.indices,region});
  let left=region.width,top=region.height,right=0,bottom=0;
  for(let y=0;y<region.height;y++){for(let x=0;x<region.width;x++)if(pixels[(y*region.width+x)*4+3]){left=Math.min(left,x);top=Math.min(top,y);right=Math.max(right,x+1);bottom=y+1;}yield;}
  const width=Math.max(0,right-left),height=Math.max(0,bottom-top);if(!width||!height){if(g.nativeOrder.redraw||g.animated)layers.push({groupKey:g.groupKey,floor:g.floor,nativeOrder:g.nativeOrder,x:0,y:0,width:0,height:0,pixels:new Uint8ClampedArray()});continue;}const data=new Uint8ClampedArray(width*height*4);
  for(let y=0;y<height;y++){data.set(pixels.subarray(((top+y)*region.width+left)*4,((top+y)*region.width+right)*4),y*width*4);yield;}
  layers.push({groupKey:g.groupKey,floor:g.floor,nativeOrder:g.nativeOrder,x:region.x+left,y:region.y+top,width,height,pixels:data});
 }
 layers.sort((a,b)=>(b.floor??0)-(a.floor??0)||compareNativeEntities(a,b));return layers;
}
const aborted=()=>new DOMException('Raster cancelled','AbortError');
export class NativeRasterizer{
 constructor(atlas,{WorkerImpl=globalThis.Worker,onFailure=()=>{}}={}){
  this.atlas=atlas;this.jobs=new Map();this.serial=0;this.inflight=new Set();this.queue=[];
  if(WorkerImpl){try{const worker=this.worker=new WorkerImpl(new URL('./native-raster-worker.mjs',import.meta.url),{type:'module'});worker.onmessage=({data})=>{this.inflight.delete(data.id);const job=this.jobs.get(data.id);if(job){this.jobs.delete(data.id);job.cleanup();data.error?job.reject(Error(data.error)):data.cancelled?job.reject(aborted()):job.resolve(data.layers);}this.pump();};worker.onerror=()=>{this.dispose();onFailure();};worker.postMessage({atlas:{width:atlas.width,pixels:atlas.pixels}},[atlas.pixels.buffer]);atlas.pixels=null;}catch{this.worker?.terminate();this.worker=null;}}
 }
 run(bytes,record,descriptor,signal){
  signal?.throwIfAborted();
  if(!this.worker)return this.cooperative(bytes,record,descriptor,signal);
  if(this.queue.length>=2)return Promise.reject(Error('Native raster queue exceeds its budget.'));
  return new Promise((resolve,reject)=>{const id=++this.serial,cancel=()=>{this.jobs.delete(id);this.queue=this.queue.filter(v=>v.id!==id);if(this.inflight.has(id))this.worker?.postMessage({cancel:id});cleanup();reject(aborted());},cleanup=()=>signal?.removeEventListener('abort',cancel);signal?.addEventListener('abort',cancel,{once:true});this.jobs.set(id,{resolve,reject,cleanup});this.queue.push({id,bytes,record,descriptor});this.pump();});
 }
 pump(){while(this.worker&&this.inflight.size<2&&this.queue.length){const data=this.queue.shift();if(!this.jobs.has(data.id))continue;this.inflight.add(data.id);this.worker.postMessage(data);}}
 async cooperative(bytes,record,descriptor,signal){
  const job=nativeRasterJob(this.atlas,bytes,record,descriptor);
  try{for(;;){signal?.throwIfAborted();const deadline=performance.now()+2;let step;do{step=job.next();if(step.done)return step.value;}while(performance.now()<deadline);await new Promise(resolve=>setTimeout(resolve,0));}}finally{job.return();}
 }
 dispose(){this.worker?.terminate();this.worker=null;for(const job of this.jobs.values()){job.cleanup();job.reject(aborted());}this.jobs.clear();this.inflight.clear();this.queue=[];}
}
