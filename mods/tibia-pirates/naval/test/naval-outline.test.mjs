import test from 'node:test';
import assert from 'node:assert/strict';
import {outlineOpacity,OUTLINE_RANGE,navalOutlineRaster} from '../src/naval-outline.mjs';
import {WaterBodyRenderer} from '../src/water-body-renderer.mjs';
import {NativeNavalContours} from '../src/native-naval-contours.mjs';
import {installCanvas} from './helpers/canvas.mjs';

test('naval contours fade smoothly with distance and disappear underwater',()=>{
 assert.equal(outlineOpacity(0,1),1);
 assert.equal(outlineOpacity(OUTLINE_RANGE.start,1),1);
 assert.equal(outlineOpacity(45,1),.5);
 assert.equal(outlineOpacity(OUTLINE_RANGE.end,1),0);
 assert.equal(outlineOpacity(150,1),0);
 for(const depth of [0,-.01,-10])assert.equal(outlineOpacity(0,depth),0);
 assert.ok(outlineOpacity(0,.03)>0&&outlineOpacity(0,.03)<1);
});
test('P45 water compositor removes only contours underwater and fades them above water',t=>{
 installCanvas(t);const water=new WaterBodyRenderer({useGPU:false});t.after(()=>water.dispose());
 const pixels=new Uint8ClampedArray([0,0,0,255,160,80,40,255]);
 const frame={key:'test',width:2,height:1,pixels,slots:['rock'],surface:{x:0,y:0,scale:1,heights:{min:0,span:1,pixels:new Uint8Array([0,0,255,255,0,0,0,255])}}};
 const body={id:'rock',frame,x:0,y:0,worldScale:1,z:-1,scale:1,plane:{height:0,dx:0,dy:0},outlineFade:1};
 water.prepareFallback(body,0);let saved=water.fallbacks.get('rock');assert.equal(saved.below[3],0);assert.ok(saved.below[7]>0);
 body.z=1;water.prepareFallback(body,1);saved=water.fallbacks.get('rock');assert.equal(saved.top[3],255);assert.equal(saved.top[7],255);
 body.outlineFade=0;water.prepareFallback(body,1);saved=water.fallbacks.get('rock');assert.equal(saved.top[3],0);assert.equal(saved.top[7],255);
});
test('P45 native masks follow water height and distant geometry allocates no contour mask',t=>{
 const {context,makeCanvas}=installCanvas(t),contours=new NativeNavalContours();t.after(()=>contours.dispose());
 let upload;context.putImageData=image=>upload=image.data;
 const image=makeCanvas(),points=new Float32Array([0,0,1,1,0,1]);contours.sources.set(image,points);
 const view={unit:1,width:10,height:10,camera:{x:0,y:0,offsetY:0},focus:{x:0,y:0},time:0,seaLevelAt:()=>0};
 const model={width:2,height:1,options:{x:0,y:0,scale:1}};
 contours.draw(context,image,'rock',model,0,0,1,1,view,{x:80,y:0,z:0});assert.equal(contours.slots.size,0);
 contours.draw(context,image,'rock',model,0,0,1,1,view,{x:0,y:0,z:0});assert.equal(upload[3],255);
 contours.draw(context,image,'rock',model,0,0,1,1,view,{x:0,y:0,z:-2});assert.equal(upload[3],0);
});
test('native contour pixels inherit surface depth without outlining internal holes',()=>{
 const pixels=new Uint8ClampedArray(5*5*4),depths=new Float32Array(25);
 for(let y=1;y<4;y++)for(let x=1;x<4;x++)if(x!==2||y!==2){pixels.set([120,80,40,255],(y*5+x)*4);depths[y*5+x]=2;}
 const compiled={camera:{du:[1,0,0],dv:[0,1,0],w:[0,0,1]},model:{options:{x:0,y:0,scale:1}}};
 const result=navalOutlineRaster({pixels,depths,width:5,height:5},compiled);
 assert.equal(result.pixels[(2*5+2)*4+3],0);
 assert.equal(result.surface.heights.pixels[(2*5+2)*4+3],0);
 assert.equal(result.surface.heights.pixels[2],255,'new exterior pixel is marked as contour');
 assert.equal(result.surface.heights.pixels[(1*5+1)*4+2],0,'original body color remains unmarked');
 assert.equal(result.depths[0],2);
 assert.deepEqual([...pixels.slice((1*5+1)*4,(1*5+1)*4+4)],[120,80,40,255]);
});
