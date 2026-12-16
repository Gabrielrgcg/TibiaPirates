import test from 'node:test';
import assert from 'node:assert/strict';
import {processCrewPixels,uploadCrewPixels} from '../src/crew-pixels.mjs';
import {nativeOuterOutline} from '../src/native-outline.mjs';

function reference(raw,w,h,{offset=0,stride=w*4}={}){
 const flipped=new Uint8ClampedArray(w*h*4);for(let y=0;y<h;y++)flipped.set(raw.subarray(offset+(h-1-y)*stride,offset+(h-1-y)*stride+w*4),y*w*4);
 return nativeOuterOutline(flipped,w,h);
}

test('fused native sprite processing preserves every RGBA byte across strides, holes and scratch reuse',()=>{
 let seed=42;const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/2**32),scratch={};
 for(const [w,h]of [[1,1],[17,13],[13,17],[128,128],[192,192]])for(let sample=0;sample<5;sample++){
  const stride=(w+7)*4,offset=stride*2+12,raw=new Uint8Array(offset+stride*(h+3)).fill(173);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
   const inside=x>w*.2&&x<w*.8&&y>h*.1&&y<h*.9,opaque=sample===0||inside&&random()<.3;
   raw.set(sample===1&&!opaque?[0,0,0,0]:[Math.floor(random()*256),80,23,opaque?Math.ceil(random()*255):0],offset+y*stride+x*4);
  }
  const untouched=raw.slice(),result=processCrewPixels(raw,w,h,scratch,{offset,stride});
  assert.deepEqual(result.pixels,reference(raw,w,h,{offset,stride}));assert.deepEqual(raw,untouched);
  const reused=processCrewPixels(raw,w,h,scratch,{offset,stride});assert.equal(reused.pixels,result.pixels);
 }
});

test('dirty uploads clear old outlines, retain native canvas size and reuse ImageData',()=>{
 const w=192,h=192,canvas=new Uint8ClampedArray(w*h*4),uploads=[];let allocations=0;
 const entry={image:{width:w,height:h,getContext:()=>({putImageData(image,dx,dy,x,y,width,height){uploads.push({x,y,width,height});for(let row=y;row<y+height;row++)canvas.set(image.data.subarray((row*w+x)*4,(row*w+x+width)*4),(row*w+x)*4);}})}};
 const scratch={},ImageDataClass=class{constructor(data,width,height){this.data=data;this.width=width;this.height=height;allocations++;}};
 const scene=(x,y,width,height)=>{const raw=new Uint8Array(w*h*4);for(let row=y;row<y+height;row++)for(let col=x;col<x+width;col++)raw.set([70,120,50,180],((h-1-row)*w+col)*4);return raw;};
 for(const raw of [scene(80,60,20,70),scene(60,70,15,30),scene(120,10,10,15),new Uint8Array(w*h*4)]){
  uploadCrewPixels(entry,raw,w,h,scratch,{},ImageDataClass);assert.deepEqual(canvas,reference(raw,w,h));
 }
 assert.equal(entry.image.width,w);assert.equal(entry.image.height,h);assert.equal(allocations,1);
 assert.ok(uploads.every(r=>r.width*r.height<w*h));
 const count=uploads.length;uploadCrewPixels(entry,new Uint8Array(w*h*4),w,h,scratch,{},ImageDataClass);assert.equal(uploads.length,count);
});

test('transparent RGB, border pixels and disappearing content are included in dirty bounds',()=>{
 const scratch={},raw=new Uint8Array(9*7*4);raw.set([100,0,0,0],0);raw.set([10,30,60,255],(9*7-1)*4);
 const result=processCrewPixels(raw,9,7,scratch);assert.deepEqual(result.pixels,reference(raw,9,7));
 assert.deepEqual(result.bounds,{minX:0,minY:0,maxX:8,maxY:6});
 assert.equal(processCrewPixels(new Uint8Array(raw.length),9,7,scratch).bounds,null);
});

test('row flipping copies only occupied content and clears the previous shared scratch rectangle',()=>{
 const size=128,raw=new Uint8Array(size*size*4),scratch={};
 for(let y=45;y<70;y++)for(let x=55;x<65;x++)raw.set([80,40,30,255],(y*size+x)*4);
 const next=processCrewPixels(raw,size,size,scratch);
 assert.equal(next.copiedBytes,10*25*4);
 assert.deepEqual(next.pixels,reference(raw,size,size));
 const empty=processCrewPixels(new Uint8Array(raw.length),size,size,scratch);
 assert.equal(empty.copiedBytes,0);assert.equal(empty.bounds,null);
 assert.ok(empty.pixels.every(value=>value===0));
});

test('scratch reuse resets content when equal-area raster dimensions change',()=>{
 const scratch={},raw=new Uint8Array(24*4);raw.set([60,20,10,255],20*4);
 processCrewPixels(raw,8,3,scratch);
 const next=new Uint8Array(raw.length);next.set([20,50,90,255],2*4);
 assert.deepEqual(processCrewPixels(next,3,8,scratch).pixels,reference(next,3,8));
});
