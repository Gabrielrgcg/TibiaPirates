export const NATIVE_ORDER_BYTES=10;
export const nativeCategory=flags=>flags&1?0:flags&2?1:flags&4?2:flags&8?4:3;
export function validateNativeOrder(bytes,count){
 if(bytes.byteLength!==count*NATIVE_ORDER_BYTES)throw Error('Invalid native order length.');
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 for(let i=0;i<bytes.length;i+=NATIVE_ORDER_BYTES){const rank=view.getUint8(i+4);if(view.getInt16(i,true)<-32||view.getInt16(i,true)>2048||view.getInt16(i+2,true)<-32||view.getInt16(i+2,true)>2048||![0,1,2,3,4,8,9].includes(rank)||view.getUint8(i+5)>25)throw Error('Invalid native tile order.');}
 return view;
}
export function nativeEntityOrder(point,manifest,{creature=true,flags=0,stack=0,width=1,height=1}={}){
 if(!manifest?.drawOrder||!point)return undefined;
 const rank=nativeCategory(flags);return {x:Math.floor(point.x-manifest.origin.x),y:Math.floor(manifest.origin.y-point.y),phase:creature?1:rank===4?2:0,rank:creature?0:rank,stack:rank===3&&stack?-stack:stack,...(!creature&&flags&(1<<26)&&width*height>1?{redraw:[width,height]}:{})};
}
export function compareNativeEntities(a,b){
 const stage=e=>e.nativeOrder?.base?-2:e.nativeOrder?1:e.depth===Infinity?2:0,delta=stage(a)-stage(b);if(delta)return delta;
 const x=a.nativeOrder,y=b.nativeOrder;
 return x&&y&&!x.base&&!y.base?((x.sortX??x.x)+(x.sortY??x.y))-((y.sortX??y.x)+(y.sortY??y.y))||(x.sortX??x.x)-(y.sortX??y.x)||(x.sortPhase??x.phase)-(y.sortPhase??y.phase)||(x.sortPhase===.5&&y.sortPhase===.5?x.x-y.x||x.y-y.y:0)||x.phase-y.phase||(x.rank??0)-(y.rank??0)||(x.stack??0)-(y.stack??0):0;
}
/** Classic lying corpses defer covered previous-tile creatures/top content to the corpse tile. */
export function applyNativeRedraw(entries){
 for(const entry of entries){const o=entry.nativeOrder;if(o?.sortPhase!==undefined){const {sortX,sortY,sortPhase,...source}=o;entry.nativeOrder=source;}}
 const corpses=entries.filter(e=>e.nativeOrder?.redraw);
 for(const entry of entries){const o=entry.nativeOrder;if(!o||o.phase<1||o.base)continue;let owner;
  for(const corpse of corpses){const c=corpse.nativeOrder,[w,h]=c.redraw;if(entry.floor!==corpse.floor||o.x<c.x-w+1||o.x>c.x||o.y<c.y-h+1||o.y>c.y||o.x===c.x&&o.y===c.y)continue;if(!owner||c.x+c.y>owner.x+owner.y||c.x+c.y===owner.x+owner.y&&c.x>owner.x)owner=c;}
  if(owner)entry.nativeOrder={...o,sortX:owner.x,sortY:owner.y,sortPhase:.5};
 }return entries;
}
