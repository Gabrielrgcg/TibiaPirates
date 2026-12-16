import {profiledShoreVertices,shoreTriangles} from './shore-banks.mjs';
import {landFloorHeight,triangleSurface} from './land-surfaces.mjs';

/** Immutable doubles retain exact collision geometry; only nearby hits need JS objects. */
export class PackedBanks{
 constructor(recipes,key,surfaceCount,profile){
  const meshes=[];
  let count=0;
  for(const [x,y,floor,itemId,mask,...neighbours] of recipes??[]){
   const vertices=profile?profiledShoreVertices(mask,floor,neighbours,profile):shoreTriangles(mask,floor,neighbours).flat(2);
   meshes.push({x,y,floor,itemId,vertices,ground:profile?landFloorHeight(floor):0});
   count+=vertices.length/9;
  }
  this.data=new Float64Array(count*15);this.metadata=new Uint16Array(count*2);
  let index=0;
  for(const {x,y,floor,itemId,vertices,ground} of meshes){
   for(let i=0;i<vertices.length;i+=9,index++){
    const ax=x+vertices[i],ay=y+1-vertices[i+1],az=vertices[i+2]+ground;
    const bx=x+vertices[i+3],by=y+1-vertices[i+4],bz=vertices[i+5]+ground;
    const cx=x+vertices[i+6],cy=y+1-vertices[i+7],cz=vertices[i+8]+ground;
    const left=Math.min(ax,bx,cx),bottom=Math.min(ay,by,cy),low=Math.min(az,bz,cz);
    this.data.set([left,bottom,Math.max(ax,bx,cx)-left,Math.max(ay,by,cy)-bottom,low,Math.max(az,bz,cz)-low,ax,ay,az,bx,by,bz,cx,cy,cz],index*15);
    this.metadata[index*2]=floor;this.metadata[index*2+1]=itemId;
   }
  }
  this.length=count;this.key=key;this.surfaceCount=surfaceCount;this.cache=new Map();this.cacheLimit=Math.min(128,Math.max(1,Math.floor(this.length/8)));
 }
 bounds(index){return this.data.subarray(index*15,index*15+6);}
 intersects(index,left,bottom,right,top,minZ,maxZ,footprint){
  const a=this.data,at=index*15;
  return a[at+4]<=maxZ&&a[at+4]+a[at+5]>=minZ&&a[at]<=right&&a[at]+a[at+2]>=left
    &&a[at+1]<=top&&a[at+1]+a[at+3]>=bottom&&(!footprint||footprint(a[at],a[at+1],a[at+2],a[at+3]));
 }
 item(index){return this.metadata[index*2+1];}
 get(index){
  let value=this.cache.get(index);if(value){this.cache.delete(index);this.cache.set(index,value);return value;}
  const at=index*15+6,a=this.data;
  const t=[[a[at],a[at+1],a[at+2]],[a[at+3],a[at+4],a[at+5]],[a[at+6],a[at+7],a[at+8]]];
  value=triangleSurface(t,this.metadata[index*2],this.key+'/'+(this.surfaceCount+index),this.item(index));this.cache.set(index,value);
  if(this.cache.size>this.cacheLimit)this.cache.delete(this.cache.keys().next().value);return value;
 }
 get retainedBytes(){return this.data.byteLength+this.metadata.byteLength+this.cache.size*448+256;}
 get byteLength(){return this.data.byteLength+this.metadata.byteLength+Math.min(this.length,this.cacheLimit)*448+256;}
}
