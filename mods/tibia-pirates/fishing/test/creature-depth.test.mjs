import test from 'node:test';
import assert from 'node:assert/strict';
import {SPECIES,speciesById} from '../src/catalog.mjs';
import {depthProfile,initialDepth,stepVertical,interpolateCreature} from '../src/creature-depth.mjs';
import {FishingExpedition,segmentCreatureHit,captureEligibility} from '../src/simulation.mjs';
import {waterAppearance,encodeSurfaceHeights,decodeHeight} from '../../naval/src/water-material.mjs';
import {compileSurfaceModel,renderSurfaceModel} from '../../naval/src/surface-compat.mjs';
import {readFileSync} from 'node:fs';
const models=JSON.parse(readFileSync(new URL('../assets/creatures.json',import.meta.url)));

test('all species have calibrated submerged cruising positions and deterministic bounded vertical swimming',()=>{
  for(const s of SPECIES){
    const p=depthProfile(s),a={speciesId:s.id,state:'roaming',swimSeed:.37,z:initialDepth(s),vz:0},b={...a};
    assert.ok(p.cruise+p.top<0);
    let low=a.z,high=a.z;
    for(let i=0;i<1800;i++){
      const old=a.z;stepVertical(a,s,i/30,1/30);stepVertical(b,s,i/30,1/30);
      assert.ok(Number.isFinite(a.z)&&Number.isFinite(a.vz));assert.ok(Math.abs(a.z-old)<=p.speed/30+1e-6);
      low=Math.min(low,a.z);high=Math.max(high,a.z);
    }
    assert.deepEqual(a,b);assert.ok(high-low>.02);
    if(p.surfaces)assert.ok(high+p.top>0,s.id+' surfaces');else assert.ok(high+p.top<0,s.id+' remains submerged');
  }
});
test('exhausted and secured bodies approach the surface while Kraken phase gates remain intact',()=>{
  const s=speciesById('sea-kraken'),p=depthProfile(s),c={speciesId:s.id,state:'roaming',swimSeed:.1,z:initialDepth(s),vz:0};
  stepVertical(c,s,1,1/30,{phase:'hidden',phaseAt:0});assert.equal(c.z,p.cruise);
  for(let i=0;i<=60;i++)stepVertical(c,s,2+i/30,1/30,{phase:'emerging',phaseAt:2});
  assert.ok(Math.abs(c.z-p.surface)<.05);assert.ok(c.z+p.top>0);
  c.z=p.cruise;c.state='secured';for(let i=0;i<300;i++)stepVertical(c,s,i/30,1/30);
  assert.ok(Math.abs(c.z-p.surface)<.05);
});
test('snapshots include Z, interpolate height, and depth does not change hit/capture rules or XY randomness',()=>{
  const a=new FishingExpedition({seed:42}),b=new FishingExpedition({seed:42});
  assert.deepEqual(a.creatures,b.creatures);assert.ok(a.snapshot().creatures.every(c=>Number.isFinite(c.z)&&Number.isFinite(c.vz)));
  const c=a.creatures[0],start={x:c.x-10,y:c.y},end={x:c.x+10,y:c.y},before=segmentCreatureHit(start,end,c);
  c.z=-25;assert.equal(segmentCreatureHit(start,end,c),before);
  const old={...c,z:-4},next={...c,z:0};assert.equal(interpolateCreature(old,next,.25).z,-3);
  const cable={mount:{x:0,y:0},anchor:{x:0,y:0}},ship={...a.ships[0],x:c.x,y:c.y};c.stamina=0;
  const rule=captureEligibility(ship,c,cable,0,6);c.z=5;assert.equal(captureEligibility(ship,c,cable,0,6),rule);
});
test('water tint fades continuously to transparency and local heights preserve fins above submerged bodies',()=>{
  assert.equal(waterAppearance(1).alpha,1);assert.ok(waterAppearance(-1).alpha>waterAppearance(-5).alpha);assert.ok(waterAppearance(-20).alpha<.02);
  const compiled=compileSurfaceModel(models['sea-great-white-shark']),r=renderSurfaceModel(compiled,23),encoded=encodeSurfaceHeights(compiled,r);
  const heights=[];for(let i=0;i<r.pixels.length/4;i++)if(r.pixels[i*4+3])heights.push(decodeHeight(encoded,i));
  assert.ok(Math.max(...heights)>Math.min(...heights)+1);
  const threshold=(Math.min(...heights)+Math.max(...heights))/2;
  assert.ok(heights.some(z=>z>threshold)&&heights.some(z=>z<threshold));
});
