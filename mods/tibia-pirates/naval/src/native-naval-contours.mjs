import {pixelContext} from './pixel-canvas.mjs';
import {outlineOpacity} from './naval-outline.mjs';

const LIMIT=16*1024*1024;
/** Reuse shaded native rasters and cache the exterior masks independently. */
export class NativeNavalContours {
 constructor(){this.sources=new WeakMap();this.slots=new Map();this.bytes=0;}
 draw(ctx,image,slot,model,x,y,scale,opacity,view,placement){
  const points=this.sources.get(image);if(!points?.length||!view)return;
  const o=model.options,u=view.unit;
  placement??={x:view.camera.x+(x-view.width/2)/u,y:view.camera.y-(y-view.height*.53-view.camera.offsetY)/u,z:0};
  const fade=outlineOpacity(Math.hypot(placement.x-view.focus.x,placement.y-view.focus.y));if(!fade)return;
  const tick=Math.floor(view.time/125),worldScale=o.scale*scale/u;
  let saved=this.slots.get(slot);
  if(!saved||saved.points!==points||saved.tick!==tick||saved.z!==placement.z){
   let left=model.width,top=model.height,right=0,bottom=0;
   for(let i=0;i<points.length;i+=3){left=Math.min(left,points[i]);top=Math.min(top,points[i+1]);right=Math.max(right,points[i]+1);bottom=Math.max(bottom,points[i+1]+1);}
   const width=right-left,height=bottom-top;
   if(!saved){saved={canvas:document.createElement('canvas'),bytes:0};}
   this.bytes-=saved.bytes;saved.canvas.width=width;saved.canvas.height=height;saved.bytes=width*height*4;this.bytes+=saved.bytes;
   const pixels=new Uint8ClampedArray(saved.bytes),water=view.seaLevelAt(placement);
   const dx=(view.seaLevelAt({x:placement.x+1,y:placement.y})-view.seaLevelAt({x:placement.x-1,y:placement.y}))/2;
   const dy=(view.seaLevelAt({x:placement.x,y:placement.y+1})-view.seaLevelAt({x:placement.x,y:placement.y-1}))/2;
   for(let i=0;i<points.length;i+=3){
    const px=points[i],py=points[i+1],z=points[i+2]*worldScale;
    const wx=(px+.5-o.x)*scale/u+z*.5,wy=-(py+.5-o.y)*scale/u-z*.5;
    pixels[((py-top)*width+px-left)*4+3]=255*outlineOpacity(0,placement.z+z-water-dx*wx-dy*wy);
   }
   pixelContext(saved.canvas).putImageData(new ImageData(pixels,width,height),0,0);
   Object.assign(saved,{points,tick,z:placement.z,left,top});
  }
  this.slots.delete(slot);this.slots.set(slot,saved);
  while(this.bytes>LIMIT){const key=this.slots.keys().next().value,old=this.slots.get(key);this.bytes-=old.bytes;this.slots.delete(key);old.canvas.width=old.canvas.height=0;}
  ctx.globalAlpha=opacity*fade;
  ctx.drawImage(saved.canvas,x+(saved.left-o.x)*scale,y+(saved.top-o.y)*scale,saved.canvas.width*scale,saved.canvas.height*scale);ctx.globalAlpha=1;
 }
 dispose(){for(const saved of this.slots.values())saved.canvas.width=saved.canvas.height=0;this.slots.clear();this.sources=new WeakMap();this.bytes=0;}
}
