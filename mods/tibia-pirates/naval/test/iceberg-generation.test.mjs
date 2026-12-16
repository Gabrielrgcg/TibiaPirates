import test from 'node:test';
import assert from 'node:assert/strict';
import {floatingIceModels,iceProfiles,ICE_BUOYANCY,icePlacement} from '../src/iceberg-models.mjs';
import {sampleIceVolume} from '../scripts/ice-volume.mjs';
import {generateBountyMap,terrainBody} from '../src/bounty-map.mjs';
import {stageIcebergImpact,terrainElevation} from '../src/floating-terrain.mjs';
import {ShipWarsMatch} from '../src/simulation.mjs';
import {COLLISION} from '../src/ship-collision.mjs';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {icebergShapes} from '../src/iceberg-shapes.mjs';

test('volume calibration counts overlapping solids once and matches the authored recipe',()=>{
  const cube={kind:'Cube',x:0,y:0,z:0,sx:32,sy:32,sz:32,rx:0,ry:0,rz:0};
  const measured=sampleIceVolume({scene:{parts:[cube,{...cube}]}},{resolution:16});
  assert.equal(measured.volumeM3,1);assert.ok(Math.abs(measured.waterlineZ-12.8)<1e-8);
  const calibration=JSON.parse(readFileSync(new URL('../assets/icebergs/buoyancy.json',import.meta.url)));
  assert.deepEqual(calibration.density,ICE_BUOYANCY);
  assert.equal(calibration.sourceSha256,createHash('sha256').update(JSON.stringify(icebergShapes)).digest('hex'));
  for(const [id,model]of Object.entries(floatingIceModels)){
    const native=JSON.parse(readFileSync(new URL(`../assets/icebergs/${id}-model.json`,import.meta.url)));
    for(let i=0;i<model.scene.parts.length;i++)for(const key of ['kind','x','y','z','sx','sy','sz','rx','ry','rz','color'])
      assert.equal(native.scene.parts[i][key],model.scene.parts[i][key],`${id} native ${key}`);
  }
});

test('density sets the exposed volume of every berg, plate and path, rather than a fixed fraction of height',()=>{
  assert.equal(ICE_BUOYANCY.iceDensity/ICE_BUOYANCY.waterDensity,.9);
  assert.ok(Object.keys(floatingIceModels).some(id=>id.startsWith('ice-plate')));
  assert.ok(Object.keys(floatingIceModels).some(id=>id.startsWith('ice-path')));
  for(const [id,model]of Object.entries(floatingIceModels)){
    const measured=sampleIceVolume(model,{resolution:40,waterline:0});
    assert.ok(Math.abs(measured.aboveFraction-.1)<.015,`${id}: ${(measured.aboveFraction*100).toFixed(2)}% exposed`);
    assert.ok(iceProfiles[id].volumeM3>0);
    if(id.startsWith('ice-'))assert.ok(iceProfiles[id].heightM<iceProfiles[id].horizontalSizeM*.2,'flat ice remains horizontal');
  }
});

test('1m to 50m placements use measured geometry and scale mass by actual volume',()=>{
  for(const model of Object.keys(floatingIceModels))for(const sizeM of [1,10,50]){
    const p=icePlacement({model,sizeM,x:200,y:100,heading:.4,id:'sized'}),body=terrainBody(p),profile=iceProfiles[model];
    assert.ok(Math.abs(profile.horizontalSizeM*p.scale-sizeM)<1e-6);
    assert.ok(Math.abs(body.mass-ICE_BUOYANCY.iceDensity*profile.volumeM3*p.scale**3)<1e-6);
    assert.ok(Number.isFinite(body.inertia)&&body.inertia>0);
  }
  for(const sizeM of [0,50.1,NaN,Infinity])assert.throws(()=>icePlacement({model:'iceberg-1',sizeM}),RangeError);
  assert.equal(terrainElevation({kind:'iceberg',z:0},2),2,'floating ice follows the waterline without changing equilibrium draft');
});

test('the opening sea is ice-free and later ice fields include fixed plates and paths with safe sizes',()=>{
  assert.equal(generateBountyMap().islands.filter(o=>o.kind.startsWith('ice')).length,0);
  for(const index of [3,5])for(const difficulty of ['story','standard','nightmare']){
    const m=generateBountyMap({index,difficulty}),ice=m.islands.filter(o=>o.kind.startsWith('ice'));
    assert.deepEqual(m,generateBountyMap({index,difficulty}));
    assert.ok(ice.length>0);assert.ok(ice.every(o=>o.sizeM<=15));assert.ok(ice.filter(o=>o.kind==='iceberg').length<=8);
    assert.ok(ice.some(o=>o.shape==='plate'));assert.ok(ice.some(o=>o.shape==='path'));
    for(const o of ice){
      assert.ok(o.sizeM>=1&&o.sizeM<=50);
      assert.ok(o.x-o.radius>=0&&o.x+o.radius<=m.width&&o.y-o.radius>=0&&o.y+o.radius<=m.height);
      for(const p of m.islands)if(o!==p&&o.clusterId!==p.clusterId)assert.ok(Math.hypot(p.x-o.x,p.y-o.y)>p.radius+o.radius+2);
    }
  }
});

test('iceberg contacts use the same hull-HP conversion and solid multiplier as rocks while retaining recoil',()=>{
  const world=new ShipWarsMatch({bots:false}),ship=world.ships[0];
  for(const model of Object.keys(floatingIceModels)){
    const body=terrainBody(icePlacement({id:'hit',model,sizeM:10,x:300,y:100,heading:.3}));
    const hit=stageIcebergImpact(ship,body,4);assert.ok(hit?.energyLost>0);
    assert.ok(Math.abs(hit.damageA-hit.energyLost/COLLISION.energyPerHp*COLLISION.solidDamageMultiplier)<1e-6);
    assert.ok(Math.hypot(body.vx,body.vy)>0);
  }
});
