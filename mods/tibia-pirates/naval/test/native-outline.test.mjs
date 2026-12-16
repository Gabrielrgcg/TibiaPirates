import test from 'node:test';
import assert from 'node:assert/strict';
import {nativeOuterOutline} from '../src/native-outline.mjs';

// Independent whole-canvas exterior oracle, including nonzero RGB in transparent pixels.
function reference(pixels,w,h){
 const exterior=new Set(),todo=[];const visit=i=>{if(!exterior.has(i)&&!pixels[i*4+3]){exterior.add(i);todo.push(i);}};
 for(let i=0;i<w*h;i++)if(i<w||i>=w*(h-1)||i%w===0||i%w===w-1)visit(i);
 for(let n=0;n<todo.length;n++){const i=todo[n];if(i%w)visit(i-1);if(i%w<w-1)visit(i+1);if(i>=w)visit(i-w);if(i<w*(h-1))visit(i+w);}
 const out=new Uint8ClampedArray(pixels);
 for(const i of exterior)for(let y=Math.max(0,Math.floor(i/w)-1);y<=Math.min(h-1,Math.floor(i/w)+1);y++)for(let x=Math.max(0,i%w-1);x<=Math.min(w-1,i%w+1);x++)if(pixels[(y*w+x)*4+3])out.set([0,0,0,255],i*4);
 return out;
}
test('bounded outlines match whole-canvas flood fill through holes, borders and scratch reuse',()=>{
 let seed=42;const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/2**32),scratch={};
 for(let n=0;n<35;n++){
  const w=n%2?17:19,h=13,pixels=new Uint8Array(w*h*4);
  for(let i=0;i<w*h;i++)pixels.set([i%251,80,15,random()<.27?Math.ceil(random()*255):0],i*4);
  if(n%3===0)for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(x<5||x>11||y<4||y>9)pixels[(y*w+x)*4+3]=0;
  assert.deepEqual(nativeOuterOutline(pixels,w,h,scratch),reference(pixels,w,h));
 }
 const blank=new Uint8Array(192*192*4);blank.set([1,2,3,200],(90*192+90)*4);
 assert.deepEqual(nativeOuterOutline(blank,192,192,scratch),reference(blank,192,192));
 assert.deepEqual(scratch.bounds,{minX:89,minY:89,maxX:91,maxY:91});
 assert.deepEqual(nativeOuterOutline(new Uint8Array(blank.length),192,192,scratch),new Uint8ClampedArray(blank.length));
});
