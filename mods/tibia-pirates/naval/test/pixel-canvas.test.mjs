import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pixelContext,pixelCanvas} from '../src/pixel-canvas.mjs';

test('a write-only presentation canvas can avoid forcing CPU readback backing',()=>{
 let requested;const canvas={getContext(type,options){requested={type,options};return {};}};
 pixelContext(canvas,{alpha:false,willReadFrequently:false});
 assert.equal(requested.type,'2d');assert.equal(requested.options.alpha,false);assert.equal(requested.options.willReadFrequently,false);
});

test('P45 destinations and generated rasters request CPU backing on their first context',t=>{
 const calls=[],context={},make=()=>({getContext(type,options){calls.push({type,options});return context;}});
 const prior=Object.getOwnPropertyDescriptors(globalThis);
 globalThis.document={createElement:()=>make()};globalThis.OffscreenCanvas=class{constructor(w,h){this.width=w;this.height=h;}getContext(...args){return make().getContext(...args);}};
 t.after(()=>{for(const name of ['document','OffscreenCanvas'])if(prior[name])Object.defineProperty(globalThis,name,prior[name]);else delete globalThis[name];});
 const canvas=pixelCanvas(17,23);assert.equal(canvas.width,17);assert.equal(canvas.height,23);assert.equal(pixelContext(canvas,{alpha:false}),context);
 const offscreen=pixelCanvas(31,37,{offscreen:true});assert.equal(offscreen.width,31);assert.equal(offscreen.height,37);
 assert.ok(calls.every(c=>c.type==='2d'&&c.options.willReadFrequently===true));assert.equal(calls[1].options.alpha,false);
});
