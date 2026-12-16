import * as THREE from '../../naval/vendor/three/three.module.min.js';
import {coastalBoxes,coastalCandidates,COAST_COLORS} from '../../naval/src/coastal-geometry.mjs';
import {CoastWorldView} from './coast-world-view.mjs';
import {StreamedCoastWorld} from './streamed-coast-world.mjs';

/** Static 64 m chunks; no per-frame uploads or additional simulation bodies. */
export class PerspectiveCoast{
 constructor(scene,waterMaterial=null){this.scene=scene;this.world=new CoastWorldView(scene);this.chunks=[];this.bytes=0;this.material=waterMaterial?waterMaterial.clone():new THREE.MeshLambertMaterial({flatShading:true});this.material.vertexColors=true;if(waterMaterial)this.material.onBeforeCompile=waterMaterial.onBeforeCompile;}
 sync(profile,nativeView){
  const stream=profile?.raster?.stream===true;if(stream!==(this.stream??false)){this.world.dispose();this.world=stream?new StreamedCoastWorld(this.scene):new CoastWorldView(this.scene);this.stream=stream;this.profile=this.key=null;}
  this.world.source(profile?.raster?.url??null,stream?nativeView:undefined);if(profile===this.profile&&this.world.ready===this.worldReady)return;this.profile=profile;this.worldReady=this.world.ready;const key=profile?JSON.stringify(profile)+':'+this.worldReady:null;if(key===this.key)return;this.key=key;this.clear();if(!profile)return;
  const groups=new Map();for(const b of coastalBoxes(profile)){if(this.worldReady&&(this.profile?.land||b.material>=4))continue;const key=Math.floor((b.x+b.w/2)/64)+':'+Math.floor((b.y+b.h/2)/64);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(b);}
  const cube=new THREE.BoxGeometry(1,1,1).toNonIndexed(),points=cube.getAttribute('position'),normals=cube.getAttribute('normal'),color=new THREE.Color();
  for(const boxes of groups.values()){
   const positions=[],colors=[],normal=[];
   for(const b of boxes){color.set(COAST_COLORS[b.material]);for(let i=0;i<points.count;i++){positions.push(b.x+b.w/2+points.getX(i)*b.w,(b.top+b.z)/2+points.getY(i)*(b.top-b.z),-b.y-b.h/2+points.getZ(i)*b.h);normal.push(normals.getX(i),normals.getY(i),normals.getZ(i));colors.push(color.r,color.g,color.b);}}
   const geometry=new THREE.BufferGeometry();for(const [name,data]of [['position',positions],['normal',normal],['color',colors]]){geometry.setAttribute(name,new THREE.Float32BufferAttribute(data,3));this.bytes+=data.length*4;}
   const seabed=new Float32Array(positions.length/3).fill(-1000);geometry.setAttribute('seabed',new THREE.BufferAttribute(seabed,1));this.bytes+=seabed.byteLength;
   geometry.computeBoundingBox();geometry.computeBoundingSphere();const mesh=new THREE.Mesh(geometry,this.material);mesh.userData.waterBed=true;mesh.userData.owner={type:'terrain',islandId:profile.id};this.scene.add(mesh);this.chunks.push(mesh);
  }
  cube.dispose();
 }
 clear(){for(const mesh of this.chunks){mesh.removeFromParent();mesh.geometry.dispose();}this.chunks.length=0;this.bytes=0;}
 cameraBounds(eye){
  if(!this.profile)return [];const result=[];
  if(this.worldReady)result.push(...this.world.cameraBounds(eye));
  for(const b of coastalCandidates(this.profile,eye.x-15,-eye.z-15,eye.x+15,-eye.z+15)){if(this.worldReady&&(this.profile?.land||b.material>=4))continue;const box=new THREE.Box3(new THREE.Vector3(b.x,b.z,-b.y-b.h),new THREE.Vector3(b.x+b.w,b.top,-b.y));if(box.distanceToPoint(eye)<=15)result.push(box);}
  return result;
 }
 dispose(){this.clear();this.world.dispose();this.material.dispose();}
}
