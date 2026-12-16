import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../vendor/three/three.module.min.js';
import {HeroAppearancePainter,HERO_RASTER} from '../src/hero-appearance.mjs';
import {bridgeP45Projection} from '../../fishing/src/camera-projection.mjs';

test('actor crops preserve native feet and model screen positions throughout the projection blend',()=>{
 const width=1440,height=900,foot={x:215,y:384,z:1.205},point=new T.Vector3(foot.x,foot.z,-foot.y);
 const camera=new T.PerspectiveCamera(70,width/height,.025,45);camera.position.copy(point).add(new T.Vector3(2,4,6));camera.lookAt(point);camera.updateMatrixWorld(true);
 let captured;
 const painter={raster:HERO_RASTER,renderSprite(actor,now,view){captured=view.camera.clone();return {sourceDepth:view.sourceDepth};}};
 const capture=()=>{const original=camera.projectionMatrix.clone(),tile=HeroAppearancePainter.prototype.perspectiveTile.call(painter,{id:'still'},0,camera,foot,width,height);assert(tile);assert(camera.projectionMatrix.equals(original),'capture must leave the world transition intact');
  const anchor=new T.Vector3().project(captured);assert(Math.abs(anchor.x-(2*HERO_RASTER.x/HERO_RASTER.size-1))<1e-8);assert(Math.abs(anchor.y-(1-2*HERO_RASTER.y/HERO_RASTER.size))<1e-8);
  return [new T.Vector3(),new T.Vector3(.3,1.7,-.2)].map(vertex=>{const local=vertex.clone().project(captured),world=vertex.clone().add(point).project(camera),x=(local.x+1)*HERO_RASTER.size/2,y=(1-local.y)*HERO_RASTER.size/2,sx=(tile.screenFoot.x/tile.screenFoot.w+1)*width/2+(x-HERO_RASTER.x)*tile.screenScale,sy=(1-tile.screenFoot.y/tile.screenFoot.w)*height/2+(y-HERO_RASTER.y)*tile.screenScale;assert(Math.hypot(sx-(world.x+1)*width/2,sy-(1-world.y)*height/2)<1e-8);return local;});};
 capture();const view={camera,width,height,host:{cardinalCamera:true,camera:{x:foot.x-foot.z/2,y:foot.y+foot.z/2,offsetY:0}}};
 for(const mix of [1,.9,.75,.5,.25,.1,.02,0]){
  bridgeP45Projection(view,{u:80,playerWorld:foot},{p45Mix:mix});
  capture();
 }
 // A homogeneous scale changes no screen-space geometry and must not change its tile either.
 const expected=capture();camera.projectionMatrix.multiplyScalar(.125);camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
 assert(capture().every((v,i)=>v.distanceTo(expected[i])<1e-8));
});
