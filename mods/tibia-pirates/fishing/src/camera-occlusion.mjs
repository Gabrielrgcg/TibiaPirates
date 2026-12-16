import {COAST_COVER_BYTE} from './cave-seabed.mjs';
import {declareSourceFloor} from './floor-mask.mjs';
import {RoomCutaway,ROOM_SIZE} from './room-cutaway.mjs';
import * as T from '../../naval/vendor/three/three.module.min.js';
const CUT=Object.freeze({near:.65,growth:.45,start:.02,end:1.05});
export const cameraOccluder=owner=>Boolean(owner?.type==='terrain'||owner?.shipId);

export class CameraOcclusion{
 constructor(rooms=false){
  this.uniforms={
   cameraCutTarget:{value:new T.Vector4()},cameraCutAxis:{value:new T.Vector4()},
   cameraCutStart:{value:CUT.start},cameraCutRadius:{value:CUT.near},cameraCutBase:{value:-1e6}
  };
  if(rooms){
   this.room=new RoomCutaway();
   this.uniforms.oceanCoverMap={value:null};
   this.uniforms.oceanCoverWindow={value:new T.Vector3()};
   this.uniforms.roomSourceFloor=this.room.sourceFloor;
   this.uniforms.roomCutBounds={value:this.room.bounds};
   this.uniforms.roomCutTiles={value:this.room.texture};
  }
 }
 update(target,camera,enabled=true){
  const x=camera.x-target.x,y=camera.y-target.y,z=camera.z-target.z,length2=x*x+y*y+z*z;
  const u=this.uniforms;
  u.cameraCutBase.value=-1e6;u.cameraCutRadius.value=CUT.near;u.cameraCutStart.value=CUT.start;
  u.cameraCutTarget.value.set(target.x,target.y,target.z,enabled?1:0);
  u.cameraCutAxis.value.set(x,y,z,length2>.0001?1/length2:0);
 }
 // The aligned camera uses a sheared projection. Its physical boom points along a different ray.
 updateProjected(target,camera,enabled){
  const front=this.projectedEnd??=new T.Vector3();
  front.copy(target).project(camera);
  front.z-=.001;
  front.unproject(camera).sub(target).normalize();
  const length=camera.userData.p45Mix>0?32:camera.position.distanceTo(target);
  front.multiplyScalar(length).add(target);
  this.update(target,front,enabled);
  // Include the near side of the character capsule, keeping its supporting floor intact.
  this.uniforms.cameraCutStart.value=-.8/Math.max(.01,length);
  this.uniforms.cameraCutBase.value=target.y-.85;
  this.uniforms.cameraCutRadius.value=1.05;
 }
 setOceanCover(map,bounds,viewerFloor){
  if(!this.room)return;
  const u=this.uniforms;u.oceanCoverMap.value=map??null;
  u.oceanCoverWindow.value.copy(bounds);
  if(!map||!(viewerFloor<=7))u.oceanCoverWindow.value.z=0;
 }
 contains(point,sourceFloor,ground=false){
  if(sourceFloor>7&&this.room){
   const u=this.uniforms,b=u.oceanCoverWindow.value,x=Math.floor(point.x-b.x),y=Math.floor(-point.z-b.y);
   if(x>=0&&y>=0&&x<b.z&&y<b.z&&u.oceanCoverMap.value.image.data[2*(y*b.z+x)]===COAST_COVER_BYTE)return true;
  }
  if(this.room?.contains(point.x,-point.z,point.y,sourceFloor))return true;
  if(ground&&sourceFloor>=(this.room?.sourceFloor.value??-1))return false;
  const t=this.uniforms.cameraCutTarget.value,axis=this.uniforms.cameraCutAxis.value;if(!t.w||!axis.w||point.y<this.uniforms.cameraCutBase.value)return false;
  const {x,y,z}=axis,along=((point.x-t.x)*x+(point.y-t.y)*y+(point.z-t.z)*z)*axis.w;if(along<=this.uniforms.cameraCutStart.value||along>=CUT.end)return false;
  const dx=point.x-t.x-along*x,dy=point.y-t.y-along*y,dz=point.z-t.z-along*z,radius=this.uniforms.cameraCutRadius.value+CUT.growth*Math.max(0,Math.min(1,along));return dx*dx+dy*dy+dz*dz<radius*radius;
 }
}

