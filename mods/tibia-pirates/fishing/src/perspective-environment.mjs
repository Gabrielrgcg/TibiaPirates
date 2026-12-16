import {SEA_SURFACE_GLSL} from './sea-surface-shader.mjs';
import {bindCameraOcclusion} from './camera-occlusion.mjs';
import {RENDER_DISTANCE} from './render-distance.mjs';
import {OPENING_WINDOW} from '../../naval/src/floor-visibility.mjs';
import * as THREE from '../../naval/vendor/three/three.module.min.js';
import {WATER_PRESET} from '../../naval/src/water-config.mjs';
import {waterLayerTransform} from '../../naval/src/water-coordinates.mjs';
import {environmentState,crewLight} from '../../naval/src/environment-state.mjs';
export {environmentState} from '../../naval/src/environment-state.mjs';
export {waterLayerTransform,layerUv} from '../../naval/src/water-coordinates.mjs';

const worldVertex=(sky=false)=>`varying vec3 vWorld;
void main(){
 vec4 world=modelMatrix*vec4(position,1.0);
 vWorld=world.xyz;
 vec4 clip=projectionMatrix*viewMatrix*world;
 gl_Position=${sky?'clip.xyww':'clip'};
}`;
const mappedWaterVertex=SEA_SURFACE_GLSL+`varying vec3 vWorld;varying float vBottom;
void main(){
 vBottom=position.y;
 vWorld=vec3(position.x,seaHeight(vec2(position.x,-position.z)),position.z);
 gl_Position=projectionMatrix*viewMatrix*vec4(vWorld,1.);
}`;
const skyFragment=`
uniform sampler2D uNoise;uniform float uTime,uDay,uStorm,uAmbientExposure;uniform vec3 uSun,uHorizon;
varying vec3 vWorld;
float noiseAt(vec2 p){return dot(texture2D(uNoise,p).rgb,vec3(.2126,.7152,.0722));}
float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
void main(){
 vec3 d=normalize(vWorld-cameraPosition);float up=max(0.0,d.y);
 vec3 zenith=mix(vec3(.009,.018,.055),vec3(.12,.38,.68),uDay);zenith=mix(zenith,vec3(.055,.075,.10),uStorm*.9);
 vec3 colour=mix(uHorizon,zenith,smoothstep(0.0,.65,up));
 vec2 stars=vec2(atan(d.z,d.x)/6.283185+.5,asin(clamp(d.y,-1.0,1.0))/3.141593+.5)*vec2(720.0,360.0);
 vec2 cell=floor(stars),centre=vec2(hash(cell+3.0),hash(cell+9.0));
 float star=(1.0-smoothstep(.025,.11,length(fract(stars)-centre)))*step(.994,hash(cell));
 colour+=vec3(.65,.77,1.0)*star*(1.0-uDay)*(1.0-uStorm)*smoothstep(.03,.22,up);
 float sunlight=max(0.0,dot(d,normalize(uSun))),moonlight=max(0.0,dot(d,-normalize(uSun)));
 colour+=vec3(1.0,.75,.38)*(pow(sunlight,180.0)*.22+smoothstep(.99935,.9997,sunlight)*2.0)*uDay*(1.0-uStorm*.8);
 colour+=vec3(.6,.72,.9)*smoothstep(.999,.9995,moonlight)*(1.0-uDay)*(1.0-uStorm);
 vec2 cloud=d.xz/max(.16,up+.12)*.32+vec2(uTime*.0015,uTime*.0005);
 float field=noiseAt(cloud)*.58+noiseAt(cloud*2.13+13.0)*.29+noiseAt(cloud*4.31-7.0)*.13;
 float cover=smoothstep(mix(.51,.25,uStorm),mix(.66,.59,uStorm),field)*smoothstep(-.03,.12,d.y);
 vec3 cloudColour=mix(vec3(.09,.12,.19),vec3(.82,.87,.90),uDay);cloudColour=mix(cloudColour,vec3(.14,.17,.20),uStorm);
 colour=mix(colour,cloudColour*(.65+.35*field),cover*mix(.82,.97,uStorm));
 gl_FragColor=vec4(colour*uAmbientExposure,1.0);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}`;
