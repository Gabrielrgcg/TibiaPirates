import * as THREE from '../../naval/vendor/three/three.module.min.js';
import {LAND_STOREY_HEIGHT} from '../../naval/src/land-surfaces.mjs';
import { HERO_RASTER } from '../../naval/src/hero-appearance.mjs';

/** Color stays pixelated; each pixel keeps the GLB's true camera depth for deck/gear occlusion. */
export function createHeroSurface(raster = HERO_RASTER, shared = null, worldLights = null) {
  const size = raster.size;
  const target = shared?.target ?? new THREE.WebGLRenderTarget(size, size, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: true });
  if(!shared){target.texture.colorSpace = THREE.SRGBColorSpace;target.depthTexture = new THREE.DepthTexture(size, size, THREE.UnsignedIntType);}
  const material = new THREE.ShaderMaterial({
    transparent: true,
    defines: worldLights ? { WORLD_CREW_LIGHT: 1 } : {},
    uniforms: { ...(worldLights ? {...worldLights,crewFoot:{value:new THREE.Vector4()}} : {}), colorMap: { value: null }, depthMap: { value: target.depthTexture }, depthRegion:{value:new THREE.Vector4(0,0,1,1)},depthShift:{value:new THREE.Vector3()},depthTransform:{value:new THREE.Matrix4()},bridgeDepth:{value:0},screenBillboard:{value:0},screenFoot:{value:new THREE.Vector4()},screenExtent:{value:new THREE.Vector2()},screenPivot:{value:new THREE.Vector2(raster.x/size,1-raster.y/size)}, pixel: { value: new THREE.Vector2(1 / size, 1 / size) }, light: { value: 1 }, opacity: { value: 1 } },
    vertexShader: `uniform float screenBillboard;uniform vec4 screenFoot;uniform vec2 screenExtent;uniform vec2 screenPivot;varying vec2 vUv;
      #ifdef WORLD_CREW_LIGHT
      uniform sampler2D crewLamps,crewFloorAtlas;uniform vec4 crewLampBounds,crewFoot;
      uniform vec4 crewFloorRange;uniform float crewLightSize;varying vec3 vLamp;
      vec3 incidentLight(){
        vec2 uv=(crewFoot.xy-crewLampBounds.xy)/crewLightSize+.5;
        float edge=2.*max(abs(uv.x-.5),abs(uv.y-.5));
        if(crewLampBounds.w==0.||edge>=1.)return vec3(0.);
        float height=crewFoot.z-crewLampBounds.z,slot=crewFoot.w-crewFloorRange.x-1.;
        vec4 lamp;
        if(height>=-.08&&height<${(LAND_STOREY_HEIGHT-.08).toFixed(3)})lamp=texture2D(crewLamps,uv);
        else if(slot>=0.&&crewFoot.w<=crewFloorRange.y&&crewFloorRange.z>0.){
          vec2 tile=vec2(mod(slot,crewFloorRange.z),floor(slot/crewFloorRange.z));
          lamp=texture2D(crewFloorAtlas,(tile+clamp(uv,.004,.996))/crewFloorRange.z);
        }else return vec3(0.);
        return lamp.rgb*lamp.a*(1.-smoothstep(.82,1.,edge));
      }
      #endif
      void main(){
        #ifdef WORLD_CREW_LIGHT
        vLamp=incidentLight();
        #endif
        vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);
        if(screenBillboard>.5)gl_Position=vec4(screenFoot.xy+(uv-screenPivot)*screenExtent*screenFoot.w,screenFoot.z,screenFoot.w);
      }`,
    fragmentShader: `uniform sampler2D colorMap; uniform sampler2D depthMap; uniform vec4 depthRegion;uniform vec3 depthShift;uniform mat4 depthTransform;uniform float bridgeDepth; uniform vec2 pixel; uniform float light; uniform float opacity; varying vec2 vUv;
      #ifdef WORLD_CREW_LIGHT
      varying vec3 vLamp;
      #endif
      float nativeDepth(vec2 uv){return texture2D(depthMap,depthRegion.xy+clamp(uv,pixel*.5,vec2(1.0)-pixel*.5)*depthRegion.zw).r;}
      void main(){
        vec4 color=texture2D(colorMap,depthRegion.xy+clamp(vUv,pixel*.5,vec2(1.0)-pixel*.5)*depthRegion.zw);if(color.a<.5)discard;
        float depth=nativeDepth(vUv);
        // Outline pixels have no original depth. Inherit the nearest solid neighbor.
        if(depth>.99999){for(int y=-1;y<=1;y++){for(int x=-1;x<=1;x++){depth=min(depth,nativeDepth(vUv+vec2(float(x),float(y))*pixel));}}}
        if(bridgeDepth>.5&&depth<.99999){vec4 clip=depthTransform*vec4(vUv*2.0-1.0,depth*2.0-1.0,1.0);depth=(clip.z/clip.w+1.0)*.5;}
        else if(abs(depthShift.z)>.000001&&depth<.99999){float viewZ=-depthShift.y/(depth*2.0-1.0+depthShift.x)+depthShift.z;depth=((depthShift.x*viewZ+depthShift.y)/(-viewZ)+1.0)*.5;}
        vec3 illumination=vec3(light);
        #ifdef WORLD_CREW_LIGHT
        illumination+=(1.-light)*vLamp;
        #endif
        gl_FragDepth=clamp(depth,0.0,1.0);gl_FragColor=vec4(color.rgb*illumination,opacity);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material); mesh.frustumCulled = false;
  mesh.userData.ownsTarget=!shared;setHeroSurfaceTarget(mesh,target,shared?.region??{x:0,y:0,width:size,height:size},shared?.colorTexture);
  return mesh;
}

export function setHeroSurfaceTarget(mesh,target,region,colorTexture=target.texture){
 mesh.material.uniforms.colorMap.value=colorTexture;mesh.userData.target=target;mesh.userData.region=region;mesh.material.uniforms.depthMap.value=target.depthTexture;
 mesh.material.uniforms.depthRegion.value.set(region.x/target.width,region.y/target.height,region.width/target.width,region.height/target.height);
}
export function disposeHeroSurface(mesh) { if(mesh.userData.ownsTarget)mesh.userData.target.dispose(); mesh.geometry.dispose(); mesh.material.dispose(); mesh.removeFromParent(); }
