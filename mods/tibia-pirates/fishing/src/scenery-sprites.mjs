import * as T from '../../naval/vendor/three/three.module.min.js';
import {plantBillboardSpec} from './plant-billboards.mjs';

export const SCENERY_SPRITE_LIMIT=32*1048576;
export const scenerySpritePage=model=>'sprite:'+model.id;
export const sourceBillboard=model=>model.sprite?{rect:[0,0,model.sprite.width,model.sprite.height],pivot:model.sprite.pivot,anchor:model.sprite.anchor,rotation:model.sprite.rotation,nativeOrigin:model.sprite.nativeOrigin}:null;
/** Pixel X runs east and pixel Y south; the saved contact pivot stays on the floor. */
export function flatSpriteGeometry(b,page){
 const [x,y,w,h]=b.rect,g=new T.BufferGeometry(),points=[[0,0],[w,0],[w,h],[0,h]].flatMap(([px,py])=>[b.anchor[0]+(px-b.pivot[0])/32,b.anchor[1]+.003,b.anchor[2]+(py-b.pivot[1])/32]);
 g.setAttribute('position',new T.Float32BufferAttribute(points,3));g.setAttribute('normal',new T.Float32BufferAttribute([0,1,0,0,1,0,0,1,0,0,1,0],3));g.setAttribute('uv',new T.Float32BufferAttribute([x/page.width,1-y/page.height,(x+w)/page.width,1-y/page.height,(x+w)/page.width,1-(y+h)/page.height,x/page.width,1-(y+h)/page.height],2));g.setAttribute('landCarve',new T.Float32BufferAttribute([0,0,0,0],1));g.setIndex([0,2,1,0,3,2]);g.computeBoundingBox();g.computeBoundingSphere();return g;
}

/** Ordinary mesh picking also tests alpha for ground sprites. */
export function flatSpriteRaycast({width,height,pixels,bottomUp=false}){
 return function(raycaster,hits){const candidates=[];T.InstancedMesh.prototype.raycast.call(this,raycaster,candidates);for(const hit of candidates){const x=Math.min(width-1,Math.max(0,Math.floor(hit.uv.x*width))),y=Math.min(height-1,Math.max(0,Math.floor((1-hit.uv.y)*height))),py=bottomUp?height-1-y:y;if(pixels[(py*width+x)*4+3]>=3)hits.push(hit);}};
}
export function validateScenerySpriteSpec(s){
 if(s?.nativeOrigin!==undefined&&(!Array.isArray(s.nativeOrigin)||s.nativeOrigin.length!==2||!s.nativeOrigin.every(v=>Number.isInteger(v)&&Math.abs(v)<=4096)))throw Error('Invalid scenery sprite origin.');
 if(!s||!Number.isInteger(s.width)||!Number.isInteger(s.height)||s.width<1||s.height<1||s.width>256||s.height>256||s.length!==s.width*s.height*4||!Number.isInteger(s.offset)||s.offset<0||s.offset+s.length>SCENERY_SPRITE_LIMIT||!Array.isArray(s.pivot)||s.pivot.length!==2||!s.pivot.every((n,i)=>Number.isFinite(n)&&n>=0&&n<=(i?s.height:s.width))||!Array.isArray(s.anchor)||s.anchor.length!==3||!s.anchor.every(n=>Number.isFinite(n)&&Math.abs(n)<=64)||s.rotation!==Math.PI/4)throw Error('Invalid bounded scenery sprite metadata.');return s;
}

/** Native pixels are a bounded range resource, not another always-resident atlas. */
export function encodeScenerySprites(index,source,anchors){
 const items=new Map(source.items.map(i=>[i.id,i])),parts=[];let offset=0;
 for(const model of index.models){const item=items.get(model.id),anchor=anchors.get(model.id);if(!item||!anchor||item.image.width>256||item.image.height>256)throw Error('Missing or oversized scenery sprite '+model.id);let pixels;
  const b=plantBillboardSpec({...item,nativeOrigin:anchor.nativeOrigin??item.nativeOrigin},anchor,images=>{pixels=images[0].lit;return [{page:0,x:0,y:0}];});
  if(offset+pixels.length>SCENERY_SPRITE_LIMIT)throw Error('Scenery sprites exceed their export budget.');
  model.sprite={nativeOrigin:[item.nativeOrigin?.x??32-item.image.width,item.nativeOrigin?.y??32-item.image.height],offset,length:pixels.length,width:item.image.width,height:item.image.height,pivot:b.pivot,anchor:b.anchor,rotation:b.rotation};parts.push(pixels);offset+=pixels.length;
 }
 const bytes=new Uint8Array(offset);let at=0;for(const p of parts){bytes.set(p,at);at+=p.length;}return bytes;
}
export function decodeScenerySprite(bytes,spec){
 validateScenerySpriteSpec(spec);if(!(bytes instanceof Uint8Array)||bytes.length!==spec.length)throw Error('Invalid bounded scenery sprite.');return bytes;
}
export function spriteTexturePixels(pixels,width,height){
 const result=new Uint8Array(pixels.length);for(let y=0;y<height;y++)result.set(pixels.subarray(y*width*4,(y+1)*width*4),(height-1-y)*width*4);return result;
}

/** Selection uses the rendered camera-facing plane and original alpha, without GPU readback. */
export function billboardRaycast(b,{width,height,pixels,bottomUp=false}){
 return function(raycaster,hits){
  if(!raycaster.camera)return;const instance=new T.Matrix4(),world=new T.Matrix4(),root=new T.Vector3(),eye=raycaster.camera.getWorldPosition(new T.Vector3()),normal=new T.Vector3(),right=new T.Vector3(),point=new T.Vector3(),plane=new T.Plane(),delta=new T.Vector3(),c=Math.cos(b.rotation),s=Math.sin(b.rotation);
  for(let i=0;i<this.count;i++){this.getMatrixAt(i,instance);world.multiplyMatrices(this.matrixWorld,instance);root.fromArray(b.anchor).applyMatrix4(world);normal.set(eye.x-root.x,0,eye.z-root.z);if(normal.lengthSq()<1e-8)normal.set(0,0,1);normal.normalize();right.set(normal.z,0,-normal.x);plane.setFromNormalAndCoplanarPoint(normal,root);if(!raycaster.ray.intersectPlane(plane,point))continue;
   delta.copy(point).sub(root);const a=delta.dot(right)*32,d=-delta.y*32,x=b.pivot[0]+a*c+d*s,y=b.pivot[1]-a*s+d*c;if(x<0||y<0||x>=width||y>=height)continue;const py=bottomUp?height-1-Math.floor(y):Math.floor(y);if(pixels[(py*width+Math.floor(x))*4+3]<3)continue;
   const distance=raycaster.ray.origin.distanceTo(point);if(distance<raycaster.near||distance>raycaster.far)continue;hits.push({distance,point:point.clone(),object:this,instanceId:i,faceIndex:0,uv:new T.Vector2(x/width,1-y/height)});
  }
 };
}
