import {CameraOcclusion} from '../src/camera-occlusion.mjs';
import test from 'node:test';import assert from 'node:assert/strict';
import {environmentState,waterLayerTransform,layerUv,PerspectiveEnvironment} from '../src/perspective-environment.mjs';
import * as THREE from '../../naval/vendor/three/three.module.min.js';
import {WATER_PRESET} from '../../naval/src/water-config.mjs';
import {WaterMotion} from '../../naval/src/water-surface.mjs';
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,`${a} != ${b}`);
test('sky has deterministic day/night cycling, storm blending and explicit preview states',()=>{
 assert.ok(environmentState(0,{}).day>.95);assert.ok(environmentState(300,{}).day<.05);
 assert.deepEqual(environmentState(600,{}),environmentState(0,{}));
 assert.equal(environmentState(0,{},'night').day,0);assert.equal(environmentState(300,{},'day').day,1);
 assert.equal(environmentState(0,{},'storm').storm,1);assert.equal(environmentState(0,{weather:{darkness:.32}}).storm,1);
 const blend=environmentState(0,{weather:{darkness:.16}});assert.ok(blend.storm>0&&blend.storm<1);
 assert.throws(()=>environmentState(0,{},'missing'),/sky/i);
});
test('water coordinates retain the classic rotated/stretched layer phase and current motion',()=>{
 const motion=new WaterMotion();motion.advance(0,{x:1,y:2});motion.advance(3,{x:1,y:2});
 const config=WATER_PRESET.waterLayers[0],drift=motion.displacement(config),transform=waterLayerTransform(config,drift),uv=layerUv({x:12,y:-7},transform),c=Math.cos(config.rotation),s=Math.sin(config.rotation);
 near(uv.x,(c*(12-drift.x)-s*(-7-drift.y))/(config.metres*config.stretch.x));
 near(uv.y,(-s*(12-drift.x)-c*(-7-drift.y))/(config.metres*config.stretch.y));
 const current=waterLayerTransform(WATER_PRESET.waterLayers[2],motion.offset);near(layerUv(motion.offset,current).x,0);near(layerUv(motion.offset,current).y,0);
 motion.advance(3,{x:1,y:2});assert.deepEqual(motion.offset,{x:3,y:6});
});
test('reflection layers preserve their independent counterflow, offsets and original sampling convention',()=>{
 for(const config of WATER_PRESET.reflections.layers){
  const t=5,dx=config.velocity.x*t,dy=config.velocity.y*t,transform=waterLayerTransform(config,{x:dx,y:dy},true),uv=layerUv({x:dx,y:dy},transform);
  near(uv.x,config.offset.x);near(uv.y,config.offset.y);
 }
});
test('sky follows the eye and water reuses classic bitmaps without reallocating or closing them on teardown',async()=>{
 let closed=0;const image={width:256,height:256},tiles=WATER_PRESET.waterLayers.map(()=>({width:256,height:256,close(){closed++;}}));
 const water={ready:Promise.resolve(),imagePromise:Promise.resolve(image),motion:new WaterMotion(),layers:WATER_PRESET.waterLayers.map((l,i)=>({...l,tile:tiles[i]}))};
 const view={host:{water,oceanTime:4,skyMode:'night'},renderer:{capabilities:{getMaxAnisotropy:()=>8}},scene:new THREE.Scene(),camera:new THREE.PerspectiveCamera(),sun:new THREE.DirectionalLight(),hemi:new THREE.HemisphereLight()};view.scene.fog=new THREE.Fog(0,150,250);view.camera.position.set(3,9,-8);
 const depth=new THREE.DepthTexture();
 view.outline={terrainDepth:{value:depth},mask:{depthTexture:new THREE.DepthTexture()},material:{uniforms:{pixel:{value:new THREE.Vector2(1,1)}}}};
 view.occlusion=new CameraOcclusion();
 const environment=new PerspectiveEnvironment(view);
 assert.equal(environment.waterUniforms.uTerrainDepth.value,depth);await environment.ready;
 assert.equal(environment.textures.length,4);assert.equal(environment.shared.uNoise.value.image,image);
 for(let i=0;i<3;i++)assert.equal(environment.waterUniforms['uWater'+i].value.image,tiles[i]);
 const frame={before:{ships:[{id:'ship',ambientCurrent:{x:1,y:2}}]},own:{id:'ship',ambientCurrent:{x:1,y:2}},alpha:.5,state:{oceanEffects:{weather:{darkness:0,foam:1}}}},before=JSON.stringify(frame);
 for(let i=0;i<180;i++)environment.update(frame);
 view.host.skyMode='auto';
 const twilight={...frame,state:{oceanEffects:{palette:{phase:.247},weather:{darkness:0}}}};
 environment.update(twilight);
 assert.ok(environment.state.sunY>0&&environment.state.day<.5);
 assert.ok(view.sun.position.y>0,'a sun just above the horizon must cast from above the terrain');
 view.host.skyMode='night';environment.update(frame);
 assert.deepEqual(environment.sky.position,view.camera.position);assert.equal(environment.state.day,0);assert.ok(view.sun.position.y>0,'night light follows the moon above the horizon');assert.equal(environment.textures.length,4);assert.equal(JSON.stringify(frame),before);
 const nightFill=view.hemi.intensity,nightMoon=view.sun.intensity,nightCrew=environment.crewLight;
 view.host.worldLights={field:{enabled:true}};environment.update(frame);
 assert.ok(view.hemi.intensity<nightFill*.05&&view.sun.intensity<nightMoon*.05);
 assert.ok(environment.crewLight<nightCrew*.05);
 assert.ok(view.scene.fog.color.b<.006);
 view.host.skyMode='day';environment.update(frame);
 assert.equal(view.hemi.intensity,2);assert.equal(view.sun.intensity,2);
 let disposed=0;for(const texture of environment.textures)texture.addEventListener('dispose',()=>disposed++);
 environment.dispose();assert.equal(disposed,4);assert.equal(closed,0);assert.equal(view.scene.children.length,0);
});
