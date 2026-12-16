import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../vendor/three/three.module.min.js';
import {HeroAppearancePainter,HERO_RASTER} from '../src/hero-appearance.mjs';
import {PerspectiveRenderer} from '../../fishing/src/perspective-renderer.mjs';
import {bridgeP45Projection} from '../../fishing/src/camera-projection.mjs';
import {recordActorProjection} from '../src/actor-projection.mjs';
import {disposeHeroSurface} from '../../fishing/src/perspective-heroes.mjs';

test('actor pixels follow actual model vertices through 3D to native P45 projection',t=>{
 const target=new T.WebGLRenderTarget(128,128);target.depthTexture=new T.DepthTexture(128,128);t.after(()=>target.dispose());
 for(const mix of [0,.3,.7,1])for(const yaw of [0,1.1,-.7])for(const pitch of [.4,.8,1.2]){
  const width=1200,height=800,foot={x:221,y:348,z:1.205},origin=new T.Vector3(foot.x,foot.z,-foot.y),camera=new T.PerspectiveCamera(70,width/height,.025,45),forward=new T.Vector3(-Math.sin(yaw)*Math.cos(pitch),-Math.sin(pitch),-Math.cos(yaw)*Math.cos(pitch));camera.position.copy(origin).addScaledVector(forward,-8);camera.lookAt(origin);camera.updateMatrixWorld(true);
  let capture;const actor={id:'warrior',team:0},painter={raster:HERO_RASTER,perspectiveTile:HeroAppearancePainter.prototype.perspectiveTile,renderSprite(a,now,view){capture=view.camera.clone();const entry={sourceDepth:view.sourceDepth};recordActorProjection(entry,view);return entry;}},host={selected:actor.id,outfitPainter:painter,landClient:{},crewPosition:()=>foot,cardinalCamera:true,camera:{x:foot.x-foot.z/2,y:foot.y+foot.z/2,offsetY:0}};
  const view=Object.assign(Object.create(PerspectiveRenderer.prototype),{host,camera,width,height,eye:origin,controller:{},environment:{},scene:new T.Scene(),crews:new Map(),crewAtlas:{target,colorTexture:target.texture,begin(){},region:()=>({x:0,y:0,width:128,height:128}),flush(){}}});
  bridgeP45Projection(view,{u:75,playerWorld:foot},{p45Mix:mix});view.crew({state:{crew:[actor]},ships:[{team:0}],alpha:1,now:0,player:actor},{mode:mix?'aligned':'third',arm:8});
  const surface=view.crews.get(actor.id);surface.updateMatrixWorld(true);const u=surface.material.uniforms;
  for(const vertex of [new T.Vector3(),new T.Vector3(.2,1.7,.25),new T.Vector3(-.5,.2,-.4)]){
   const captured=vertex.clone().project(capture),expected=vertex.clone().add(origin).project(camera);let rendered;
   if(u.screenBillboard?.value){const a=u.screenFoot.value,s=u.screenExtent.value,p=u.screenPivot.value;rendered=new T.Vector3(a.x/a.w+((captured.x+1)/2-p.x)*s.x,a.y/a.w+((captured.y+1)/2-p.y)*s.y,0);}
   else rendered=new T.Vector3(captured.x/2,captured.y/2,0).applyMatrix4(surface.matrixWorld).project(camera);
   const pixels=Math.hypot((rendered.x-expected.x)*width/2,(rendered.y-expected.y)*height/2);assert(pixels<1e-6,`actor detached by ${pixels.toFixed(2)} px at mix=${mix},yaw=${yaw},pitch=${pitch}`);
  }
  disposeHeroSurface(surface);
 }
});
