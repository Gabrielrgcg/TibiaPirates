import {RENDER_DISTANCE} from './render-distance.mjs';
import {bindFloorMask} from './floor-mask.mjs';
import {bindCameraOcclusion,cameraOccluder} from './camera-occlusion.mjs';
import {OUTLINE_RANGE} from '../../naval/src/naval-outline.mjs';
import {SEA_SURFACE_GLSL} from './sea-surface-shader.mjs';
import * as THREE from '../../naval/vendor/three/three.module.min.js';
import {preparePrograms} from '../../naval/src/program-preparation.mjs';

const spriteVertex='uniform mat3 spriteUvTransform;varying vec2 spriteUv;';
const spriteFragment=`uniform sampler2D spriteMap;uniform float spriteAlphaCutoff;varying vec2 spriteUv;
void clipSprite(){if(spriteAlphaCutoff>0.&&texture2D(spriteMap,spriteUv).a<spriteAlphaCutoff)discard;}`;

// Three passes the original mesh and group to the override material for each draw.
function useSpriteCoverage(material){
 const uniforms=material.uniforms,defaultSide=material.side;
 uniforms.spriteMap={value:null};
 uniforms.spriteUvTransform={value:new THREE.Matrix3()};
 uniforms.spriteAlphaCutoff={value:0};
 material.onBeforeRender=(_renderer,_scene,_camera,_geometry,object,group)=>{
  const source=Array.isArray(object.material)?object.material[group.materialIndex]:object.material;
  const map=source.alphaTest>0?source.map:null;
  const cutoff=map?(source.opacity>0?source.alphaTest/source.opacity:2):0;
  material.side=map?source.side:defaultSide;
  if(map?.matrixAutoUpdate)map.updateMatrix();
  const transform=uniforms.spriteUvTransform.value;
  if(uniforms.spriteMap.value===(map??null)&&uniforms.spriteAlphaCutoff.value===cutoff&&(!map||transform.equals(map.matrix)))return;
  uniforms.spriteMap.value=map??null;uniforms.spriteAlphaCutoff.value=cutoff;
  if(map)transform.copy(map.matrix);
  material.uniformsNeedUpdate=true;
 };
}

