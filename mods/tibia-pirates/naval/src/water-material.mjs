export const WATER_ATTENUATION=.35,WATER_VISIBILITY=.02;
export const SUBMERGED_ALPHA=.84;
export const INVISIBLE_WATER_DEPTH=Math.log(SUBMERGED_ALPHA/WATER_VISIBILITY)/WATER_ATTENUATION;
/** Keep the upper fifth clear, then make terrain fully disappear at the local bottom. */
export function seabedFade(height,waterDepth){
  if(!Number.isFinite(waterDepth))return 1;
  const t=Math.max(0,Math.min(1,(Math.max(0,-height)/Math.max(.001,waterDepth)-.2)/.8));
  return 1-t*t*(3-2*t);
}
export const SEABED_FADE_GLSL=`float seabedFade(float height,float waterDepth){float t=clamp((max(0.0,-height)/max(.001,waterDepth)-.2)/.8,0.0,1.0);return 1.0-t*t*(3.0-2.0*t);}
`;
export function waterAppearance(height){
  const depth=Math.max(0,-height),under=1-Math.max(0,Math.min(1,(height+.04)/.08));
  const alpha=(1-under)+under*SUBMERGED_ALPHA*Math.exp(-depth*WATER_ATTENUATION);
  return {alpha,under,depth,tint:[1-under*.52,1-under*.18,1-under*.14]};
}
export function encodeSurfaceHeights(compiled,raster){
  const {camera,model:{options:o}}=compiled,values=new Float32Array(raster.width*raster.height);
  let min=Infinity,max=-Infinity,left=raster.width,top=raster.height,right=0,bottom=0;
  for(let i=0;i<values.length;i++)if(raster.pixels[i*4+3]){
    const x=i%raster.width,y=Math.floor(i/raster.width);
    left=Math.min(left,x);top=Math.min(top,y);right=Math.max(right,x+1);bottom=Math.max(bottom,y+1);
    const z=camera.du[2]*(x+.5-o.x)/o.scale+camera.dv[2]*(y+.5-o.y)/o.scale+camera.w[2]*raster.depths[i];
    values[i]=z;min=Math.min(min,z);max=Math.max(max,z);
  }
  if(!Number.isFinite(min))min=max=0;
  const span=Math.max(.0001,max-min),pixels=new Uint8Array(values.length*4);
  for(let i=0;i<values.length;i++)if(raster.pixels[i*4+3]){
    const n=Math.max(0,Math.min(65535,Math.round((values[i]-min)/span*65535)));
    pixels[i*4]=n>>8;pixels[i*4+1]=n&255;pixels[i*4+3]=255;
  }
  return {pixels,min,span,bounds:{left,top,width:Math.max(1,right-left),height:Math.max(1,bottom-top)}};
}
export const decodeHeight=(height,i)=>height.min+(height.pixels[i*4]*256+height.pixels[i*4+1])/65535*height.span;
