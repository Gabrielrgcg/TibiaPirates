import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {uploadCrewPixels} from '../src/crew-pixels.mjs';

// Isolates CPU processing from GPU readback and Canvas implementation costs.
const folder=resolve(process.argv[2]??'build/water-crew');await mkdir(folder,{recursive:true});
const {nativeOuterOutline}=await import(pathToFileURL(resolve(folder,'reference/naval/src/native-outline.mjs')));
const results=[],percentile=(values,p)=>values.toSorted((a,b)=>a-b)[Math.floor(values.length*p)];
for(const size of [128,192]){
 const raw=new Uint8Array(size*size*4),stride=size*4;
 // Deterministic sparse body fixture, with a transparent interior and partial alpha edges.
 for(let y=Math.floor(size*.25);y<size*.7;y++)for(let x=Math.floor(size*.43);x<size*.57;x++)if(!(x>size*.48&&x<size*.52&&y>size*.4&&y<size*.45))raw.set([60,120,170,x%3?255:180],(y*size+x)*4);
 const tile=new Uint8Array(raw.length),pixels=new Uint8ClampedArray(raw.length),scratch={},next={};let actual;
 const entry={image:{getContext:()=>({putImageData(image){actual=image.data;}})}};
 const Image=class{constructor(data,width,height){this.data=data;this.width=width;this.height=height;}};
 const run={before(){for(let y=0;y<size;y++)tile.set(raw.subarray(y*stride,(y+1)*stride),y*stride);for(let y=0;y<size;y++)pixels.set(tile.subarray((size-1-y)*stride,(size-y)*stride),y*stride);const rgba=nativeOuterOutline(pixels,size,size,scratch);entry.image.getContext('2d').putImageData(new Image(rgba,size,size),0,0);},after(){uploadCrewPixels(entry,raw,size,size,next,{},Image);}};
 run.before();const expected=actual.slice();run.after();assert.deepEqual(actual,expected);
 for(let trial=0;trial<3;trial++)for(const variant of trial%2?['after','before']:['before','after']){
  for(let n=0;n<200;n++)run[variant]();
  const times=[];for(let batch=0;batch<100;batch++){const at=performance.now();for(let n=0;n<20;n++)run[variant]();times.push((performance.now()-at)/20);}
  results.push({size,trial,variant,p50Ms:percentile(times,.5),p95Ms:percentile(times,.95),requestedBytes:variant==='before'?raw.length:next.uploadBytes,copiedBytes:variant==='before'?raw.length*3:next.copiedBytes});
 }
}
await writeFile(resolve(folder,'crew-cpu.json'),JSON.stringify({note:'Synthetic sparse fixture; CPU only, mocked Canvas, no GPU/readback or end-to-end FPS claim.',results},null,2));
console.log(JSON.stringify(results));