/** Foreground surfaces yield to the orbit; player/creature instances keep their own pixels. */
export function bindCameraOcclusion(material,uniforms){
 if(!material)return;
 if(!material.defaultAttributeValues?.outlineFlag)material.defaultAttributeValues={...material.defaultAttributeValues,outlineFlag:[1]};
 if(material.userData.cameraOcclusion)return;
 if(uniforms.roomCutBounds)material.defaultAttributeValues={...material.defaultAttributeValues,sourceFloor:[-1],orbitGround:[0]};
 material.userData.cameraOcclusion=true;
 const compile=material.onBeforeCompile,key=material.customProgramCacheKey();
 material.onBeforeCompile=(shader,renderer)=>{
  compile?.(shader,renderer);Object.assign(shader.uniforms,uniforms);
  const position=`vec4 orbitPoint=vec4(${shader.vertexShader.includes('#include <project_vertex>')?'transformed':'position'},1.0);
#ifdef USE_BATCHING
orbitPoint=batchingMatrix*orbitPoint;
#endif
#ifdef USE_INSTANCING
orbitPoint=instanceMatrix*orbitPoint;vCameraOccluder=outlineFlag;
#else
vCameraOccluder=1.0;
#endif
vCameraCutPoint=(modelMatrix*orbitPoint).xyz;`;
  const marker='#include <project_vertex>';
  shader.vertexShader=(shader.vertexShader.includes('attribute float outlineFlag')?'':'attribute float outlineFlag;\n')+'varying float vCameraOccluder;varying vec3 vCameraCutPoint;\n'+(shader.vertexShader.includes(marker)?shader.vertexShader.replace(marker,marker+'\n'+position):shader.vertexShader.replace(/}\s*$/,position+'\n}'));
  const room=uniforms.roomCutBounds;
  if(room){
   declareSourceFloor(shader);
   shader.vertexShader='attribute float orbitGround;varying float vOrbitGround;varying float vRoomSourceFloor;\n'+shader.vertexShader.replace(/void main\s*\(\s*\)\s*\{/,m=>m+'\nvRoomSourceFloor=sourceFloor;vOrbitGround=orbitGround;\n');
  }
  const roomShader=room?`uniform vec4 roomCutBounds;uniform sampler2D roomCutTiles;
uniform float roomSourceFloor;varying float vRoomSourceFloor,vOrbitGround;
uniform vec3 oceanCoverWindow;uniform sampler2D oceanCoverMap;
bool oceanObstructed(){
 if(vRoomSourceFloor<=7.||oceanCoverWindow.z<=0.)return false;
 vec2 tile=floor(vec2(vCameraCutPoint.x,-vCameraCutPoint.z)-oceanCoverWindow.xy);
 if(any(lessThan(tile,vec2(0.)))||any(greaterThanEqual(tile,vec2(oceanCoverWindow.z))))return false;
 float value=texture2D(oceanCoverMap,(tile+.5)/oceanCoverWindow.z).r;
 return abs(value-${(COAST_COVER_BYTE/255).toFixed(7)})<.002;
}
bool roomObstructed(){
 bool upperFloor=roomCutBounds.w>1.5&&vRoomSourceFloor>=0.0&&vRoomSourceFloor<roomSourceFloor;
 if(roomCutBounds.w<.5||(!upperFloor&&vCameraCutPoint.y<roomCutBounds.z))return false;
 vec2 uv=(vec2(vCameraCutPoint.x,-vCameraCutPoint.z)-roomCutBounds.xy)/${ROOM_SIZE.toFixed(1)};
 if(any(lessThan(uv,vec2(0.)))||any(greaterThanEqual(uv,vec2(1.))))return false;
 return roomCutBounds.w>1.5||texture2D(roomCutTiles,uv).r>.5;
}`:'';
  shader.fragmentShader=`uniform vec4 cameraCutTarget,cameraCutAxis;uniform float cameraCutStart,cameraCutRadius,cameraCutBase;varying float vCameraOccluder;varying vec3 vCameraCutPoint;
${roomShader}
bool cameraObstructed(){
 ${room?'if(oceanObstructed())return true;':''}
 if(cameraCutTarget.w<.5||vCameraOccluder<.5)return false;
 ${room?'if(roomObstructed())return true; if(vOrbitGround>.5&&vRoomSourceFloor>=roomSourceFloor)return false;':''}
 if(cameraCutAxis.w<=0.||vCameraCutPoint.y<cameraCutBase)return false;
 float along=dot(vCameraCutPoint-cameraCutTarget.xyz,cameraCutAxis.xyz)*cameraCutAxis.w;
 if(along<=cameraCutStart||along>=${CUT.end})return false;
 vec3 delta=vCameraCutPoint-(cameraCutTarget.xyz+along*cameraCutAxis.xyz);float radius=cameraCutRadius+${CUT.growth}*clamp(along,0.,1.);
 return dot(delta,delta)<radius*radius;
}
`+shader.fragmentShader.replace(/void main\s*\(\s*\)\s*\{/,m=>m+'\nif(cameraObstructed())discard;\n');
 };material.customProgramCacheKey=()=>key+':free-orbit-cutaway-v4:'+Boolean(uniforms.roomCutBounds);material.needsUpdate=true;
}
