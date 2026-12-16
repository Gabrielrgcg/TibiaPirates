import * as T from '../../naval/vendor/three/three.module.min.js';
import {environmentState} from '../../naval/src/environment-state.mjs';
import {LAND_GROUND_HEIGHT,LAND_STOREY_HEIGHT} from '../../naval/src/land-surfaces.mjs';
import {sunShadowStrength} from './lighting.mjs';
import {WorldLightField,LIGHT_FIELD_SIZE,PLAYER_SHADE_SIZE} from './light-field.mjs';

const MAX_BOXES=384;
const materialFields=new WeakMap();
function shadowMask(canvas){
 return new T.DataTexture(new Uint8Array(canvas.width*canvas.height),canvas.width,canvas.height,T.RedFormat);
}
function uploadMask(texture,canvas){
 const {data}=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height),mask=texture.image.data;
 for(let i=0;i<mask.length;i++)mask[i]=data[i*4+3];
 texture.needsUpdate=true;
}
function instances(scene,geometry,material,capacity){
 const mesh=new T.InstancedMesh(geometry,material,capacity);mesh.count=0;mesh.frustumCulled=false;scene.add(mesh);return mesh;
}
function place(mesh,i,x,y,z,w,d,h,matrix){
 matrix.makeScale(w,h,d).setPosition(x,z,-y);mesh.setMatrixAt(i,matrix);
}
const sunShadowShader=`#include <shadowmap_pars_fragment>
#if defined(USE_SHADOWMAP) && defined(SHADOWMAP_TYPE_PCF)
float worldSunShadow(sampler2D map, vec2 size, float intensity, float bias, float radius, vec4 coord) {
 if (radius != 1.) return getShadow(map, size, intensity, bias, radius, coord);
 vec3 p = coord.xyz / coord.w;
 p.z += bias;
 if (intensity == 0. || any(lessThan(p.xy, vec2(0.))) || any(greaterThan(p, vec3(1.)))) return 1.;
 // With the sun's nearest-filtered unit-radius PCF, the 17 taps occupy nine texels.
 // The inner half-texel taps double up on the centre and the nearer neighbours.
 vec2 side = (step(vec2(.5), fract(p.xy * size)) * 2. - 1.) / size;
 vec2 x = vec2(side.x, 0.), y = vec2(0., side.y);
 float shadow = 4. * texture2DCompare(map,p.xy,p.z)
  + 3. * (texture2DCompare(map,p.xy+x,p.z) + texture2DCompare(map,p.xy+y,p.z))
  + 2. * texture2DCompare(map,p.xy+side,p.z)
  + texture2DCompare(map,p.xy-x,p.z) + texture2DCompare(map,p.xy-y,p.z)
  + texture2DCompare(map,p.xy-side,p.z) + texture2DCompare(map,p.xy+x-y,p.z)
  + texture2DCompare(map,p.xy-x+y,p.z);
 return mix(1., shadow * (1. / 17.), intensity);
}
#define getShadow worldSunShadow
#endif`;
export function applyWorldSunFilter(shader){
 shader.fragmentShader=shader.fragmentShader.replace('#include <shadowmap_pars_fragment>',sunShadowShader);
 // Lambert's direct irradiance is zero on faces pointing away from the sun.
 // Avoid sampling the sun map there, including the back side of cutout scenery.
 if(this?.isMeshLambertMaterial){
  const lights=T.ShaderChunk.lights_fragment_begin.replace(
   '( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap',
   '( directLight.visible && receiveShadow && dot(geometryNormal,directLight.direction)>0. ) ? getShadow( directionalShadowMap');
  shader.fragmentShader=shader.fragmentShader.replace('#include <lights_fragment_begin>',lights);
 }
}
function receiver(mesh,gpu){
 const m=mesh?.material;
 if(!m||!(m.isMeshLambertMaterial||m.isMeshStandardMaterial||m.isMeshPhongMaterial||m.isSpriteMaterial))return;
 mesh.receiveShadow=!m.isSpriteMaterial;
 if(gpu.materials.has(m))return;gpu.materials.add(m);
 const bound=materialFields.get(m);
 if(bound){bound.texture.value=gpu.texture;bound.lower.value=gpu.lower;bound.otherShadows.value=gpu.otherShadows;bound.floors.value=gpu.floors;bound.actors.value=gpu.actors;bound.player.value=gpu.playerShade;bound.anchor.value=gpu.playerAnchor;bound.bounds.value=gpu.bounds.value;return;}
 const field={texture:{value:gpu.texture},lower:{value:gpu.lower},otherShadows:{value:gpu.otherShadows},floors:{value:gpu.floors},actors:{value:gpu.actors},player:{value:gpu.playerShade},anchor:{value:gpu.playerAnchor},bounds:{value:gpu.bounds.value}};materialFields.set(m,field);
 const compile=m.onBeforeCompile,program=m.customProgramCacheKey();
 m.onBeforeCompile=function(shader,renderer){
  compile.call(this,shader,renderer);
  applyWorldSunFilter.call(this,shader);
  shader.uniforms.worldLightField=field.texture;shader.uniforms.worldActorShade=field.actors;shader.uniforms.worldLightBounds=field.bounds;
  shader.uniforms.worldPlayerShade=field.player;shader.uniforms.worldPlayerAnchor=field.anchor;
  shader.uniforms.worldOtherShadows=field.otherShadows;shader.uniforms.worldLowerLights=field.lower;shader.uniforms.worldLitFloors=field.floors;
  if(m.isSpriteMaterial){shader.vertexShader='varying vec3 vWorldLamp;\n'+shader.vertexShader.replace('#include <fog_vertex>','#include <fog_vertex>\nvWorldLamp=modelMatrix[3].xyz;');}
  else shader.vertexShader='varying vec3 vWorldLamp;\n'+shader.vertexShader.replace('#include <project_vertex>',`#include <project_vertex>
vec4 lampVertex=vec4(transformed,1.);
#ifdef USE_BATCHING
 lampVertex=batchingMatrix*lampVertex;
#endif
#ifdef USE_INSTANCING
 lampVertex=instanceMatrix*lampVertex;
#endif
vWorldLamp=(modelMatrix*lampVertex).xyz;`);
  shader.fragmentShader='varying vec3 vWorldLamp;uniform sampler2D worldLightField,worldActorShade,worldPlayerShade,worldLowerLights,worldOtherShadows;uniform vec4 worldLitFloors;uniform vec4 worldPlayerAnchor;uniform vec4 worldLightBounds;\n'+shader.fragmentShader.replace('#include <opaque_fragment>',`
vec2 lampUv=(vec2(vWorldLamp.x,-vWorldLamp.z)-worldLightBounds.xy)/${LIGHT_FIELD_SIZE.toFixed(1)}+.5;
float lampZ=vWorldLamp.y-worldLightBounds.z;
if(worldLightBounds.w>0.){
 float below=clamp((${LAND_GROUND_HEIGHT}-vWorldLamp.y)/${LAND_STOREY_HEIGHT},0.,1.);
 ${m.isSpriteMaterial?'outgoingLight*=mix(worldLitFloors.w,1.,below);':'outgoingLight+=reflectedLight.indirectDiffuse*below*(worldPlayerAnchor.w-1.);'}
}
${m.isSpriteMaterial?'':'vec3 floorNormal=cross(dFdx(vWorldLamp),dFdy(vWorldLamp));'}
if(worldLightBounds.w>0. && lampZ>=-.08 && lampZ<${(LAND_STOREY_HEIGHT-.08).toFixed(3)} && all(greaterThan(lampUv,vec2(0))) && all(lessThan(lampUv,vec2(1)))){
 vec4 lamp=texture2D(worldLightField,lampUv);
 float edge=2.*max(abs(lampUv.x-.5),abs(lampUv.y-.5));
 outgoingLight+=diffuseColor.rgb*lamp.rgb*lamp.a*1.65*(1.-smoothstep(.82,1.,edge));
 ${m.isSpriteMaterial?'':`if(lampZ<.9 && floorNormal.y>.5*length(floorNormal)){
  outgoingLight*=1.-texture2D(worldActorShade,lampUv).r;
  vec2 uv=(vec2(vWorldLamp.x,-vWorldLamp.z)-worldPlayerAnchor.xy)/${PLAYER_SHADE_SIZE.toFixed(1)}+.5;
  if(worldPlayerAnchor.z>0. && all(lessThan(abs(uv-.5),vec2(.5)))) outgoingLight*=1.-texture2D(worldPlayerShade,uv).r;
 }`}
}else if(worldLightBounds.w>0. && worldLitFloors.y>worldLitFloors.x && all(lessThan(abs(lampUv-.5),vec2(.5)))){
 float f=7.-floor((vWorldLamp.y-${LAND_GROUND_HEIGHT}+.08)/${LAND_STOREY_HEIGHT});
 if(f>worldLitFloors.x && f<=worldLitFloors.y){
  float slot=f-worldLitFloors.x-1.;vec2 tile=vec2(mod(slot,worldLitFloors.z),floor(slot/worldLitFloors.z));
  vec2 sourceUv=(tile+clamp(lampUv,.004,.996))/worldLitFloors.z;
  vec4 lamp=texture2D(worldLowerLights,sourceUv);
  ${m.isSpriteMaterial?'':'if(floorNormal.y>.5*length(floorNormal))outgoingLight*=1.-texture2D(worldOtherShadows,sourceUv).a;'}
  float edge=2.*max(abs(lampUv.x-.5),abs(lampUv.y-.5));
  outgoingLight+=diffuseColor.rgb*lamp.rgb*lamp.a*1.65*(1.-smoothstep(.82,1.,edge));
 }
}
#include <opaque_fragment>`);
 };
 m.customProgramCacheKey=()=>program+':mmo-world-light';m.needsUpdate=true;
}
export class WorldLightView{
 constructor(host){
  this.host=host;this.field=new WorldLightField();this.matrix=new T.Matrix4();
  this.crewUniforms={crewLamps:{value:null},crewFloorAtlas:{value:null},crewFloorRange:{value:new T.Vector4()},
   crewLampBounds:{value:new T.Vector4()},crewLightSize:{value:LIGHT_FIELD_SIZE}};
 }
 pressure(now){
  const host=this.host,target=host.targetFrameMs||33,elapsed=now-this.lastFrame;
  if(elapsed===0)return;
  this.lastFrame=now;
  if(elapsed>0&&elapsed<250&&!host.cameraController?.transition)
   this.intervalRatio=(this.intervalRatio??1)*.92+elapsed/target*.08;
  if(now<(this.pressureAt??0))return;this.pressureAt=now+250;
  const ratio=host.frameMs/target;
  this.workRatio=(this.workRatio??ratio)*.85+ratio*.15;
  this.field.slow=host.presentation.value.quality==='low'||this.workRatio>(this.field.slow?.70:.94)
   ||this.intervalRatio>(this.field.slow?1.08:1.25);
 }
 finishFrame(now){
  const f=this.field;
  if(f.surface?.isConnected&&(f.surfaceAt!==now||!f.enabled||this.host.cameraPose?.opacity>0)){
   f.surface.hidden=true;f.surface.remove();
  }
 }
 positions(state,alpha){
  const host=this.host,ships=host.frameShipsByTeam;
  return a=>{const ship=ships?.get(a.team)??state.ships.find(s=>s.team===a.team);return ship?host.crewPosition(a,ship,alpha):a.worldPosition;};
 }
 p45({state,items,alpha,now,visibleCrew,player,playerWorld}){
  const host=this.host;if(!player||!this.field.enabled||host.cameraPose?.opacity>0)return;
  this.pressure(now);const get=this.positions(state,alpha),sun=environmentState(host.oceanTime,state.oceanEffects,host.skyMode??'auto');
  this.field.drawP45(host,items,sun,player,state,get,now,visibleCrew,playerWorld);
 }
 attach(view){
  this.release();this.field.allocate();const texture=new T.CanvasTexture(this.field.image),actors=shadowMask(this.field.actorShade),playerShade=shadowMask(this.field.playerShade);
  const lower=new T.Texture(),otherShadows=new T.Texture();
  for(const map of [texture,actors,playerShade,lower,otherShadows]){map.flipY=false;map.generateMipmaps=false;map.minFilter=map.magFilter=T.LinearFilter;}
  const proxy=instances(view.scene,new T.BoxGeometry(),new T.MeshBasicMaterial({colorWrite:false,depthWrite:false}),MAX_BOXES);proxy.castShadow=true;
  // The shadow pass uses Three's depth material. Cull the proxy triangles in the color pass.
  proxy.material.onBeforeCompile=shader=>{shader.vertexShader=shader.vertexShader.replace('#include <project_vertex>','#include <project_vertex>\ngl_Position=vec4(2.,2.,2.,1.);');};
  const sun=view.sun,shadow=sun.shadow;
  shadow.mapSize.set(512,512);Object.assign(shadow.camera,{left:-16,right:16,top:16,bottom:-16,near:.5,far:150});shadow.camera.updateProjectionMatrix();shadow.normalBias=.025;shadow.bias=-.0004;shadow.autoUpdate=false;
  sun.castShadow=true;view.scene.add(sun.target);
  const shadows=view.renderer.shadowMap,previousShadowUpdate=shadows.autoUpdate;
  shadows.enabled=true;shadows.autoUpdate=false;

  this.gpu={view,previousShadowUpdate,texture,actors,playerShade,lower,otherShadows,floors:new T.Vector4(),playerAnchor:new T.Vector4(),proxy,bounds:{value:new T.Vector4()},materials:new WeakSet()};
  const crew=this.crewUniforms;
  crew.crewLamps.value=texture;crew.crewFloorAtlas.value=lower;
  crew.crewLampBounds.value=this.gpu.bounds.value;crew.crewFloorRange.value=this.gpu.floors;
 }
 prepareMaterials(view,meshes){
  if(this.gpu?.view!==view)this.attach(view);
  view.sun.castShadow=this.field.enabled;
  if(this.field.enabled){
   for(const mesh of meshes)receiver(mesh,this.gpu);
   for(const mesh of this.itemMeshes?.values()??[])receiver(mesh,this.gpu);
  }
 }
 perspective(view,frame){
  this.pressure(frame.now);if(!this.gpu||this.gpu.view!==view)this.attach(view);
  const g=this.gpu,f=this.field,player=frame.player,get=this.positions(frame.state,frame.alpha),point=frame.playerWorld;
  g.bounds.value.w=Number(f.enabled);g.proxy.visible=f.enabled;
  if(!f.enabled){view.sun.castShadow=false;view.sun.target.position.set(0,0,0);return;}
  f.updateVisible({state:frame.state,player,point,getPosition:get,world:this.host.landClient.world,sun:view.environment.state,now:frame.now},view.floorVisibility);
  if(!f.center){view.sun.shadow.intensity=0;g.bounds.value.w=0;g.proxy.count=0;return;}
  g.bounds.value.set(f.center.x,f.center.y,f.base,1);
  g.floors.set(f.atlasFloor,f.lowerMax,f.atlasGrid,view.environment.shared.uAmbientExposure.value);
  if(g.lowerVersion!==f.lowerVersion){
   if(g.lower.image&&g.lower.image.width!==f.lowerAtlas?.width)g.lower.dispose();
   g.lower.image=f.lowerAtlas??null;
   if(f.lowerAtlas)g.lower.needsUpdate=true;
   if(g.otherShadows.image&&g.otherShadows.image.width!==f.otherShadows?.width)g.otherShadows.dispose();
   g.otherShadows.image=f.otherShadows??null;
   if(f.otherShadows)g.otherShadows.needsUpdate=true;
   g.lowerVersion=f.lowerVersion;
  }
  g.playerAnchor.set(point.x,point.y,Number(f.playerLit&&!player.dead&&(!player.water||Boolean(player.water.carrierId))),.85/Math.max(.01,view.hemi.intensity));
  if(g.playerShapeVersion!==f.playerShapeVersion){uploadMask(g.playerShade,f.playerShade);g.playerShapeVersion=f.playerShapeVersion;}
  if(g.version!==f.version){g.texture.needsUpdate=true;g.version=f.version;}
  if(g.actorVersion!==f.actorVersion){uploadMask(g.actors,f.actorShade);g.actorVersion=f.actorVersion;}
  if(g.receiverVersion!==f.version){
   for(const mesh of view.rigidObjects)receiver(mesh,g);
   for(const batch of view.renderBatches.values())receiver(batch.mesh,g);
   for(const mesh of this.itemMeshes?.values()??[])receiver(mesh,g);
   g.receiverVersion=f.version;
  }
  const sky=view.environment.state,region=f.sunRegion(this.host.landClient.world,frame.state,point,sky.sunY);
  const sunny=Boolean(region);
  const target=view.sun.target.position;
  if(region)target.set(region.x,LAND_GROUND_HEIGHT,-region.y);
  view.sun.position.add(target);view.sun.castShadow=true;
  view.sun.shadow.intensity=sunny?sunShadowStrength(view.environment.state):0;
  if(frame.now<(g.nextShadow??0)&&g.shadowRegion===region&&g.sunny===sunny)return;
  g.nextShadow=frame.now+(f.slow?250:100);
  const changed=g.shadowRegion!==region||g.sunny!==sunny;
  if(changed){
   g.shadowRegion=region;g.sunny=sunny;
   g.proxy.count=sunny?Math.min(MAX_BOXES,region.boxes.length):0;
   for(let i=0;i<g.proxy.count;i++){const [x,y,w,d,b,t]=region.boxes[i];place(g.proxy,i,x+w/2,y+d/2,(b+t)/2,w,d,t-b,this.matrix);}
   g.proxy.instanceMatrix.needsUpdate=true;
  }
  const key=sunny?[sky.sunX,sky.sunY,sky.sunZ].map(n=>Math.round(n*16)).join('/'):'dark';
  if(changed||key!==g.shadowKey){g.shadowKey=key;view.sun.shadow.needsUpdate=true;view.renderer.shadowMap.needsUpdate=true;}
 }
 release(){
  if(!this.gpu)return;
  const {view,texture,actors,playerShade,lower,otherShadows,proxy}=this.gpu;
  proxy.removeFromParent();
  view.renderer.shadowMap.autoUpdate=this.gpu.previousShadowUpdate;
  view.sun.castShadow=false;view.sun.target.removeFromParent();view.sun.target.position.set(0,0,0);
  const dispose=()=>{proxy.geometry.dispose();proxy.material.dispose();proxy.dispose();texture.dispose();actors.dispose();playerShade.dispose();lower.dispose();otherShadows.dispose();};
  const pending=view.programs?.pending;if(pending)void pending.then(dispose,dispose);else dispose();
  this.crewUniforms.crewLamps.value=this.crewUniforms.crewFloorAtlas.value=null;
  this.crewUniforms.crewLampBounds.value.w=0;
  view.sun.shadow.dispose();this.gpu=null;
 }
}
