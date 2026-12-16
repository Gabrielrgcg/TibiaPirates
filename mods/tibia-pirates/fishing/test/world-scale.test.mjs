import test from 'node:test';
import assert from 'node:assert/strict';
import {FishingExpedition} from '../src/simulation.mjs';
import {FishingCompetition} from '../src/competition.mjs';
import {NavalWorld} from '../../naval/src/naval-core.mjs';
import {OCEAN_EFFECTS,sampleOceanEffects} from '../../naval/src/ocean-effects.mjs';
import {FISHING_TILE_METRES,COAST_PLACEMENT,coastTilePoint,calmFishingOcean} from '../src/fishing-world.mjs';

test('fishing expeditions and competitions remain calm across the full voyage, including supplied storms',()=>{
 const storm={...OCEAN_EFFECTS,seaState:'storm',windScale:.25,currentScale:.5};
 for(const world of [new FishingExpedition(),new FishingExpedition({oceanEffects:storm}),new FishingCompetition({oceanEffects:storm})])for(const time of [0,90,179,300,599]){
  world.environment.time=time;const effects=world.environment.effectsAt();assert.equal(effects.seaState,'calm');assert.deepEqual(effects.waves,[]);assert.equal(effects.vortex,null);assert.equal(effects.vortexSpawn,null);
  for(const point of [{x:0,y:0},{x:510,y:330},{x:700,y:400}])assert.equal(sampleOceanEffects(point,time,effects).height,0);
 }
 assert.equal(calmFishingOcean(storm).windScale,.25);assert.equal(calmFishingOcean(storm).currentScale,.5);assert.equal(storm.seaState,'storm');assert.ok(storm.waves.length);const naval=new NavalWorld({oceanEffects:storm});assert.equal(naval.environment.effectsAt().seaState,'storm');assert.ok(naval.environment.effectsAt().waves.length);
});

test('native Tibia tiles and deck cells share one world metre without shrinking the fishing area',()=>{
 assert.equal(FISHING_TILE_METRES,1);assert.equal(COAST_PLACEMENT.worldWidth,768);assert.equal(COAST_PLACEMENT.worldHeight,510);
 const origin={x:32100,y:32125},a=coastTilePoint(origin,origin),b=coastTilePoint({x:origin.x+1,y:origin.y},origin),c=coastTilePoint({x:origin.x,y:origin.y+1},origin);
 assert.equal(b.x-a.x,1);assert.equal(a.y-c.y,1);assert.ok(a.x>0&&a.y>0);assert.equal(COAST_PLACEMENT.top,COAST_PLACEMENT.y+170);
});
