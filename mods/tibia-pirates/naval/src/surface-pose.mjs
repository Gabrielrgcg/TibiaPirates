import {oarModelAtPose} from './oars.mjs';
import {poseSurfaceChain} from './surface-chain.mjs';
import {renderSurfaceModel} from './surface-compat.mjs';
import {weaponModelAtPitch} from './weapon-geometry.mjs';
export const isChainPose=pose=>pose?.kind==='tentacle'||pose?.kind==='chain';
export const surfaceModelAtPose=(model,pose)=>pose?.kind==='weapon'?weaponModelAtPitch(model,pose.model,pose.pitch):isChainPose(pose)?poseSurfaceChain(model,pose.points):oarModelAtPose(model,pose);
export const surfacePoseKey=pose=>!pose?'':isChainPose(pose)?`:${pose.kind}:${pose.clip}:${pose.time}:${pose.waterline??''}${pose.revision===undefined?'':':revision:'+pose.revision}`:`:${pose.yaw}:${pose.pitch}`;
export function renderSurfacePose(compiled,angle,reuse,pose){
  const raster=renderSurfaceModel(compiled,angle,reuse);
  if(pose?.kind==='tentacle'&&Number.isFinite(pose.waterline)){
    const {camera,model:{options:o}}=compiled;
    for(let y=0;y<raster.height;y++)for(let x=0;x<raster.width;x++){
      const i=y*raster.width+x;if(!raster.pixels[i*4+3])continue;
      const z=camera.du[2]*(x+.5-o.x)/o.scale+camera.dv[2]*(y+.5-o.y)/o.scale+camera.w[2]*raster.depths[i];
      if(z<pose.waterline)raster.pixels[i*4+3]=0;
    }
  }
  return raster;
}
