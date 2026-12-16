import {pixelContext} from './pixel-canvas.mjs';
import {outlinePreparedPixels} from './native-outline.mjs';
const ALPHA_MASK=new Uint8Array(new Uint32Array([0x01020304]).buffer)[0]===4?0xff000000:0xff;

/** Scan the native atlas once, then flip only content; keep the original tile coordinates. */
export function processCrewPixels(raw,width,height,scratch={},source={}){
 const count=width*height;
 if(scratch.width!==width||scratch.height!==height){scratch.width=width;scratch.height=height;scratch.pixels=new Uint8ClampedArray(count*4);scratch.flags=new Uint8Array(count);scratch.queue=new Int32Array(count);scratch.bounds=null;}
 const {pixels,flags,queue}=scratch,offset=source.offset??0,stride=source.stride??width*4;
 const words=new Uint32Array(raw.buffer,raw.byteOffset,Math.floor(raw.byteLength/4));
 flags.fill(0);
 let minX=width,minY=height,maxX=-1,maxY=-1,rgbMinX=width,rgbMinY=height,rgbMaxX=-1,rgbMaxY=-1;
 for(let y=0;y<height;y++){
  const start=(offset+(height-1-y)*stride)/4;
  let rowMin=width,rowMax=-1,rowRgbMin=width,rowRgbMax=-1;
  for(let x=0,i=y*width;x<width;x++,i++){
   const value=words[start+x];if(value===0)continue;
   if(value&ALPHA_MASK){flags[i]=2;if(x<rowMin)rowMin=x;rowMax=x;}
   else{if(x<rowRgbMin)rowRgbMin=x;rowRgbMax=x;}
  }
  if(rowMax>=0){minX=Math.min(minX,rowMin);maxX=Math.max(maxX,rowMax);minY=Math.min(minY,y);maxY=y;}
  if(rowRgbMax>=0){rgbMinX=Math.min(rgbMinX,rowRgbMin);rgbMaxX=Math.max(rgbMaxX,rowRgbMax);rgbMinY=Math.min(rgbMinY,y);rgbMaxY=y;}
 }
 const previous=scratch.bounds;
 if(previous)for(let y=previous.minY;y<=previous.maxY;y++)pixels.fill(0,(y*width+previous.minX)*4,(y*width+previous.maxX+1)*4);
 const copyMinX=Math.min(minX,rgbMinX),copyMinY=Math.min(minY,rgbMinY),copyMaxX=Math.max(maxX,rgbMaxX),copyMaxY=Math.max(maxY,rgbMaxY);
 scratch.copiedBytes=0;
 if(copyMaxX>=0)for(let y=copyMinY;y<=copyMaxY;y++){
  const start=offset+(height-1-y)*stride+copyMinX*4,length=(copyMaxX-copyMinX+1)*4;
  pixels.set(raw.subarray(start,start+length),(y*width+copyMinX)*4);scratch.copiedBytes+=length;
 }
 const outlined=outlinePreparedPixels(pixels,width,height,flags,queue,{minX,minY,maxX,maxY});
 if(outlined){rgbMinX=Math.min(rgbMinX,outlined.minX);rgbMaxX=Math.max(rgbMaxX,outlined.maxX);rgbMinY=Math.min(rgbMinY,outlined.minY);rgbMaxY=Math.max(rgbMaxY,outlined.maxY);}
 scratch.bounds=rgbMaxX<0?null:{minX:rgbMinX,minY:rgbMinY,maxX:rgbMaxX,maxY:rgbMaxY};
 return scratch;
}

export function uploadCrewPixels(entry,raw,width,height,scratch={},source={},ImageDataClass=globalThis.ImageData){
 const result=processCrewPixels(raw,width,height,scratch,source),next=result.bounds,previous=entry.pixelBounds;
 result.uploadBytes=0;
 if(!next&&!previous)return result;
 if(!scratch.imageData||scratch.imageData.width!==width||scratch.imageData.height!==height)scratch.imageData=new ImageDataClass(result.pixels,width,height);
 const minX=Math.min(previous?.minX??width,next?.minX??width),minY=Math.min(previous?.minY??height,next?.minY??height),maxX=Math.max(previous?.maxX??-1,next?.maxX??-1),maxY=Math.max(previous?.maxY??-1,next?.maxY??-1);
 pixelContext(entry.image).putImageData(scratch.imageData,0,0,minX,minY,maxX-minX+1,maxY-minY+1);
 result.uploadBytes=(maxX-minX+1)*(maxY-minY+1)*4;
 entry.pixelBounds=next?{...next}:null;
 return result;
}
