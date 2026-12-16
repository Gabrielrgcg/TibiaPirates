import * as THREE from '../../naval/vendor/three/three.module.min.js';
import {compileSurfaceModel} from '../../naval/src/surface-compat.mjs';

export const NAVAL_BASIS=new THREE.Matrix4().makeRotationX(-Math.PI/2);
/** Update ranges use scalar elements, not vertices or instances. */
export function markActiveRange(attribute,count){
 attribute.clearUpdateRanges();if(count>0){attribute.addUpdateRange(0,count);attribute.needsUpdate=true;}
}
export const navalPoint=p=>new THREE.Vector3(p.x,p.z??0,-p.y);
export const navalFromPoint=p=>({x:p.x,y:-p.z,z:p.y});
export function navalTransform(x,y,z,heading=0,scale=1){
 return new THREE.Matrix4().compose(new THREE.Vector3(x,y,z),new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,0,1),heading),new THREE.Vector3(scale,scale,scale));
}
/** The same validated recipes/profile expansion as the classic raster worker. */
export function surfaceTemplate(model){
 const compiled=compileSurfaceModel(model),o=model.options,r=Math.PI/180;
 const group=new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(o.rx*r,o.ry*r,o.rz*r,'ZYX')).scale(new THREE.Vector3(o.scale/32,o.scale/32,o.scale/32));
 return compiled.parts.map(({part:p})=>({kind:p.kind,color:p.color,
  matrix:new THREE.Matrix4().compose(new THREE.Vector3(p.x,p.y,p.z),new THREE.Quaternion().setFromEuler(new THREE.Euler(p.rx*r,p.ry*r,p.rz*r,'ZYX')),new THREE.Vector3(p.sx,p.sy,p.sz)).premultiply(group)}));
}
export function rayPlanePoint(ray,height){
 if(Math.abs(ray.direction.y)<1e-8)return null;
 const distance=(height-ray.origin.y)/ray.direction.y;
 return distance>=0?navalFromPoint(ray.at(distance,new THREE.Vector3())):null;
}
