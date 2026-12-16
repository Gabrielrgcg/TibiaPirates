import * as THREE from '../vendor/three/three.module.min.js';

/** Shared stable tile ownership for GPU-only atlases and optional CPU readback. */
export class NativeAtlas{
 constructor(size,{depthTexture=true,maxTiles=64}={}){if(!Number.isInteger(maxTiles)||maxTiles<1||maxTiles>256)throw Error('Invalid native atlas tile budget.');this.size=size;this.depthTexture=depthTexture;this.maxTiles=maxTiles;this.side=0;this.allocation=0;this.regions=new Map();}
 begin(ids){
  if(ids.length>this.maxTiles)throw Error('Crew exceeds its bounded atlas tile budget.');
  const alive=new Set(ids);for(const id of this.regions.keys())if(!alive.has(id))this.regions.delete(id);
  const side=Math.ceil(Math.sqrt(Math.max(1,ids.length)));if(side<=this.side)return false;
  this.target?.dispose();this.side=side;const width=side*this.size;
  this.target=new THREE.WebGLRenderTarget(width,width,{depthBuffer:true,minFilter:THREE.NearestFilter,magFilter:THREE.NearestFilter});
  if(this.depthTexture)this.target.depthTexture=new THREE.DepthTexture(width,width,THREE.UnsignedIntType);
  this.target.texture.colorSpace=THREE.SRGBColorSpace;this.regions.clear();return true;
 }
 region(id){
  if(!this.regions.has(id)){
   const occupied=new Set([...this.regions.values()].map(r=>r.index));let index=0;while(occupied.has(index))index++;
   if(index>=this.side*this.side)throw Error('Crew exceeds its bounded atlas tile budget.');
   this.regions.set(id,{index,allocation:++this.allocation,x:index%this.side*this.size,y:Math.floor(index/this.side)*this.size,width:this.size,height:this.size});
  }
  return this.regions.get(id);
 }
 dispose(){this.target?.dispose();this.target=null;this.regions.clear();}
}
