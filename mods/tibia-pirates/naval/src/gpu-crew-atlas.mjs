import * as THREE from '../vendor/three/three.module.min.js';
import {NativeAtlas} from './native-atlas.mjs';
import {preparePrograms} from './program-preparation.mjs';
export const GPU_CREW_ATLAS_BYTES=48*1048576;

// Trace directed pixel edges with transparent cells on the left. An inner loop
// encloses a hole; an outer loop lets the ray continue strictly further left.
// Left-turn precedence preserves four-connected transparency at diagonal joins.
const fragment=`uniform sampler2D source;uniform ivec2 origin;uniform int size;out vec4 outlined;
 bool solid(ivec2 p){if(any(lessThan(p,ivec2(0)))||any(greaterThanEqual(p,ivec2(size))))return false;return texelFetch(source,origin+p,0).a>0.0;}
 ivec2 direction(int d){if(d==0)return ivec2(1,0);if(d==1)return ivec2(0,1);if(d==2)return ivec2(-1,0);return ivec2(0,-1);}
 ivec2 leftCell(ivec2 p,int d){if(d==0)return p;if(d==1)return p+ivec2(-1,0);if(d==2)return p-ivec2(1);return p+ivec2(0,-1);}
 bool exterior(ivec2 p){
  for(int d=0;d<4;d++){ivec2 q=p,delta=direction(d);for(int k=0;k<size;k++){q+=delta;if(any(lessThan(q,ivec2(0)))||any(greaterThanEqual(q,ivec2(size))))return true;if(solid(q))break;}}
  for(int phase=0;phase<size;phase++){
   ivec2 ray=p;for(int k=0;k<size;k++){if(solid(ray))break;ray.x--;if(ray.x<0)return true;}
   ivec2 v=ray+ivec2(1),start=v,best=p;int d=3,area=0;bool closed=false;
   for(int step=0;step<4*size*size+1;step++){
    ivec2 a=leftCell(v,d);if(a.x<best.x)best=a;
    if(a.x<=0||a.x>=size-1||a.y<=0||a.y>=size-1)return true;
    ivec2 next=v+direction(d);area+=v.x*next.y-next.x*v.y;int chosen=-1;
    for(int turn=0;turn<4;turn++){int offset=turn==0?1:turn==1?0:turn==2?3:2,candidate=(d+offset)%4;ivec2 b=leftCell(next,candidate),dd=direction(candidate);if(!solid(b)&&solid(b+ivec2(dd.y,-dd.x))){chosen=candidate;break;}}
    if(chosen<0)return false;v=next;d=chosen;if(all(equal(v,start))&&d==3){closed=true;break;}
   }
   if(!closed||area>0||best.x>=p.x)return false;p=best;
  }
  return false;
 }
 void main(){ivec2 p=ivec2(gl_FragCoord.xy)-origin;outlined=texelFetch(source,origin+p,0);if(outlined.a>0.0)return;bool adjacent=false;
  for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++)if(solid(p+ivec2(x,y)))adjacent=true;
  if(!adjacent||!exterior(p))return;outlined=vec4(0.0,0.0,0.0,1.0);
 }`;

/** Color/depth remain on the GPU; exterior outline preserves enclosed holes. */
export class GpuCrewAtlas extends NativeAtlas{
 constructor(renderer,size){
  const side=Math.max(1,Math.min(16,Math.floor(Math.sqrt(GPU_CREW_ATLAS_BYTES/(size*size*12)))));
  super(size,{maxTiles:side*side});this.renderer=renderer;this.dirty=new Map();this.frameReads=this.frameBytes=0;
  this.material=new THREE.ShaderMaterial({glslVersion:THREE.GLSL3,uniforms:{source:{value:null},origin:{value:new THREE.Vector2()},size:{value:size}},vertexShader:'void main(){gl_Position=vec4(position.xy,0.0,1.0);}',fragmentShader:fragment,depthTest:false,depthWrite:false,blending:THREE.NoBlending});
  this.scene=new THREE.Scene();this.mesh=new THREE.Mesh(new THREE.PlaneGeometry(2,2),this.material);this.mesh.frustumCulled=false;this.scene.add(this.mesh);this.camera=new THREE.Camera();
 }
 begin(ids){
  const grew=super.begin(ids);this.dirty.clear();this.frameTiles=0;
  if(grew){this.outlined?.dispose();this.outlined=new THREE.WebGLRenderTarget(this.target.width,this.target.height,{depthBuffer:false,minFilter:THREE.NearestFilter,magFilter:THREE.NearestFilter});this.outlined.texture.colorSpace=THREE.SRGBColorSpace;this.material.uniforms.source.value=this.target.texture;}
 }
 get colorTexture(){return this.outlined.texture;}
 changed(region){this.dirty.set(`${region.x}:${region.y}`,region);}
 async warmup(){await preparePrograms(this.renderer,this.scene,this.camera,this.outlined);if(this.disposed)return;this.changed({x:0,y:0,width:this.size,height:this.size});this.flush();}
 flush(){
  if(!this.dirty.size)return;const r=this.renderer,previous=r.getRenderTarget(),auto=r.autoClear;
  try{
   r.initRenderTarget(this.outlined);r.autoClear=false;
   for(const region of this.dirty.values()){
    this.outlined.viewport.set(region.x,region.y,region.width,region.height);this.outlined.scissor.copy(this.outlined.viewport);this.outlined.scissorTest=true;
    this.material.uniforms.origin.value.set(region.x,region.y);r.setRenderTarget(this.outlined);r.render(this.scene,this.camera);this.frameTiles++;
   }
  }finally{r.autoClear=auto;r.setRenderTarget(previous);this.dirty.clear();}
 }
 dispose(){if(this.disposed)return;this.disposed=true;super.dispose();this.outlined?.dispose();this.mesh.geometry.dispose();this.material.dispose();this.scene.clear();this.dirty.clear();}
}
