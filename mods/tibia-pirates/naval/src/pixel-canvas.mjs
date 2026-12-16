/** Sampled native rasters use CPU backing; write-only presentation can opt out. */
export function pixelContext(canvas,options={}){
 return canvas.getContext('2d',{willReadFrequently:true,...options});
}
export function pixelCanvas(width,height,{offscreen=false,...options}={}){
 const canvas=offscreen?new OffscreenCanvas(width,height):document.createElement('canvas');
 canvas.width=width;canvas.height=height;pixelContext(canvas,options);return canvas;
}
