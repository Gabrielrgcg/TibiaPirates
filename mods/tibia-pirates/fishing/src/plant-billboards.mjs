import * as THREE from '../../naval/vendor/three/three.module.min.js';

// Standing small vegetation in the native mainland inventory. Trees, cacti,
// mushrooms and flat ground coverings retain their authored geometry.
const PLANT_IDS=new Set([2100,2101,2102,2103,2104,2740,2741,2742,2747,2748,2752,2753,2760,2767,2769,2774,2777,2778,2780,2781,2782,2784,2785,2786,3994,3995,4000,4001,4017,4149,4163]);
export const isBillboardPlant=id=>PLANT_IDS.has(id);

export function plantSpritePixels({width,height,runs}){
 if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||width>1022||height>1022||!Array.isArray(runs)||runs.length%2)throw Error('Invalid plant sprite.');
 const pixels=new Uint8Array(width*height*4);let at=0;
 for(let i=0;i<runs.length;i+=2){const count=runs[i],color=runs[i+1];if(!Number.isInteger(count)||count<1||at+count>width*height||!Number.isInteger(color)||color<0||color>0xffffffff)throw Error('Invalid plant sprite runs.');for(let j=0;j<count;j++){const offset=at++*4;pixels[offset]=color&255;pixels[offset+1]=(color>>>8)&255;pixels[offset+2]=(color>>>16)&255;pixels[offset+3]=color>>>24;}}
 if(at!==width*height)throw Error('Incomplete plant sprite.');return pixels;
}

export function plantBillboardSpec(source,anchor,allocate){
 const {width,height}=source.image,lit=plantSpritePixels(source.image);let support=-Infinity,x=0,y=0,count=0;
 // The lowest opaque edge after the 45-degree correction touches the ground.
 // Keep its world location at the saved model's anchor, rather than the canvas centre.
 for(let py=0;py<height;py++)for(let px=0;px<width;px++)if(lit[(py*width+px)*4+3]){const edge=px+py+2;if(edge>support){support=edge;x=y=count=0;}if(edge===support){x+=px+1;y+=py+1;count++;}}
 if(!count)throw Error('Empty plant sprite.');const [tile]=allocate([{width,height,lit,glow:new Uint8Array(lit.length)}]);
 return {page:tile.page,rect:[tile.x,tile.y,width,height],pivot:[x/count,y/count],anchor:[((source.nativeOrigin?.x??0)+anchor.x)/32,0,((source.nativeOrigin?.y??0)+anchor.y)/32],rotation:Math.PI/4};
}

export function plantBillboardPoint(b,x,y){
 const dx=(x-b.pivot[0])/32,dy=(y-b.pivot[1])/32,c=Math.cos(b.rotation),s=Math.sin(b.rotation);
 return [b.anchor[0]+dx*c-dy*s,b.anchor[1]-dx*s-dy*c,b.anchor[2]];
}

export function plantBillboardGeometry(b,page){
 // Raise the upper edge along the P45 viewing ray. Depth changes while native screen XY stays fixed.
 const [x,y,w,h]=b.rect,points=[[0,0],[w,0],[w,h],[0,h]].map(p=>plantBillboardPoint(b,...p)),g=new THREE.BufferGeometry();
 const origin=b.nativeOrigin??[32-w,32-h];
 const native=[[0,0],[w,0],[w,h],[0,h]].map(([px,py])=>{
  const lift=Math.max(0,(b.pivot[1]-py)/32)+1/256;
  return [(origin[0]+px)/32+lift/2,lift,(origin[1]+py)/32+lift/2];
 });
 g.setAttribute('nativeSpritePosition',new THREE.Float32BufferAttribute(native.flat(),3));
 g.setAttribute('position',new THREE.Float32BufferAttribute(points.flat(),3));g.setAttribute('normal',new THREE.Float32BufferAttribute(Array(4).fill([0,0,1]).flat(),3));
 g.setAttribute('uv',new THREE.Float32BufferAttribute([x/page.width,1-y/page.height,(x+w)/page.width,1-y/page.height,(x+w)/page.width,1-(y+h)/page.height,x/page.width,1-(y+h)/page.height],2));
 g.setAttribute('plantPivot',new THREE.Float32BufferAttribute(Array(4).fill(b.anchor).flat(),3));g.setAttribute('landCarve',new THREE.Float32BufferAttribute([0,0,0,0],1));g.setIndex([0,2,1,0,3,2]);
 const radius=Math.max(...points.map(p=>Math.abs(p[0]-b.anchor[0])))+1e-6,minY=Math.min(...points.map(p=>p[1]))-1e-6,maxY=Math.max(...points.map(p=>p[1]))+1e-6;
 g.boundingBox=new THREE.Box3(new THREE.Vector3(b.anchor[0]-radius,minY,b.anchor[2]-radius),new THREE.Vector3(b.anchor[0]+radius,maxY,b.anchor[2]+radius));for(const p of native)g.boundingBox.expandByPoint(new THREE.Vector3(...p));g.boundingSphere=g.boundingBox.getBoundingSphere(new THREE.Sphere());return g;
}

/** Scenery instance transforms are translations; yaw is derived on the GPU. */
export function bindPlantBillboard(material){
 const compile=material.onBeforeCompile,key=material.customProgramCacheKey();material.userData.plantBillboard=true;
 const aligned={value:0},before=material.onBeforeRender;
 material.onBeforeRender=function(renderer,scene,camera,...args){
  before.call(this,renderer,scene,camera,...args);
  aligned.value=camera.userData.p45Mix??0;
 };
 material.onBeforeCompile=(shader,renderer)=>{
  compile(shader,renderer);(shader.uniforms??={}).plantAligned=aligned;shader.vertexShader='uniform float plantAligned; attribute vec3 nativeSpritePosition; attribute vec3 plantPivot;\n'+shader.vertexShader;
  shader.vertexShader=shader.vertexShader.replace('#include <beginnormal_vertex>',`vec4 plantRoot=vec4(plantPivot,1.0);
#ifdef USE_BATCHING
plantRoot=batchingMatrix*plantRoot;
#endif
#ifdef USE_INSTANCING
plantRoot=instanceMatrix*plantRoot;
#endif
plantRoot=modelMatrix*plantRoot;
vec3 plantDelta=cameraPosition-plantRoot.xyz;
float plantDistance=length(plantDelta.xz);
vec3 plantRight=plantDistance>0.0001?vec3(plantDelta.z,0.0,-plantDelta.x)/plantDistance:vec3(1.0,0.0,0.0);
#include <beginnormal_vertex>
objectNormal=normalize(mix(vec3(-plantRight.z,0.0,plantRight.x),vec3(0.,1.,0.),plantAligned));`);
  shader.vertexShader=shader.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
transformed=plantPivot+plantRight*(position.x-plantPivot.x)+vec3(0.0,position.y-plantPivot.y,0.0);
transformed=mix(transformed,nativeSpritePosition,smoothstep(0.0,1.0,plantAligned));`);
 };
 material.customProgramCacheKey=()=>key+':plant-billboard-v2';return material;
}
