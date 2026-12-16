import {boxGroundDistance,RENDER_DISTANCE} from './render-distance.mjs';
import * as THREE from '../../naval/vendor/three/three.module.min.js';

/** Conservative camera visibility, independent of simulation and collision membership. */
export class PerspectiveVisibility {
  constructor() { this.frustum=new THREE.Frustum(); this.matrix=new THREE.Matrix4(); this.bound=new THREE.Sphere();this.radius=RENDER_DISTANCE.far;this.position=new THREE.Vector3(); }
  update(camera) { this.position.copy(camera.position); this.matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse); this.frustum.setFromProjectionMatrix(this.matrix); }
  box(box) { return boxGroundDistance(box,this.position)<this.radius&&this.frustum.intersectsBox(box); }
  sphere(point,radius) { this.bound.center.set(point.x,point.y,point.z); this.bound.radius=radius; return Math.hypot(point.x-this.position.x,point.z-this.position.z)-radius<this.radius&&this.frustum.intersectsSphere(this.bound); }
  segment(a,b) {
    if(Math.hypot(Math.max(Math.min(a.x,b.x)-this.position.x,0,this.position.x-Math.max(a.x,b.x)),Math.max(-Math.max(a.y,b.y)-this.position.z,0,this.position.z+Math.min(a.y,b.y)))>=this.radius)return false;
    for(const {normal:n,constant:d}of this.frustum.planes)if(n.x*a.x+n.y*a.z-n.z*a.y+d<0&&n.x*b.x+n.y*b.z-n.z*b.y+d<0)return false;
    return true;
  }
}
