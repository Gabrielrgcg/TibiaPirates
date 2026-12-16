import {nativeOuterOutline} from './native-outline.mjs';
import {encodeSurfaceHeights} from './water-material.mjs';

export const OUTLINE_RANGE=Object.freeze({start:20,end:70});
const smooth=(a,b,x)=>{const t=Math.max(0,Math.min(1,(x-a)/(b-a)));return t*t*(3-2*t);};
export const outlineOpacity=(distance,height=1)=>(1-smooth(OUTLINE_RANGE.start,OUTLINE_RANGE.end,distance))*smooth(0,.06,height);
export const usesNavalOutline=kind=>!/^(sea-|creature:|kraken-arm:)/.test(kind??'');
export const navalSurfaceModel=(kind,model)=>usesNavalOutline(kind)?{...model,options:{...model.options,outline:false}}:model;

/** Keep occupancy separate from contour strength so the waterline never becomes an edge. */
export function navalOutlineRaster(raster,compiled){
 const {width,height}=raster,pixels=nativeOuterOutline(raster.pixels,width,height),depths=raster.depths.slice(),points=[];
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  const i=y*width+x;if(raster.pixels[i*4+3]||!pixels[i*4+3])continue;
  let source=-1;
  for(let dy=-1;dy<=1&&source<0;dy++)for(let dx=-1;dx<=1;dx++){
   const xx=x+dx,yy=y+dy,j=yy*width+xx;
   if(xx>=0&&xx<width&&yy>=0&&yy<height&&raster.pixels[j*4+3]){source=j;break;}
  }
  depths[i]=raster.depths[source];
  const {camera,model:{options:o}}=compiled;
  const z=camera.du[2]*(x+.5-o.x)/o.scale+camera.dv[2]*(y+.5-o.y)/o.scale+camera.w[2]*depths[i];
  points.push(x,y,z);
 }
 const outlined={...raster,pixels,depths},heights=encodeSurfaceHeights(compiled,outlined);
 for(let i=0;i<pixels.length/4;i++)if(pixels[i*4+3]&&!raster.pixels[i*4+3])heights.pixels[i*4+2]=255;
 return {...outlined,contour:new Float32Array(points),surface:{heights,...compiled.model.options}};
}
