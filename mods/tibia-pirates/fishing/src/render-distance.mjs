import {RENDER_DISTANCE} from '../../naval/src/view-distance.mjs';
export {RENDER_DISTANCE};
export const CAVE_DISTANCE=Object.freeze({near:4,far:19,prefetch:31});
export const distanceForFloor=floor=>floor>7?CAVE_DISTANCE:RENDER_DISTANCE;
export function fogAmount(distance,near=RENDER_DISTANCE.near,far=RENDER_DISTANCE.far){const t=Math.max(0,Math.min(1,(distance-near)/(far-near)));return t*t*(3-2*t);}
export function boxGroundDistance(box,point){return Math.hypot(Math.max(box.min.x-point.x,0,point.x-box.max.x),Math.max(box.min.z-point.z,0,point.z-box.max.z));}
export function groundRectDistance(x,z,width,depth,point){
 return Math.hypot(Math.max(x-point.x,0,point.x-x-width),Math.max(z-point.z,0,point.z-z-depth));
}
// The ground at the player's feet comes first, followed by the corridor they are entering.
export function terrainPriority(distance,x,z,width,depth,focus){
 return focus?Math.min(distance,3+groundRectDistance(x,z,width,depth,focus)):distance;
}
/** Compose with native lighting/cutaways; positions are interpolated, distance is measured per fragment. */
export function bindDistanceFog(material,uniforms){
 if(!material||material.userData.distanceFogHandled)return;
 if(material.userData.distanceFog){for(const [key,uniform]of Object.entries(uniforms))material.userData.distanceFog[key].value=uniform.value;return;}
 const shared=Object.fromEntries(Object.entries(uniforms).map(([key,uniform])=>[key,{value:uniform.value}]));material.userData.distanceFog=shared;
 const compile=material.onBeforeCompile,key=material.customProgramCacheKey();
 material.onBeforeCompile=(shader,renderer)=>{
  compile?.(shader,renderer);Object.assign(shader.uniforms,shared);
  const position=`vec4 renderPoint=vec4(${shader.vertexShader.includes('#include <project_vertex>')?'transformed':'position'},1.0);
#ifdef USE_INSTANCING
renderPoint=instanceMatrix*renderPoint;
#endif
#ifdef USE_BATCHING
renderPoint=batchingMatrix*renderPoint;
#endif
vRenderPoint=(modelMatrix*renderPoint).xyz;`;
  const marker='#include <project_vertex>';
  shader.vertexShader='varying vec3 vRenderPoint;\n'+(shader.vertexShader.includes(marker)?shader.vertexShader.replace(marker,marker+'\n'+position):shader.vertexShader.replace(/void main\s*\(\s*\)\s*\{/,m=>m+'\n'+position));
  const fog=`gl_FragColor.rgb=mix(gl_FragColor.rgb,renderFogColor,smoothstep(renderFogRange.x,renderFogRange.y,renderDistance));\n`;
  let fragment=shader.fragmentShader.replace('#include <fog_fragment>','').replace(/void main\s*\(\s*\)\s*\{/,m=>m+'\nfloat renderDistance=length(vRenderPoint.xz-cameraPosition.xz);if(renderDistance>=renderFogRange.y)discard;\n');
  const at=fragment.includes('#include <tonemapping_fragment>')?'#include <tonemapping_fragment>':'#include <colorspace_fragment>';
  fragment=fragment.includes(at)?fragment.replace(at,fog+at):fragment.slice(0,fragment.lastIndexOf('}'))+fog+'}';
  shader.fragmentShader='varying vec3 vRenderPoint;uniform vec2 renderFogRange;uniform vec3 renderFogColor;\n'+fragment;
 };material.customProgramCacheKey=()=>key+':horizontal-distance-fog-v2';material.needsUpdate=true;
}
export function bindSceneDistanceFog(scene,uniforms){scene.traverse(o=>{if(o.material)for(const m of Array.isArray(o.material)?o.material:[o.material])bindDistanceFog(m,uniforms);});}
