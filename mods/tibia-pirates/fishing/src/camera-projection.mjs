import * as T from '../../naval/vendor/three/three.module.min.js';
/** Exact native P45 shear, expressed in Three world axes (east X, up Y, south Z). */
export function p45WorldClip(width,height,unit,camera){
 const a=2*unit/width,b=2*unit/height;
 return new T.Matrix4().set(a,-a/2,0,-a*camera.x,0,b/2,-b,-.06-2*camera.offsetY/height-b*camera.y,-.0025,-.005,-.0025,.0025*(camera.x-camera.y),0,0,0,1);
}
export function bridgeP45Projection(view,frame,pose){
 const mix=view.projectionMix=view.host.cardinalCamera?(pose.p45Mix??0):0;view.camera.userData.p45Mix=mix;view.camera.userData.p45Unit=frame.u;if(!view.host.cardinalCamera)return;
 const camera=view.camera;camera.updateProjectionMatrix();if(mix<=0)return;
 const target=p45WorldClip(view.width,view.height,frame.u,view.host.camera).multiply(camera.matrixWorld),physical=camera.projectionMatrix.clone();
 const p=frame.playerWorld??view.host.crewPosition(frame.player,frame.own,frame.alpha),feet=new T.Vector4(p.x,p.z,-p.y,1).applyMatrix4(camera.matrixWorldInverse).applyMatrix4(physical),scale=1/Math.max(.01,feet.w);
 physical.multiplyScalar(scale);const weight=mix*mix*(3-2*mix);
 for(let i=0;i<16;i++)camera.projectionMatrix.elements[i]=physical.elements[i]*(1-weight)+target.elements[i]*weight;
 camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
}
