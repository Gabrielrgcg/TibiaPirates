import * as THREE from '../vendor/three/three.module.min.js';
import {floorAtHeight} from './land-surfaces.mjs';

export function bindLandCutaway(material,uniform,{clipCeiling=false}={}){
 if(!material||material.userData.landCutaway)return;material.userData.landCutaway=true;material.defaultAttributeValues={...material.defaultAttributeValues,landCarve:[0]};
 const compile=material.onBeforeCompile,programKey=material.customProgramCacheKey();material.onBeforeCompile=(shader,renderer)=>{
  compile?.(shader,renderer);shader.uniforms.landCutaway=uniform;shader.uniforms.landRampA=uniform.rampsA;shader.uniforms.landRampB=uniform.rampsB;shader.uniforms.landRampCount=uniform.rampCount;shader.uniforms.landPropCeiling=uniform.propCeiling;shader.uniforms.landVoidA=uniform.voidsA;shader.uniforms.landVoidB=uniform.voidsB;shader.uniforms.landVoidCount=uniform.voidCount;
  shader.vertexShader='attribute float landCarve;varying float vLandCarve;varying vec3 vLandPosition;\n'+shader.vertexShader;
  shader.vertexShader=shader.vertexShader.replace('#include <project_vertex>','#include <project_vertex>\nvLandCarve=landCarve;vec4 landPosition = vec4(transformed, 1.0);\n#ifdef USE_INSTANCING\nlandPosition = instanceMatrix * landPosition;\n#endif\n#ifdef USE_BATCHING\nlandPosition = batchingMatrix * landPosition;\n#endif\nvLandPosition = (modelMatrix * landPosition).xyz;');
  shader.fragmentShader='uniform vec4 landCutaway;uniform float landPropCeiling;uniform int landRampCount,landVoidCount;uniform vec4 landRampA[12];uniform vec4 landRampB[12];uniform vec4 landVoidA[12];uniform vec4 landVoidB[12];varying float vLandCarve;varying vec3 vLandPosition;\n'+shader.fragmentShader;
  shader.fragmentShader=shader.fragmentShader.replace('#include <clipping_planes_fragment>',`#include <clipping_planes_fragment>
vec3 landP=vec3(vLandPosition.x,-vLandPosition.z,vLandPosition.y);vec2 landDelta=landP.xy-landCutaway.xy;
${clipCeiling?'if(landP.z>=landPropCeiling)discard;':''}
for(int i=0;i<12;i++){if(i>=landVoidCount)break;vec4 a=landVoidA[i];vec2 p=landP.xy-a.xy;if(p.x>=0.&&p.y>=0.&&p.x<=a.z&&p.y<=a.w&&abs(landP.z-landVoidB[i].x)<.08)discard;}
if(landP.z>=landCutaway.z&&dot(landDelta,landDelta)<landCutaway.w)discard;
if(vLandCarve>.5)for(int i=0;i<12;i++){
 if(i>=landRampCount)break;vec4 a=landRampA[i],b=landRampB[i];
 bool horizontal=b.y!=b.z;vec2 p=landP.xy-a.xy;
 float along=horizontal?p.x:p.y,len=horizontal?a.z:a.w,across=horizontal?p.y:p.x,width=horizontal?a.w:a.z;
 float from=b.y,to=horizontal?b.z:b.w;
 float start=to>from?-.2:-1.,end=len+(to>from?1.:.2);
 if(along<start||along>end||across<0.||across>width)continue;
 float lo=floor((along-start)*8.)/8.+start,hi=min(lo+.125,end);
 float h0=b.x+from+(to-from)*clamp((lo-.2)/len,0.,1.),h1=b.x+from+(to-from)*clamp((hi+.2)/len,0.,1.);
 if(landP.z>=min(h0,h1)-.3&&landP.z<=max(h0,h1)+1.8)discard;
}`);
 };material.customProgramCacheKey=()=> programKey+':mainland-cutaway-v6-'+clipCeiling;material.needsUpdate=true;
}
/** Emit closed risers and sides over the continuous walking surface. */
export function appendCrossingMesh(positions,r){
 const horizontal=r[5]!==r[6],ascending=(horizontal?r[6]:r[8])>r[5];
 const flat=r[5]===r[7],steps=!flat&&r[2]===1&&r[3]===1?12:1;
 const vertex=(along,across,z)=>{
  const t=ascending?along:1-along;
  return [r[0]+(horizontal?t:across)*r[2],z+.001,-(r[1]+(horizontal?across:t)*r[3])];
 };
 const quad=(a,b,c,d)=>positions.push(...a,...b,...c,...a,...c,...d);
 const base=r[4],rise=Math.max(r[5],r[6],r[7],r[8]);
 if(!flat)quad(vertex(0,0,base),vertex(0,1,base),vertex(1,1,base),vertex(1,0,base));
 for(let i=0;i<steps;i++){
  const lo=i/steps,hi=(i+1)/steps,end=base+hi*rise,start=steps===1?base:end;
  const a=vertex(lo,0,start),b=vertex(hi,0,end),c=vertex(hi,1,end),d=vertex(lo,1,start);
  quad(a,b,c,d);
  if(flat)continue;
  quad(a,vertex(lo,0,base),vertex(hi,0,base),b);quad(c,vertex(hi,1,base),vertex(lo,1,base),d);
  if(steps>1)quad(a,d,vertex(lo,1,base+lo*rise),vertex(lo,0,base+lo*rise));
  if(i===steps-1)quad(b,vertex(hi,0,base),vertex(hi,1,base),c);
 }
}
export class LandScene{
 constructor(scene){this.scene=scene;this.uniform={value:new THREE.Vector4(0,0,1000000,0),propCeiling:{value:1000000},voidCount:{value:0},rampCount:{value:0},voidsA:{value:Array.from({length:12},()=>new THREE.Vector4())},voidsB:{value:Array.from({length:12},()=>new THREE.Vector4())},rampsA:{value:Array.from({length:12},()=>new THREE.Vector4())},rampsB:{value:Array.from({length:12},()=>new THREE.Vector4())}};this.material=new THREE.MeshLambertMaterial({color:0x9a9485,side:THREE.DoubleSide});this.gateMaterial=new THREE.LineBasicMaterial({color:0x8b8271});}
 update(world,point,visibility){
  if(!world)return;const ceiling=visibility?.localCutaway?null:world.ceiling(point);this.uniform.value.set(point.x,point.y,ceiling===null?1000000:ceiling-.07,ceiling===null?0:49);
  const floor=visibility?.floor??world.support(point)?.floor??floorAtHeight(point.z);
  const first=visibility?.first??(floor<=7?0:floor),last=visibility?.last??(floor<=7?8:floor+1);
  const visible=f=>f>=first&&f<=last;
  const key=[floor,first,last].join(':')+':'+world.revision+':'+(world.mechanismState?.revision??0)+':'+Math.floor(point.x/16)+':'+Math.floor(point.y/16);this.uniform.propCeiling.value=floor>7&&ceiling!==null?ceiling+.02:1000000;if(key===this.key)return;this.key=key;
  const voids=(world.mechanismState?.voids??[]).filter(v=>Math.abs(v[4]-point.z)<3&&Math.hypot(v[0]-point.x,v[1]-point.y)<48).sort((a,b)=>Math.hypot(a[0]-point.x,a[1]-point.y)-Math.hypot(b[0]-point.x,b[1]-point.y)).slice(0,12);for(let i=0;i<12;i++){const v=voids[i];this.uniform.voidsA.value[i].set(v?.[0]??0,v?.[1]??0,v?.[2]??0,v?.[3]??0);this.uniform.voidsB.value[i].set(v?.[4]??0,0,0,0);}
  const nearby=(world.geometry.index.stairs??[]).map(r=>({r,d:Math.hypot(r[0]-point.x,r[1]-point.y)})).filter(v=>v.d<32&&visible(v.r[9])).sort((a,b)=>a.d-b.d).slice(0,12);
  this.uniform.voidCount.value=voids.length;this.uniform.rampCount.value=nearby.length;
  for(let i=0;i<12;i++){const r=nearby[i]?.r;this.uniform.rampsA.value[i].set(r?.[0]??0,r?.[1]??0,r?.[2]??0,r?.[3]??0);this.uniform.rampsB.value[i].set(r?.[4]??0,r?.[5]??0,r?.[6]??0,r?.[8]??0);}

  this.mesh?.removeFromParent();this.mesh?.geometry.dispose();const positions=[],floors=[];
  for(const r of [...(world.geometry.index.stairs??[]),...(world.geometry.index.landings??[])])if(Math.hypot(r[0]-point.x,r[1]-point.y)<80&&visible(r[9])){
   if(r[5]===r[7]&&world.geometry.mappedLandings?.has([r[0],r[1],r[9]].join(':')))continue;
   appendCrossingMesh(positions,r);while(floors.length<positions.length/3)floors.push(r[9]);
  }
  const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));geometry.setAttribute('sourceFloor',new THREE.Float32BufferAttribute(floors,1));geometry.setAttribute('orbitGround',new THREE.Uint8BufferAttribute(new Uint8Array(floors.length).fill(1),1));geometry.computeVertexNormals();this.mesh=new THREE.Mesh(geometry,this.material);this.mesh.userData.waterBed=true;this.mesh.userData.owner={type:'terrain',islandId:'land-stairs'};this.scene.add(this.mesh);
  this.gates?.removeFromParent();this.gates?.geometry.dispose();const lines=[];
  for(const [x,y,z]of world.geometry.index.boundaries??[])if(visible(floorAtHeight(z))&&Math.hypot(x-point.x,y-point.y)<80)for(let i=0;i<=4;i++){const t=.1+i*.2;lines.push(x+.1,z+.02,-y-t,x+.9,z+.02,-y-t,x+t,z+.02,-y-.1,x+t,z+.02,-y-.9);}
  const gateGeometry=new THREE.BufferGeometry();gateGeometry.setAttribute('position',new THREE.Float32BufferAttribute(lines,3));this.gates=new THREE.LineSegments(gateGeometry,this.gateMaterial);this.scene.add(this.gates);
 }
 dispose(){this.mesh?.removeFromParent();this.mesh?.geometry.dispose();this.gates?.removeFromParent();this.gates?.geometry.dispose();this.gateMaterial.dispose();this.material.dispose();}
}
