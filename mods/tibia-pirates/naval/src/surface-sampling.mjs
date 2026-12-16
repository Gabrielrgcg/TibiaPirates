import {surfaceRasterBounds} from './surface-compat.mjs';
// Campaign rocks use at most 4.2 authored metres per 32-pixel recipe metre.
export const MAX_WORLD_TEXEL=4.2/32;
const GRID=64,MARGIN=64;

/** A viewport crop avoids rasterizing an entire enlarged iceberg or articulated creature. */
export function surfaceSampling(body,model,view,compiled=null){
 const maximum=view.unit*view.camera.zoom*MAX_WORLD_TEXEL;
 const density=Math.max(1,Math.ceil(body.scale/maximum-1e-12));if(density===1)return null;
 if(compiled&&!body.pose){
  const b=surfaceRasterBounds(compiled,body.degrees??0),left=Math.floor(b.left*density),top=Math.floor(b.top*density),width=Math.ceil(b.right*density)-left,height=Math.ceil(b.bottom*density)-top;
  if(body.x+(b.right-model.options.x)*body.scale<0||body.x+(b.left-model.options.x)*body.scale>view.width||body.y+(b.bottom-model.options.y)*body.scale<0||body.y+(b.top-model.options.y)*body.scale>view.height)return {density,left,top,width,height,offscreen:true};
  if(width<=1024&&height<=1024&&width*height<=512*1024)return {density,left,top,width,height};
 }
 const pixel=body.scale/density,width=model.width*density,height=model.height*density;
 const x=body.x-model.options.x*body.scale,y=body.y-model.options.y*body.scale;
 const left=Math.max(0,Math.floor((-x/pixel-MARGIN)/GRID)*GRID),top=Math.max(0,Math.floor((-y/pixel-MARGIN)/GRID)*GRID);
 const right=Math.min(width,Math.ceil(((view.width-x)/pixel+MARGIN)/GRID)*GRID),bottom=Math.min(height,Math.ceil(((view.height-y)/pixel+MARGIN)/GRID)*GRID);
 return {density,left,top,width:Math.max(1,right-left),height:Math.max(1,bottom-top)};
}

/** Original validated solids/camera survive; only the raster window and sample spacing change. */
export function sampledSurface(compiled,sampling){
 if(!sampling)return compiled;
 const {density,left,top,width,height}=sampling,o=compiled.model.options;
 const model={...compiled.model,width,height,options:{...o,scale:o.scale*density,x:o.x*density-left,y:o.y*density-top}};
 return {...compiled,model,...(compiled.legacy?{legacy:{...compiled.legacy,model}}:{})};
}
