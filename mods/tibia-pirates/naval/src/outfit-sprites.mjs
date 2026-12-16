import {pixelContext} from './pixel-canvas.mjs';
import {TibiaSprites} from '../vendor/tibiaweb/tibia-sprites.mjs';
import {characterOutfit,outfitKey} from './outfit-catalog.mjs';
// Naval headings increase from east toward north; DAT directions run N, E, S, W.
export const outfitDirection=angle=>((1-Math.floor((angle+Math.PI/4)/(Math.PI/2)))%4+4)%4;
const lookOf=actor=>Number.isInteger(actor?.nativeLooktype)?{looktype:actor.nativeLooktype,head:0,body:0,legs:0,feet:0,addons:0}:characterOutfit(actor);
const keyOf=actor=>actor?.nativeItem?'item:'+actor.nativeItem:actor?.nativeLooktype?'native:'+actor.nativeLooktype:outfitKey(actor);
/** Original DAT/SPR pixels are loaded locally, never baked into authored outfit models. */
export class OutfitSpritePainter{
 constructor({base='/assets/860/',sprites,makeCanvas=()=>document.createElement('canvas'),cacheLimit=128,mapAttributes=false}={}){
  this.sprites=sprites??new TibiaSprites(base,undefined,{mapAttributes});this.makeCanvas=makeCanvas;this.cacheLimit=cacheLimit;this.frames=new Map();this.pending=new Map();this.ready=sprites?Promise.resolve():null;this.raster={size:128,x:80,y:80};
 }
 async frame(actor,now){
  this.ready??=this.sprites.open();await this.ready;if(this.disposed)return null;
  const o=lookOf(actor);if(!o&&!actor.nativeItem)return null;
  const dir=outfitDirection(actor.facing??0),walk=o&&!actor.nativeItem?this.sprites.walkFrames(o.looktype):0,phase=actor.moving&&walk?1+Math.floor(now/100)%walk:0,key=keyOf(actor)+':'+dir+':'+phase;
  if(this.frames.has(key)){const value=this.frames.get(key);this.frames.delete(key);this.frames.set(key,value);return value;}
  if(this.pending.has(key))return this.pending.get(key);
  const work=(async()=>{const pixels=actor.nativeItem?await this.sprites.item(actor.nativeItem):await this.sprites.outfit({...o,dir,phase});if(this.disposed)return null;const image=this.makeCanvas();image.width=pixels.width;image.height=pixels.height;pixelContext(image).putImageData(pixels,0,0);const result={image,x:pixels.width-16,y:pixels.height-8,key};this.frames.set(key,result);while(this.frames.size>this.cacheLimit)this.frames.delete(this.frames.keys().next().value);return result;})().finally(()=>this.pending.delete(key));
  this.pending.set(key,work);return work;
 }
 async prepare(actor,now){const result=await this.frame(actor,now);if(result&&!this.disposed)this.latest??=new Map();if(result&&!this.disposed)this.latest.set(actor.id,result);return result;}
 draw(ctx,actor,x,y,scale,now,opacity){
  if(this.disposed)return false;
  void this.prepare(actor,now).catch(error=>{this.error=error;});
  const frame=this.latest?.get(actor.id);if(!frame||!frame.key.startsWith(keyOf(actor)+':'))return false;
  ctx.save();ctx.globalAlpha*=opacity;ctx.imageSmoothingEnabled=false;ctx.drawImage(frame.image,x-frame.x*scale,y-frame.y*scale,frame.image.width*scale,frame.image.height*scale);ctx.restore();return true;
 }
 beginFrame(actors){const active=new Set(actors.map(a=>a.id));for(const id of this.latest?.keys()??[])if(!active.has(id))this.latest.delete(id);}
 dispose(){this.disposed=true;this.frames.clear();this.latest?.clear();this.pending.clear();}
}