const waterFragment=`
uniform sampler2D uWater0,uWater1,uWater2,uNoise;
#ifdef NATIVE_WATER
uniform vec2 uNativeRepeat;
#endif
#ifdef MAPPED_OCEAN
varying float vBottom;
#else
uniform sampler2D uTerrainDepth;
#endif
uniform vec3 uDiver;uniform mat4 uClipToWorld;uniform vec2 uDepthPixel;
uniform sampler2D uDryOpenings;uniform vec3 uDryWindow;
uniform vec4 uLayerMatrix[3],uReflectionMatrix[2];uniform vec2 uLayerOffset[3],uReflectionOffset[2];
uniform vec3 uBase,uHorizon,uReflectionColour;uniform float uOpacity[3],uReflectionOpacity,uThreshold,uSoftness,uDay,uStorm,uFoam,uAmbientExposure;uniform vec2 uFogRange;
varying vec3 vWorld;
vec2 uvAt(vec2 p,vec4 matrix,vec2 offset){return vec2(dot(p,matrix.xy),dot(p,matrix.zw))+offset;}
float grey(vec2 p){return dot(texture2D(uNoise,p).rgb,vec3(.2126,.7152,.0722));}
void main(){
 if(length(vWorld.xz-cameraPosition.xz)>=uFogRange.y)discard;
 vec2 p=vec2(vWorld.x,-vWorld.z);

 #if !defined(LOCAL_POOL) && !defined(MAPPED_OCEAN)
 if(uDryWindow.z>0.){
  vec2 uv=(p-uDryWindow.xy)/uDryWindow.z;
  if(all(greaterThanEqual(uv,vec2(0)))&&all(lessThan(uv,vec2(1)))){
   float mask=texture2D(uDryOpenings,(floor(p-uDryWindow.xy)+.5)/uDryWindow.z).r;
   if(mask>.5)discard;
  }
 }
 #endif
 #ifdef NATIVE_WATER
 vec3 colour=texture2D(uWater0,vec2(p.x,-p.y)*uNativeRepeat).rgb;
 #else
 vec3 colour=mix(uBase,texture2D(uWater0,uvAt(p,uLayerMatrix[0],uLayerOffset[0])).rgb,uOpacity[0]);
 colour=mix(colour,texture2D(uWater1,uvAt(p,uLayerMatrix[1],uLayerOffset[1])).rgb,uOpacity[1]);
 colour=mix(colour,texture2D(uWater2,uvAt(p,uLayerMatrix[2],uLayerOffset[2])).rgb,uOpacity[2]);
 #endif
 float product=grey(uvAt(p,uReflectionMatrix[0],uReflectionOffset[0]))*grey(uvAt(p,uReflectionMatrix[1],uReflectionOffset[1]));
 float glint=smoothstep(uThreshold-uSoftness,uThreshold+uSoftness,product)*uReflectionOpacity;
 colour=mix(colour,uReflectionColour,glint*mix(.4,1.0,uDay)*(1.0-uStorm*.35));
 vec3 normal=normalize(cross(dFdx(vWorld),dFdy(vWorld)));float slope=dot(normal,normalize(vec3(-.4,1.0,.6)));
 colour*=mix(.35,1.0,uDay)*(1.0-uStorm*.32)*(.88+.12*abs(slope));
 #ifndef NATIVE_WATER
 float foam=smoothstep(.64,.82,grey(p*.22))*max(0.0,1.0-abs(normal.y))*.5*uFoam;
 colour=mix(colour,vec3(.65,.80,.82),min(.35,foam));
 #endif
 colour=mix(colour,uHorizon,smoothstep(uFogRange.x,uFogRange.y,length(vWorld.xz-cameraPosition.xz)));
 vec2 screen=gl_FragCoord.xy*uDepthPixel;
 #ifdef MAPPED_OCEAN
 if(vWorld.y<=vBottom)discard;
 vec4 nearPoint=uClipToWorld*vec4(screen*2.-1.,-1.,1.);
 vec3 ray=normalize(vWorld-nearPoint.xyz/nearPoint.w);
 float path=(vWorld.y-vBottom)/max(.12,abs(ray.y));
 #else
 float depth=texture2D(uTerrainDepth,screen).r;
 vec4 hit=uClipToWorld*vec4(screen*2.-1.,depth*2.-1.,1.);
 float path=depth<.999999?length(hit.xyz/hit.w-vWorld):30.;
 #endif
 if(cameraPosition.y<vWorld.y)path=length(cameraPosition-vWorld);
 float alpha=1.-.93*exp(-.43*path);
 float cover=clamp(alpha+glint*(1.-alpha),.07,1.);
 // An overhead camera needs a clear sightline to the submerged player.
 if(cameraPosition.y>vWorld.y)cover*=1.-.86*smoothstep(.05,1.4,uDiver.z)*(1.-smoothstep(2.,7.,distance(p,uDiver.xy)));
 gl_FragColor=vec4(colour*uAmbientExposure,cover);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}`;

