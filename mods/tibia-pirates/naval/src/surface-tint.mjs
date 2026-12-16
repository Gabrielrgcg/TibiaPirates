import {pixelContext} from './pixel-canvas.mjs';
const images=new WeakMap();
/** Retain a mask only while its source raster is retained by the bounded sprite cache. */
export function tintedSurface(image,tint){
 let paints=images.get(image);if(!paints){paints=new Map();images.set(image,paints);}if(paints.has(tint))return paints.get(tint);
 const canvas=document.createElement('canvas');canvas.width=image.width;canvas.height=image.height;const ctx=pixelContext(canvas);ctx.drawImage(image,0,0);ctx.globalCompositeOperation='source-in';ctx.fillStyle=tint;ctx.fillRect(0,0,canvas.width,canvas.height);paints.set(tint,canvas);return canvas;
}
