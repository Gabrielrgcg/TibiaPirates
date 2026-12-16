import {Matrix4,Vector3} from '../vendor/three/three.module.min.js';

/** Retain the projection that actually produced the cached GPU tile. */
export function recordActorProjection(entry,view){
 if(!view?.sourcePoint)return;
 (entry.sourcePoint??=new Vector3()).copy(view.sourcePoint);
 (entry.captureProjectionInverse??=new Matrix4()).copy(view.camera.projectionMatrixInverse);
}

/** Captured tile clip space → current world clip space, including live actor translation. */
export function actorDepthProjection(entry,camera,point){
 if(!entry.captureProjectionInverse)return null;
 const shift=(entry.depthTranslation??=new Matrix4()).makeTranslation(point.x-entry.sourcePoint.x,point.y-entry.sourcePoint.y,point.z-entry.sourcePoint.z);
 return (entry.depthTransform??=new Matrix4()).copy(camera.projectionMatrix).multiply(shift).multiply(entry.captureProjectionInverse);
}
