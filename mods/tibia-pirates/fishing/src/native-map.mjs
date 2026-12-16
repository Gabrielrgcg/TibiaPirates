import {sourceDoorState} from '../../naval/src/land-doors.mjs';
import {spriteIndex,stackPattern} from '../../naval/vendor/tibiaweb/tibia-sprites.mjs';
import {nativeCategory} from '../../naval/src/native-draw-order.mjs';
const flag=(t,n)=>Boolean((t.flags??0)&(1<<n));

/** RME surface view: floors 7..0, 32px covered-floor offsets, four-tile leaf traversal. */
export function nativeMapCommands(tiles,types,mapping,origin,{tileOrder=false,drawOrder=false,fidelity=false,maxElevation=Infinity,floorScale=1,doorFrames=null,doorKey=null,doorCatalog=null,doorPairs=null,maxFloor=7,itemIdentity=null}={}){
 const sorted=tiles.filter(t=>t.z>=0&&t.z<=maxFloor).sort((a,b)=>b.z-a.z||Math.floor(a.x/4)-Math.floor(b.x/4)||Math.floor(a.y/4)-Math.floor(b.y/4)||a.x-b.x||a.y-b.y),out=[];
 for(const tile of sorted){let order=0;
  const things=tile.items.map((item,index)=>{const id=mapping.get(item.id),type=types.get(id);if(!type)throw Error(`No 8.60 sprite type for server item ${item.id} (client ${id}).`);return {item,type,index};});
  const south=things.some(({type})=>flag(type,18)),east=things.some(({type})=>flag(type,19));let elevation=0;
  for(const {item,type:t,index:sourceIndex}of things){
   const count=item.attrs?.find(a=>a.id===15)?.value??((flag(t,10)||flag(t,11))?0:1);let x=tile.x%t.patternX,y=tile.y%t.patternY,z=tile.z%t.patternZ;
   if(t.stackable&&t.patternX===4&&t.patternY===2)[x,y]=stackPattern(count);
   else if(flag(t,17)){x=Math.min(t.patternX-1,south?1:east?2:0);y=0;}
   const baseX=(tile.x-origin.x)*32-Math.round((7-tile.z)*32*floorScale)-(t.displacement?.[0]??0)-elevation,baseY=(tile.y-origin.y)*32-Math.round((7-tile.z)*32*floorScale)-(t.displacement?.[1]??0)-elevation;
   for(let w=0;w<t.width;w++)for(let h=0;h<t.height;h++)for(let layer=0;layer<t.layers;layer++){
    const fluid=(flag(t,10)||flag(t,11))&&t.width===1&&t.height===1,index=fluid?count%t.sprites.length:spriteIndex(t,w,h,layer,x,y,z,0),sprite=t.sprites[index];
    const pair=doorFrames?.get(item.id),state=pair?sourceDoorState(tile,item,doorCatalog,doorPairs):null,closedSprite=pair?.closed.sprites[index]??0,openSprite=pair?.opened.sprites[index]??0;
    const animation=fidelity&&!pair&&t.phases>1?Array.from({length:t.phases},(_,phase)=>t.sprites[spriteIndex(t,w,h,layer,x,y,z,phase)]):null;
    if(sprite||pair||animation?.some(Boolean)){const rank=nativeCategory(t.flags??0);out.push({x:baseX-w*32,y:baseY-h*32,sprite:pair?(state.open?openSprite:closedSprite):sprite,floor:tile.z,client:t.id,...(fidelity?{emptyAnimation:!sprite&&!pair,elevationShift:Math.max(0,elevation-24),fidelityPiece:(w*t.height+h)*t.layers+layer,redraw:flag(t,26)&&t.width*t.height>1?[t.width,t.height]:null,animation}:{}),...(drawOrder?{drawOrder:{x:tile.x-origin.x,y:tile.y-origin.y,rank:rank<2&&t.width===1&&t.height===1?rank+8:rank,stack:sourceIndex,piece:order,doorRanks:pair?1+nativeCategory(pair.closed.flags??0)*5+nativeCategory(pair.opened.flags??0):0}}:{}),...(itemIdentity?{sourceItem:itemIdentity(tile,item,sourceIndex)}:{}),...(pair?{doorId:doorKey(tile),doorOpen:state.open,closedSprite,openSprite}:{}),...(tileOrder?{tileX:tile.x,tileY:tile.y,order:order++}:{})});}
   }
   elevation=Math.min(maxElevation,elevation+(t.elevation??0));
  }
 }
 return out;
}

/** Pure sea repeats from one small pattern; shores keep every overlapping draw piece. */
export function nativeDetailGroups(commands,waterClient,chunkSize=256){
 const groups=new Map();
 for(const cmd of commands)for(let x=Math.floor(cmd.x/chunkSize);x<=Math.floor((cmd.x+31)/chunkSize);x++)for(let y=Math.floor(cmd.y/chunkSize);y<=Math.floor((cmd.y+31)/chunkSize);y++){
  const key=x+':'+y;if(!groups.has(key))groups.set(key,{x:x*chunkSize,y:y*chunkSize,commands:[]});groups.get(key).commands.push(cmd);
 }
 for(const [key,group] of groups)if(group.commands.every(c=>c.client===waterClient&&c.floor===7))groups.delete(key);
 return groups;
}

/** Native 8.60 sprites contain binary alpha. Never resample or recolour their pixels. */
export function composeNativeChunk(commands,sprites,x,y,width=256,height=256,{stride=1}={}){
 const pixels=new Uint8ClampedArray(width*height*4);
 for(const cmd of commands){
  const sprite=sprites.get(cmd.sprite);if(!sprite)throw Error('Missing decoded native sprite '+cmd.sprite);
  const left=Math.max(0,Math.ceil((cmd.x-x)/stride)),top=Math.max(0,Math.ceil((cmd.y-y)/stride)),right=Math.min(width,Math.ceil((cmd.x+32-x)/stride)),bottom=Math.min(height,Math.ceil((cmd.y+32-y)/stride));
  for(let py=top;py<bottom;py++)for(let px=left;px<right;px++){
   const from=((y+py*stride-cmd.y)*32+x+px*stride-cmd.x)*4;if(!sprite[from+3])continue;
   const to=(py*width+px)*4;pixels[to]=sprite[from];pixels[to+1]=sprite[from+1];pixels[to+2]=sprite[from+2];pixels[to+3]=sprite[from+3];
  }
 }
 return pixels;
}