/** Shares the already-loaded classic noise/tinted bitmaps, never re-rasterizes water per frame. */
export class PerspectiveEnvironment{
 constructor(view){
  this.view=view;this.textures=[];this.disposed=false;
  const placeholder=new THREE.DataTexture(new Uint8Array([128,128,128,255]),1,1);placeholder.needsUpdate=true;this.textures.push(placeholder);
  this.shared={uAmbientExposure:{value:1},uNoise:{value:placeholder},uTime:{value:0},uDay:{value:1},uStorm:{value:0},uSun:{value:new THREE.Vector3(-.6,.8,-.6)},uHorizon:{value:new THREE.Color(.45,.65,.78)}};
  const matrixArray=n=>Array.from({length:n},()=>new THREE.Vector4()),offsetArray=n=>Array.from({length:n},()=>new THREE.Vector2());
  this.waterUniforms={...this.shared,uWater0:{value:placeholder},uWater1:{value:placeholder},uWater2:{value:placeholder},uLayerMatrix:{value:matrixArray(3)},uLayerOffset:{value:offsetArray(3)},uReflectionMatrix:{value:matrixArray(2)},uReflectionOffset:{value:offsetArray(2)},
   uBase:{value:new THREE.Color(WATER_PRESET.baseColor)},uOpacity:{value:WATER_PRESET.waterLayers.map(l=>l.opacity)},uReflectionColour:{value:new THREE.Color(WATER_PRESET.reflections.color)},uReflectionOpacity:{value:WATER_PRESET.reflections.opacity},uThreshold:{value:WATER_PRESET.reflections.threshold},uSoftness:{value:WATER_PRESET.reflections.softness},uFoam:{value:1},uFogRange:{value:new THREE.Vector2(RENDER_DISTANCE.near,RENDER_DISTANCE.far)}};
  // Keep the sky at far depth even when a tilted cube corner crosses the scene's far plane.
  this.skyMaterial=new THREE.ShaderMaterial({uniforms:this.shared,vertexShader:worldVertex(true),fragmentShader:skyFragment,side:THREE.BackSide,depthWrite:false,depthTest:false});
  this.sky=new THREE.Mesh(new THREE.BoxGeometry(200,200,200),this.skyMaterial);this.sky.frustumCulled=false;this.sky.renderOrder=-1000;view.scene.add(this.sky);
  this.waterUniforms.uNativeRepeat={value:new THREE.Vector2(1,1)};
  this.waterUniforms.uDiver={value:new THREE.Vector3()};
  this.waterUniforms.uTerrainDepth=view.outline.terrainDepth;
  this.waterUniforms.uDepthPixel=view.outline.material.uniforms.pixel;
  this.waterUniforms.uClipToWorld={value:new THREE.Matrix4()};
  this.waterUniforms.uDryWindow={value:new THREE.Vector3()};this.waterUniforms.uDryOpenings={value:placeholder};
  this.waterMaterial=new THREE.ShaderMaterial({defines:view.host.water.nativeWater?{NATIVE_WATER:1}:{},uniforms:this.waterUniforms,vertexShader:worldVertex(),fragmentShader:waterFragment,side:THREE.DoubleSide,transparent:true,opacity:.82,depthWrite:false,forceSinglePass:true});
  this.mappedWaterMaterial=new THREE.ShaderMaterial({defines:{...this.waterMaterial.defines,MAPPED_OCEAN:1},uniforms:{...this.waterUniforms,...view.seaUniforms},vertexShader:mappedWaterVertex,fragmentShader:waterFragment,side:THREE.DoubleSide,transparent:true,depthWrite:false,forceSinglePass:true});
  this.mappedWaterMaterial.userData.distanceFogHandled=true;
  this.poolMaterial=new THREE.ShaderMaterial({defines:{...this.waterMaterial.defines,LOCAL_POOL:1},uniforms:this.waterUniforms,vertexShader:worldVertex(),fragmentShader:waterFragment,side:THREE.DoubleSide,transparent:true,depthWrite:false,forceSinglePass:true});
  this.waterMaterial.userData.readsTerrainDepth=this.poolMaterial.userData.readsTerrainDepth=true;
  bindCameraOcclusion(this.poolMaterial,view.occlusion.uniforms);
  this.poolMaterial.userData.distanceFogHandled=true;
  this.skyMaterial.userData.distanceFogHandled=this.waterMaterial.userData.distanceFogHandled=true;
  this.ready=this.loadTextures();
 }
 texture(image,colour=false){
  const texture=new THREE.Texture(image);texture.flipY=false;texture.wrapS=texture.wrapT=THREE.RepeatWrapping;
  texture.magFilter=THREE.LinearFilter;texture.minFilter=THREE.LinearMipmapLinearFilter;texture.colorSpace=colour?THREE.SRGBColorSpace:THREE.NoColorSpace;
  texture.anisotropy=Math.min(4,this.view.renderer.capabilities.getMaxAnisotropy());texture.needsUpdate=true;this.textures.push(texture);return texture;
 }
 async loadTextures(){
  const water=this.view.host.water;await water.ready;if(this.disposed)return;
  const image=await water.imagePromise;if(this.disposed)return;if(!image)throw Error('The original water noise could not be loaded.');
  this.shared.uNoise.value=this.texture(image);
  if(water.nativeWater){
   const tile=this.texture(water.nativeWater,true);tile.magFilter=THREE.NearestFilter;
   this.waterUniforms.uWater0.value=tile;
   this.waterUniforms.uNativeRepeat.value.set(32/water.nativeWater.width,32/water.nativeWater.height);
  }else for(let i=0;i<3;i++){const config=WATER_PRESET.waterLayers[i],layer=water.layers.find(l=>l.id===config.id);if(!layer)throw Error('Original water layer missing: '+config.id);this.waterUniforms['uWater'+i].value=this.texture(layer.tile,true);}
  this.textures.shift().dispose();
 }
 update(frame){
  this.waterUniforms.uClipToWorld.value.multiplyMatrices(this.view.camera.matrixWorld,this.view.camera.projectionMatrixInverse);
  const water=frame.player?.water,p=frame.playerWorld;
  this.waterUniforms.uDiver.value.set(p?.x??0,p?.y??0,water?.diving?Math.max(0,water.surfaceZ-p.z):0);
  this.updateOpenings(this.view.floorVisibility?.openings,frame.playerWorld,this.view.caveSeabed);
  this.view.occlusion?.setOceanCover(this.dryMap,this.waterUniforms.uDryWindow.value,this.view.floorVisibility?.floor);
  const view=this.view,h=view.host,state=environmentState(h.oceanTime,frame.state.oceanEffects,h.skyMode??'auto');this.state=state;
  this.waterUniforms.uBase.value.set(frame.state.oceanEffects?.palette?.base??WATER_PRESET.baseColor);
  const u=this.shared;u.uTime.value=h.oceanTime;u.uDay.value=state.day;u.uStorm.value=state.storm;u.uSun.value.set(state.sunX,state.sunY,state.sunZ).normalize();
  const horizon=new THREE.Color().setRGB(.42,.65,.79).lerp(new THREE.Color(.025,.045,.095),1-state.day).lerp(new THREE.Color(.14,.18,.22),state.storm*.85);u.uHorizon.value.copy(horizon);
  // Only skylight fades at night. Local fixtures use the existing world-space light texture.
  const exposure=h.worldLights?.field.enabled ? .035+.965*state.day : 1;
  u.uAmbientExposure.value=exposure;
  view.scene.fog.color.copy(horizon).multiplyScalar(exposure);view.sun.position.copy(u.uSun.value).multiplyScalar(state.sunY>=0?100:-100);view.sun.intensity=exposure*(.25+state.day*1.75)*(1-state.storm*.65);view.sun.color.set(state.day>.5?0xffe4b5:0x9ebfff);
  view.hemi.intensity=exposure*(.65+state.day*1.35)*(1-state.storm*.35);this.crewLight=exposure*crewLight(state);this.sky.position.copy(view.camera.position);this.sky.scale.setScalar(view.rangeBudget?.skyScale??1);
  const previous=frame.before.ships.find(s=>s.id===frame.own.id),current=frame.own.ambientCurrent??frame.own.current,old=previous?.ambientCurrent??previous?.current??current;
  const flow={x:old.x+(current.x-old.x)*frame.alpha,y:old.y+(current.y-old.y)*frame.alpha};h.water.motion.advance(h.oceanTime,flow);
  const assign=(transform,matrix,offset)=>{matrix.set(transform.xx,transform.xy,transform.yx,transform.yy);offset.set(transform.ox,transform.oy);};
  if(!h.water.nativeWater)for(let i=0;i<3;i++){const layer=WATER_PRESET.waterLayers[i];assign(waterLayerTransform(layer,h.water.motion.displacement(layer)),this.waterUniforms.uLayerMatrix.value[i],this.waterUniforms.uLayerOffset.value[i]);}
  for(let i=0;i<2;i++){const layer=WATER_PRESET.reflections.layers[i];assign(waterLayerTransform(layer,{x:layer.velocity.x*h.oceanTime,y:layer.velocity.y*h.oceanTime},true),this.waterUniforms.uReflectionMatrix.value[i],this.waterUniforms.uReflectionOffset.value[i]);}
  this.waterUniforms.uFoam.value=frame.state.oceanEffects?.weather?.foam??1;
 }
 updateOpenings(rows,point,bed){
  const bounds=this.waterUniforms.uDryWindow.value;
  if(!point||(!rows?.length&&!bed)){bounds.z=0;return;}
  const size=OPENING_WINDOW,x=Math.floor(point.x/16)*16-size/2,y=Math.floor(point.y/16)*16-size/2;
  if(rows===this.openingRows&&bed===this.bed&&bed?.revision===this.bedRevision&&bounds.z===size&&bounds.x===x&&bounds.y===y)return;
  this.openingRows=rows;this.bed=bed;this.bedRevision=bed?.revision;
  if(!this.dryMap){
   this.dryMap=new THREE.DataTexture(new Uint8Array(2*size*size),size,size,THREE.RGFormat);
   this.dryMap.minFilter=this.dryMap.magFilter=THREE.LinearFilter;
   this.textures.push(this.dryMap);this.waterUniforms.uDryOpenings.value=this.dryMap;
  }
  const bytes=this.dryMap.image.data,cover=this.cover??=new Uint8Array(size*size);
  bytes.fill(0);cover.fill(0);
  if(bed){
   bed.paintMask(cover,x,y,size,bytes);
   for(let i=0;i<cover.length;i++)bytes[2*i+1]=cover[i];
  }
  for(const [a,b,w,h] of rows??[]){
   const l=Math.max(0,Math.floor(a-x)),r=Math.min(size,Math.ceil(a+w-x));
   for(let j=Math.max(0,Math.floor(b-y));j<Math.min(size,b+h-y);j++)
    for(let i=l;i<r;i++){const k=2*(j*size+i);bytes[k]=255;bytes[k+1]=0;}
  }
  bounds.set(x,y,size);this.dryMap.needsUpdate=true;
 }
 dispose(){this.disposed=true;this.view.scene.remove(this.sky);this.sky.geometry.dispose();this.skyMaterial.dispose();this.waterMaterial.dispose();this.mappedWaterMaterial.dispose();this.poolMaterial.dispose();for(const t of this.textures)t.dispose();this.textures.length=0;}
}
