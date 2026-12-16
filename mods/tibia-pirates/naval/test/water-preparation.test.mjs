import test from 'node:test';
import assert from 'node:assert/strict';
import {OceanSurface} from '../src/ocean-surface.mjs';
import {SEA_STATES} from '../src/ocean-effects.mjs';
import {installCanvas} from './helpers/canvas.mjs';
import {WaterSurface} from '../src/water-surface.mjs';

const view={width:1280,height:800,unit:26,time:12,camera:{x:300,y:-90,zoom:1,offsetY:20},current:{x:0,y:0},oceanEffects:{waves:SEA_STATES.storm.waves,weather:{foam:2.4},vortex:null}};
test('accelerated ocean does not generate or upload a CPU wave-lighting mask',t=>{
 const {context,stats}=installCanvas(t),ocean=new OceanSurface();t.after(()=>ocean.dispose());let frame;
 ocean.accelerator={ready:true,prepareWaveLighting:value=>{frame=value;return true;},paintMaterial:()=>true,dispose(){}};
 ocean.paint(context,view,()=>assert.fail('GPU material must not request Canvas water'),1,{prepareReflections(){},noise:null});
 assert.ok(frame?.view);assert.equal(ocean.waveMask,undefined);assert.equal(stats.uploads,0);
});
test('unsupported GPU wave lighting retains the existing CPU mask and cadence',t=>{
 const {context,stats}=installCanvas(t),ocean=new OceanSurface();t.after(()=>ocean.dispose());
 ocean.accelerator={ready:true,prepareWaveLighting:()=>false,paintMaterial:()=>true,dispose(){}};
 const water={prepareReflections(){},noise:null};ocean.paint(context,view,()=>{},1,water);const uploads=stats.uploads;
 assert.ok(ocean.waveMask?.pixels);ocean.paint(context,{...view,time:12.01},()=>{},1,water);assert.equal(stats.uploads,uploads);
});
test('completed reflection pixels are committed at frame preparation, once',t=>{
 const {stats}=installCanvas(t),water=new WaterSurface({useWorker:false});t.after(()=>water.dispose());
 water.noise={width:1,height:1,values:new Float32Array([1])};water.busy=true;water.lastMask='pending';
 water.completedReflection={key:'pending',width:2,height:2,pixels:new Uint8ClampedArray(16),view};
 const uploads=stats.uploads;water.prepareReflections(view);assert.equal(stats.uploads,uploads+1);assert.equal(water.completedReflection,null);
 water.prepareReflections(view);assert.equal(stats.uploads,uploads+1);
});
