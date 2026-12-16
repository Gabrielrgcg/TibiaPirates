import {pixelContext} from './pixel-canvas.mjs';
import {compileSurfaceModel,renderSurfaceModel} from './surface-compat.mjs';

/** Orthographic portraits are separate recipes; the original art and gameplay projection stay intact. */
export function portraitRecipe(source){
 const model=structuredClone(source);model.width=384;model.height=224;
 Object.assign(model.options,{camera:'Front',rx:0,ry:0,rz:0,axis:'Z',scale:1,x:192,y:112});
 const compiled=compileSurfaceModel(model);let left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity;
 for(const {center,half} of compiled.parts){const radius=Math.hypot(...half);left=Math.min(left,center[0]-radius);right=Math.max(right,center[0]+radius);top=Math.min(top,-center[2]-radius);bottom=Math.max(bottom,-center[2]+radius);}
 const scale=Math.max(.125,Math.min(4,350/(right-left),190/(bottom-top)));
 Object.assign(model.options,{scale,x:192-(left+right)*scale/2,y:112-(top+bottom)*scale/2});
 return model;
}
export function createCreaturePortraits(models){
 const cache=new Map();let milliseconds=0;
 function raster(id){
  if(cache.has(id))return cache.get(id);
  if(!models[id])throw Error('Unknown creature portrait: '+id);
  const start=performance.now(),frame=renderSurfaceModel(compileSurfaceModel(portraitRecipe(models[id])),0);
  milliseconds+=performance.now()-start;const canvas=document.createElement('canvas');canvas.width=frame.width;canvas.height=frame.height;
  pixelContext(canvas).putImageData(new ImageData(frame.pixels,frame.width,frame.height),0,0);cache.set(id,canvas);return canvas;
 }
 return {draw(canvas,id){const source=raster(id),ctx=pixelContext(canvas);ctx.clearRect(0,0,canvas.width,canvas.height);ctx.imageSmoothingEnabled=false;ctx.drawImage(source,0,0,canvas.width,canvas.height);},
  get stats(){return {count:cache.size,bytes:cache.size*384*224*4,milliseconds};},dispose(){cache.clear();}};
}