/** One raster-pixel exterior outline; scene depth keeps nearer players and water in front. */
export class PixelOutline {
 async warmup(){
  if(this.prepared)return;
  await preparePrograms(this.renderer,this.scene,this.camera,null,{draw:()=>!this.disposed});
  const geometry=new THREE.BoxGeometry(1,1,1),scene=new THREE.Scene();
  const colored=new THREE.InstancedMesh(geometry,this.maskMaterial,1);colored.instanceColor=new THREE.InstancedBufferAttribute(new Float32Array([1,1,1]),3);
  const batched=new THREE.BatchedMesh(1,geometry.attributes.position.count,geometry.index.count,this.maskMaterial);batched.addInstance(batched.addGeometry(geometry));
  scene.add(new THREE.Mesh(geometry,this.maskMaterial),new THREE.InstancedMesh(geometry,this.maskMaterial,1),colored,batched);
  try{await preparePrograms(this.renderer,scene,this.camera,this.mask,{draw:()=>!this.disposed});this.prepared=true;}finally{for(const mesh of scene.children)mesh.dispose?.();geometry.dispose();scene.clear();}
 }
 constructor(renderer,seaUniforms,occlusionUniforms){
  this.renderer=renderer;
  this.terrainDepth={value:null};
  const options={minFilter:THREE.NearestFilter,magFilter:THREE.NearestFilter};
  this.color=new THREE.WebGLRenderTarget(1,1,options);this.mask=new THREE.WebGLRenderTarget(1,1,options);
  for(const target of [this.color,this.mask])target.depthTexture=new THREE.DepthTexture(1,1,THREE.UnsignedIntType);
  this.maskMaterial=new THREE.ShaderMaterial({uniforms:{...seaUniforms,outlineRange:{value:new THREE.Vector2(OUTLINE_RANGE.start,OUTLINE_RANGE.end)},distanceFogRange:{value:new THREE.Vector2(RENDER_DISTANCE.near,RENDER_DISTANCE.far)}},
   vertexShader:`${spriteVertex}
    attribute float outlineFlag;varying float selected;varying vec3 surfacePoint;
    #include <batching_pars_vertex>
    void main(){
    #include <batching_vertex>
    spriteUv=(spriteUvTransform*vec3(uv,1.)).xy;
    vec4 p=vec4(position,1.0);
    #ifdef USE_BATCHING
     p=batchingMatrix*p;
    #endif
    #ifdef USE_INSTANCING
     p=instanceMatrix*p;selected=outlineFlag;
    #else
     selected=1.0;
    #endif
    surfacePoint=(modelMatrix*p).xyz;gl_Position=projectionMatrix*(modelViewMatrix*p);}`,
   fragmentShader:SEA_SURFACE_GLSL+spriteFragment+`varying float selected;varying vec3 surfacePoint;uniform vec2 outlineRange,distanceFogRange;
    void main(){clipSprite();float height=surfacePoint.y-seaHeight(vec2(surfacePoint.x,-surfacePoint.z));
     float radial=length(surfacePoint.xz-cameraPosition.xz);if(radial>=distanceFogRange.y)discard;
     float strength=(1.0-smoothstep(distanceFogRange.x,distanceFogRange.y,radial))*selected*smoothstep(0.0,.06,height)*(1.0-smoothstep(outlineRange.x,outlineRange.y,distance(cameraPosition,surfacePoint)));
     gl_FragColor=vec4(selected,strength,0.0,1.0);}`,
  });
  useSpriteCoverage(this.maskMaterial);
  this.floorUniform={value:new THREE.Vector2(-1,16)};bindFloorMask(this.maskMaterial,this.floorUniform);
  if(occlusionUniforms)bindCameraOcclusion(this.maskMaterial,occlusionUniforms);
  this.material=new THREE.ShaderMaterial({depthTest:false,depthWrite:false,uniforms:{image:{value:this.color.texture},mask:{value:this.mask.texture},sceneDepth:{value:this.color.depthTexture},maskDepth:{value:this.mask.depthTexture},pixel:{value:new THREE.Vector2(1,1)}},
   vertexShader:'varying vec2 uvPixel;void main(){uvPixel=uv;gl_Position=vec4(position.xy,0.0,1.0);}',
   fragmentShader:`uniform sampler2D image,mask,sceneDepth,maskDepth;uniform vec2 pixel;varying vec2 uvPixel;
    void main(){vec4 color=texture2D(image,uvPixel);float edge=0.0;float depth=texture2D(sceneDepth,uvPixel).r;
     if(texture2D(mask,uvPixel).r<.5){for(int y=-1;y<=1;y++){for(int x=-1;x<=1;x++){
      vec2 q=uvPixel+vec2(float(x),float(y))*pixel;
      if(texture2D(mask,q).r>.5&&texture2D(maskDepth,q).r<=depth+.000001)edge=max(edge,texture2D(mask,q).g);
     }}}gl_FragColor=vec4(mix(color.rgb,vec3(0.0),edge),color.a);
     #include <colorspace_fragment>
    }`,
  });
  this.scene=new THREE.Scene();this.quad=new THREE.Mesh(new THREE.PlaneGeometry(2,2),this.material);this.scene.add(this.quad);this.camera=new THREE.Camera();
 }
 // Legacy open water and local pools can read terrain depth. Keep their
 // input independent of the ship/scenery silhouettes used for outlines.
 renderWaterBed(scene,camera,size,hidden){
  let needed=false;
  scene.traverseVisible(o=>{if(o.material?.userData?.readsTerrainDepth)needed=true;});
  if(!needed)return;
  if(!this.terrainTarget){
   this.terrainTarget=new THREE.WebGLRenderTarget(size.x,size.y,{minFilter:THREE.NearestFilter,magFilter:THREE.NearestFilter});
   this.terrainDepth.value=this.terrainTarget.depthTexture=new THREE.DepthTexture(size.x,size.y,THREE.UnsignedIntType);
   this.bedMaterial=new THREE.ShaderMaterial({colorWrite:false,side:THREE.DoubleSide,
    vertexShader:spriteVertex+'attribute float orbitGround;varying float ground;void main(){spriteUv=(spriteUvTransform*vec3(uv,1.)).xy;ground=orbitGround;gl_Position=projectionMatrix*(modelViewMatrix*vec4(position,1.));}',
    fragmentShader:spriteFragment+'varying float ground;void main(){if(ground<.5)discard;clipSprite();gl_FragColor=vec4(0.);}'});
   useSpriteCoverage(this.bedMaterial);
   this.bedMaterial.defaultAttributeValues={orbitGround:[1]};
   bindFloorMask(this.bedMaterial,this.floorUniform);
  }
  this.terrainTarget.setSize(size.x,size.y);
  scene.traverse(o=>{if(o.visible&&(o.isMesh||o.isLine||o.isPoints)&&!o.userData.waterBed){hidden.push(o);o.visible=false;}});
  scene.background=null;scene.overrideMaterial=this.bedMaterial;
  this.renderer.setRenderTarget(this.terrainTarget);this.renderer.clear();this.renderer.render(scene,camera);
  hidden.forEach(o=>o.visible=true);hidden.length=0;
 }
 render(scene,camera,batches,rigid=[]){
  const renderer=this.renderer,size=renderer.getDrawingBufferSize(new THREE.Vector2());
  if(this.color.width!==size.x||this.color.height!==size.y){this.color.setSize(size.x,size.y);this.mask.setSize(size.x,size.y);this.material.uniforms.pixel.value.set(1/size.x,1/size.y);}
  const previous=renderer.getRenderTarget(),background=scene.background,override=scene.overrideMaterial,clear=renderer.getClearColor(new THREE.Color()),alpha=renderer.getClearAlpha(),hidden=[];
  try{
   this.renderWaterBed(scene,camera,size,hidden);
   const allowed=new Set([...batches.values()].map(b=>b.mesh));for(const mesh of rigid)if(cameraOccluder(mesh.userData.owner))allowed.add(mesh);
   for(const batch of batches.values()){
    if(batch.retained)continue;
    let flags=batch.mesh.geometry.getAttribute('outlineFlag');
    if(!flags||flags.count<batch.capacity){flags=new THREE.InstancedBufferAttribute(new Float32Array(batch.capacity),1);batch.mesh.geometry.setAttribute('outlineFlag',flags);}
    for(let i=0;i<batch.mesh.count;i++)flags.array[i]=cameraOccluder(batch.owners[i])?1:0;
    flags.clearUpdateRanges();if(batch.mesh.count){flags.addUpdateRange(0,batch.mesh.count);flags.needsUpdate=true;}
   }
   const belongs=o=>{for(let p=o.parent;p;p=p.parent)if(allowed.has(p))return true;return false;};
   // Billboard plants have a camera-facing vertex transform and already carry their native contour.
   scene.traverse(o=>{if(o.visible&&(o.isMesh||o.isLine||o.isPoints)&&(o.userData.liquid||o.material?.userData?.plantBillboard||!allowed.has(o)&&!belongs(o))){hidden.push(o);o.visible=false;}});
   scene.background=null;scene.overrideMaterial=this.maskMaterial;renderer.setRenderTarget(this.mask);renderer.setClearColor(0,0);renderer.clear();renderer.render(scene,camera);
   hidden.forEach(o=>o.visible=true);scene.background=background;scene.overrideMaterial=override;
   renderer.setClearColor(clear,alpha);renderer.setRenderTarget(this.color);renderer.render(scene,camera);
   renderer.setRenderTarget(previous);renderer.render(this.scene,this.camera);
  }finally{hidden.forEach(o=>o.visible=true);scene.background=background;scene.overrideMaterial=override;renderer.setRenderTarget(previous);renderer.setClearColor(clear,alpha);}
 }
 dispose(){this.disposed=true;this.terrainTarget?.dispose();this.bedMaterial?.dispose();this.color.dispose();this.mask.dispose();this.maskMaterial.dispose();this.material.dispose();this.quad.geometry.dispose();}
}
