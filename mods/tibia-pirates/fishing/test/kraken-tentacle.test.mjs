import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {tentacleSkeleton,createTentacleModel,poseTentacle,TENTACLE_CLIPS,TENTACLE_VARIANTS} from '../src/tentacle-animation.mjs';
import {compileSurfaceModel,renderSurfaceModel} from '../../naval/src/surface-compat.mjs';
const purple=0xff773e63;

test('three original Surface Creator tentacles share the Kraken palette and stay editable',()=>{
  const kraken=JSON.parse(readFileSync(new URL('../assets/creatures.json',import.meta.url)))['sea-kraken'];
  assert.ok(kraken.scene.parts.some(p=>p.color===purple));
  assert.equal(TENTACLE_VARIANTS.length,3);
  const silhouettes=new Set();
  for(const variant of TENTACLE_VARIANTS){
    const model=createTentacleModel(variant.id);
    assert.equal(model.options.camera,'Tibia oblique');assert.equal(model.scene.version,2);
    assert.ok(model.scene.parts.length<=128);assert.ok(model.scene.parts.filter(p=>p.name.startsWith('Muscle')).every(p=>p.color===purple));
    assert.ok(model.scene.parts.some(p=>p.name.startsWith('Sucker rim')));
    silhouettes.add(JSON.stringify(model.scene.parts.map(p=>[p.x,p.y,p.z])));
  }
  assert.equal(silhouettes.size,3);
});

test('idle rattles the flexible arm, keeps its root planted and loops without a pop',()=>{
  for(const {id} of TENTACLE_VARIANTS){
    const a=tentacleSkeleton(id,'idle',0),b=tentacleSkeleton(id,'idle',.41),end=tentacleSkeleton(id,'idle',TENTACLE_CLIPS.idle.duration);
    assert.deepEqual(a[0],b[0]);assert.deepEqual(a,end);assert.notDeepEqual(a.slice(2),b.slice(2));
    const lengths=b.slice(1).map((p,i)=>Math.hypot(p.x-b[i].x,p.y-b[i].y,p.z-b[i].z));
    assert.ok(Math.max(...lengths)-Math.min(...lengths)<1e-6,'bones retain their equal arc-length spacing');
  }
});

test('attack coils back, snaps forward into water, holds contact and returns to idle',()=>{
  for(const {id} of TENTACLE_VARIANTS){
    const start=tentacleSkeleton(id,'attack',0),last=tentacleSkeleton(id,'attack',TENTACLE_CLIPS.attack.duration);
    const raised=tentacleSkeleton(id,'attack',TENTACLE_CLIPS.attack.duration*.38);
    const hit=tentacleSkeleton(id,'attack',TENTACLE_CLIPS.attack.impact);
    assert.deepEqual(start,last);assert.deepEqual(start[0],hit[0]);
    assert.ok(Math.max(...raised.map(p=>p.z))>120);
    assert.ok(hit.at(-1).x>175);assert.ok(hit.at(-1).z<10);
    assert.ok(Math.max(...hit.map(p=>p.z))<35);
  }
});

test('posing preserves source recipes, IDs, sucker attachment and arbitrary direction rendering',()=>{
  for(const {id} of TENTACLE_VARIANTS){
    const source=createTentacleModel(id),before=JSON.stringify(source);
    for(const [clip,time] of [['idle',.37],['attack',TENTACLE_CLIPS.attack.impact]]){
      const model=poseTentacle(source,{clip,time});assert.equal(JSON.stringify(source),before);
      assert.deepEqual(model.scene.parts.map(p=>p.id),source.scene.parts.map(p=>p.id));
      const c=compileSurfaceModel(model);
      for(const heading of [0,22.7,90,180,271,359.9]){
        const r=renderSurfaceModel(c,heading);assert.equal(r.clipped,false,`${id} ${clip} ${heading}`);assert.ok(r.ids.some(id=>id>0));
      }
    }
  }
});

test('invalid poses are rejected and an attack is clamped instead of repeating itself',()=>{
  const model=createTentacleModel('spiral');
  assert.throws(()=>poseTentacle(model,{clip:'other',time:0}));assert.throws(()=>poseTentacle(model,{time:NaN}));
  assert.throws(()=>createTentacleModel('missing'));
  assert.deepEqual(tentacleSkeleton('spiral','attack',100),tentacleSkeleton('spiral','attack',TENTACLE_CLIPS.attack.duration));
});

import {tentaclePreviewState} from '../src/tentacle-preview.mjs';
test('entrance preview shows tentacles and their strike before revealing the Kraken body',()=>{
  for(const time of [0,1,2.8,3.88,4.6,5,5.2])assert.equal(tentaclePreviewState('entrance',time).bodyOpacity,0);
  assert.equal(tentaclePreviewState('entrance',3.88).clip,'attack');
  assert.ok(Math.abs(tentaclePreviewState('entrance',3.88).impactAge)<1e-8);
  assert.ok(tentaclePreviewState('entrance',5.8).bodyOpacity>0);
  assert.equal(tentaclePreviewState('entrance',7).bodyOpacity,1);
  assert.equal(tentaclePreviewState('attack',2).clip,'idle');
});

test('maximum idle strength and every attack phase remain unclipped through intermediate headings',()=>{
  for(const {id} of TENTACLE_VARIANTS){const model=createTentacleModel(id);
    for(const clip of ['idle','attack'])for(const phase of [0,.2,.38,.48,.6,.69,.85,1]){
      const posed=poseTentacle(model,{clip,time:phase*TENTACLE_CLIPS[clip].duration,rattle:2});
      const compiled=compileSurfaceModel(posed);
      for(const heading of [0,22.7,90,135,180,225,270,315]){
        const r=renderSurfaceModel(compiled,heading);assert.equal(r.clipped,false,`${id} ${clip} ${phase} ${heading}`);
      }
    }
  }
});

test('shipped editable tentacle bind recipes match the geometry used by collision and animation',()=>{
 for(const {id} of TENTACLE_VARIANTS){const asset=JSON.parse(readFileSync(new URL(`../assets/kraken-tentacles/${id}.json`,import.meta.url))),source=JSON.parse(JSON.stringify(createTentacleModel(id)));
  assert.deepEqual(asset.scene,source.scene);assert.deepEqual(asset.rig,source.rig);assert.deepEqual(asset.options,source.options);
 }
});
