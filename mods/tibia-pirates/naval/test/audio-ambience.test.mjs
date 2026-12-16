import test from 'node:test';
import assert from 'node:assert/strict';
import {CUES} from '../src/audio-catalog.mjs';
import {synthesize} from '../scripts/generate-audio.mjs';

function channel(wav,index=0){
 const channels=wav.readUInt16LE(22),length=(wav.length-44)/(2*channels),samples=new Float64Array(length);
 for(let i=0;i<length;i++)samples[i]=wav.readInt16LE(44+2*(i*channels+index))/32768;
 return samples;
}
function bassRatio(samples,rate){
 const alpha=1-Math.exp(-2*Math.PI*80/rate);let a=0,b=0,energy=0,bass=0;
 // A complete warm-up cycle avoids measuring filter startup as low-frequency content.
 for(let cycle=0;cycle<2;cycle++)for(const value of samples){a+=alpha*(value-a);b+=alpha*(a-b);if(cycle){energy+=value*value;bass+=b*b;}}
 return bass/energy;
}
function tonalCorrelation(samples,rate){
 let energy=0,maximum=0;for(const sample of samples)energy+=sample*sample;
 for(const hz of [20,25,30,40,50,60,80,100,120,150,180,200]){
  const lag=Math.round(rate/hz);let sum=0;
  for(let i=0;i<samples.length;i++)sum+=samples[i]*samples[(i+lag)%samples.length];
  maximum=Math.max(maximum,Math.abs(sum/energy));
 }
 return maximum;
}
test('continuous background takes contain no dominant bass or repeating tonal carrier',()=>{
 for(const cue of Object.values(CUES).filter(c=>c.loop&&c.bus==='ambience'))for(let take=0;take<cue.variants;take++){
  const wav=synthesize(cue,take),rate=wav.readUInt32LE(24);
  for(let c=0;c<wav.readUInt16LE(22);c++){
   const samples=channel(wav,c),bass=bassRatio(samples,rate),tone=tonalCorrelation(samples,rate);
   assert.ok(bass<.01,`${cue.id}/${take}/${c}: low-bass energy ratio ${bass}`);
   assert.ok(tone<.12,`${cue.id}/${take}/${c}: tonal correlation ${tone}`);
  }
 }
});
test('the authored bank keeps cannon and blue whale low-end outside the ambience fix',()=>{
 const rate=22050;
 assert.ok(bassRatio(channel(synthesize(CUES['weapon.cannon'])),rate)>.01);
 assert.ok(bassRatio(channel(synthesize(CUES['call.blue'])),rate)>.01);
});
