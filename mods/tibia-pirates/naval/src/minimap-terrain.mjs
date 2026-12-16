import {pixelCanvas,pixelContext} from './pixel-canvas.mjs';
import {PIXEL_MAP_PALETTE,pixelMapWindow,validatePixelMapDescriptor} from './pixel-map.mjs';

/** One small floor bitmap serves both the map and the nearby minimap. */
export class MinimapTerrain{
 constructor(create=()=>pixelCanvas(1,1),{fetchImpl=globalThis.fetch.bind(globalThis),decode=blob=>createImageBitmap(blob)}={}){this.create=create;this.fetch=fetchImpl;this.decode=decode;this.requests=0;this.generation=0;}
 source(url,descriptor){const key=url+':'+(descriptor?.revision??'');if(this.sourceKey===key)return;this.clearFloor();this.sourceKey=key;this.descriptor=descriptor?validatePixelMapDescriptor(descriptor):null;this.base=url?.slice(0,url.lastIndexOf('/')+1);}
 ensureFloor(floor){
  if(!this.descriptor||this.floor===floor)return;this.clearFloor();this.floor=floor;const generation=this.generation,d=this.descriptor,file=d.files[floor],controller=this.controller=new AbortController();this.requests++;
  this.loading=(async()=>{let bitmap;try{const r=await this.fetch(this.base+file.filename+'?v='+d.revision,{credentials:'same-origin',signal:controller.signal});if(!r.ok)throw Error('Pixel map unavailable.');const blob=await r.blob();if(blob.size!==file.bytes)throw Error('Pixel map byte length mismatch.');bitmap=await this.decode(blob);if(generation!==this.generation){bitmap.close();return;}if(bitmap.width!==d.width||bitmap.height!==d.height)throw Error('Pixel map dimensions mismatch.');this.bitmap=bitmap;bitmap=null;this.bytes=d.width*d.height*4;}catch(error){bitmap?.close();if(!controller.signal.aborted)this.error=error.message;}finally{if(generation===this.generation)this.loading=null;}})();
 }
 draw(destination,map,width,height,{point=null,floor=7,local=false}={}){
  this.ensureFloor(floor);const coast=map.coast;
  if(!this.image||this.mapWidth!==map.width||this.mapHeight!==map.height||this.mapId!==map.id||this.rects!==coast?.rects){
   this.image??=this.create();Object.assign(this,{mapWidth:map.width,mapHeight:map.height,mapId:map.id,rects:coast?.rects});const scale=Math.min(1,256/map.width,256/map.height);this.image.width=Math.ceil(map.width*scale);this.image.height=Math.ceil(map.height*scale);const ctx=pixelContext(this.image),sx=this.image.width/map.width,sy=this.image.height/map.height;
   ctx.fillStyle=PIXEL_MAP_PALETTE[1];ctx.fillRect(0,0,this.image.width,this.image.height);
   for(const[x,y,w,h]of coast?.rects??[]){ctx.fillStyle=PIXEL_MAP_PALETTE[2];ctx.fillRect(Math.floor(x*sx),Math.floor((map.height-y-h)*sy),Math.max(1,Math.ceil(w*sx)),Math.max(1,Math.ceil(h*sy)));}
  }
  const view=pixelMapWindow(map,width,height,point,local,this.localWidth??96),image=this.bitmap??(floor<=7?this.image:null);destination.save?.();destination.imageSmoothingEnabled=false;destination.fillStyle=PIXEL_MAP_PALETTE[floor>7?0:1];destination.fillRect?.(0,0,width,height);
  if(image)destination.drawImage(image,view.left/map.width*image.width,(map.height-view.bottom-view.height)/map.height*image.height,view.width/map.width*image.width,view.height/map.height*image.height,0,0,width,height);destination.restore?.();if(local)this.localView=view;return view;
 }
 clearFloor(){this.generation++;this.controller?.abort();this.bitmap?.close();this.bitmap=null;this.floor=null;this.loading=null;this.error=null;this.bytes=0;}
 dispose(){this.clearFloor();if(this.image)this.image.width=this.image.height=0;}
}
