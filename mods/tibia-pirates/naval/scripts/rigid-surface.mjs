import * as T from '../vendor/three/three.module.min.js';
import {primitiveTriangles,png} from './surface-pirates.mjs';

const EPS=1e-6;
const interpolate=(a,b,t)=>({p:a.p.clone().lerp(b.p,t),n:a.n.clone().lerp(b.n,t).normalize()});
function split(poly,plane){
 const inside=[],outside=[];
 for(let i=0;i<poly.length;i++){
  const a=poly[i],b=poly[(i+1)%poly.length],da=plane.n.dot(a.p)-plane.d,db=plane.n.dot(b.p)-plane.d;
  if(da<=EPS)inside.push(a);if(da>=-EPS)outside.push(a);
  if(da< -EPS&&db>EPS||da>EPS&&db< -EPS){const v=interpolate(a,b,da/(da-db));inside.push(v);outside.push(v);}
 }
 return {inside,outside};
}
const triangles=poly=>Array.from({length:Math.max(0,poly.length-2)},(_,i)=>[poly[0],poly[i+1],poly[i+2]])
 .filter(t=>new T.Vector3().crossVectors(t[1].p.clone().sub(t[0].p),t[2].p.clone().sub(t[0].p)).lengthSq()>1e-16);
export function convexPlanes(mesh){
 const planes=[];
 for(const t of mesh){const n=new T.Vector3().crossVectors(t[1].p.clone().sub(t[0].p),t[2].p.clone().sub(t[0].p)).normalize(),d=n.dot(t[0].p);
  if(n.lengthSq()>.9&&!planes.some(p=>p.n.dot(n)>1-1e-8&&Math.abs(p.d-d)<EPS))planes.push({n,d});
 }return planes;
}
/** Subtract a convex solid: retain outside surfaces and reversed clipped cutter caps. */
export function subtractConvex(mesh,cutter){
 const planes=convexPlanes(cutter),bodyPlanes=convexPlanes(mesh),outside=[],caps=[];
 for(const t of mesh){let rest=t;for(const plane of planes){if(rest.length<3)break;const s=split(rest,plane);
   if(rest.every(v=>Math.abs(plane.n.dot(v.p)-plane.d)<EPS)){rest=s.inside;continue;}
   outside.push(...triangles(s.outside));rest=s.inside;
  }}
 for(const t of cutter){let poly=t;for(const plane of bodyPlanes){poly=split(poly,plane).inside;if(poly.length<3)break;}
  caps.push(...triangles(poly).map(t=>t.slice().reverse().map(v=>({p:v.p.clone(),n:v.n.clone().negate()}))));
 }return {outside,caps};
}
function pose(part){return new T.Matrix4().makeRotationFromEuler(new T.Euler(...['rx','ry','rz'].map(k=>(part[k]??0)*Math.PI/180),'ZYX')).setPosition(part.x,part.y,part.z);}
function mesh(part){const matrix=pose(part),normal=new T.Matrix3().getNormalMatrix(matrix);return primitiveTriangles(part).map(t=>t.map(v=>({p:v.p.applyMatrix4(matrix),n:v.n.applyMatrix3(normal).normalize()})));}
const overlap=(a,b)=>new T.Box3().setFromPoints(a.flat().map(v=>v.p)).intersectsBox(new T.Box3().setFromPoints(b.flat().map(v=>v.p)));

export function rigidSurfaceGLB(model,{scale=1,pivot={x:0,y:0,z:0},origin={x:0,y:0,z:0},movingGroups=[]}={}){
 const scene=model.scene,groups=new Set(scene.groups?.map(g=>g.id)),sources=scene.parts.filter(p=>p.visible!==false),cuts=sources.filter(p=>p.operation==='Subtract');
 for(const c of cuts)if(c.cutTarget?.kind!=='Group'||!groups.has(c.cutTarget.id))throw Error('Rigid cuts must target an existing group.');
 const data={asset:{version:'2.0',generator:'TibiaCamp rigid Surface Creator baker'},scene:0,scenes:[{nodes:[0]}],nodes:[{name:'Mortar',children:[1,2]},{name:'Bed',mesh:0},{name:'BarrelPivot',translation:[pivot.y*scale,pivot.z*scale,pivot.x*scale],mesh:1}],meshes:[{primitives:[]},{primitives:[]}],buffers:[{byteLength:0}],bufferViews:[],accessors:[],materials:[],textures:[],images:[],samplers:[{magFilter:9728,minFilter:9728,wrapS:10497,wrapT:10497}]};
 const buffers=[];let length=0;
 const append=bytes=>{const pad=Buffer.alloc((4-length%4)%4);buffers.push(pad);length+=pad.length;const index=data.bufferViews.length;data.bufferViews.push({buffer:0,byteOffset:length,byteLength:bytes.length});buffers.push(bytes);length+=bytes.length;return index;};
 const accessor=(values,type)=>{const array=new Float32Array(values),size=type==='VEC2'?2:3,a={bufferView:append(Buffer.from(array.buffer)),componentType:5126,count:values.length/size,type};if(values.some(v=>!Number.isFinite(v)))throw Error('Nonfinite rigid geometry');
  if(size===3){a.min=[0,1,2].map(j=>Math.min(...values.filter((_,i)=>i%3===j)));a.max=[0,1,2].map(j=>Math.max(...values.filter((_,i)=>i%3===j)));}data.accessors.push(a);return data.accessors.length-1;};
 const materials=new Map();
 for(const texture of scene.textures??[]){const im=texture.image,pixels=new Uint8Array(im.width*im.height*4);let index=0;
  for(let i=0;i<im.runs.length;i+=2){const count=im.runs[i],c=im.runs[i+1];for(let j=0;j<count;j++,index++)pixels.set([c&255,c>>>8&255,c>>>16&255,c>>>24],index*4);}if(index!==im.width*im.height)throw Error('Invalid rigid texture RLE');
  const image=data.images.length;data.images.push({bufferView:append(png(im.width,im.height,pixels)),mimeType:'image/png'});data.textures.push({sampler:0,source:image});materials.set(texture.id,data.materials.length);data.materials.push({name:texture.id,pbrMetallicRoughness:{baseColorTexture:{index:image},metallicFactor:0,roughnessFactor:1}});
 }
 const batches=new Map(),emit=(part,tris,moving)=>{
  const inverse=pose(part).invert(),normal=new T.Matrix3().getNormalMatrix(inverse);
  for(const tri of tris){const vertices=tri.map(v=>({p:v.p.clone().applyMatrix4(inverse),n:v.n.clone().applyMatrix3(normal)})),n=vertices.reduce((n,v)=>n.add(v.n),new T.Vector3()).normalize();
   const axis=Math.abs(n.z)>=Math.max(Math.abs(n.x),Math.abs(n.y))?'z':Math.abs(n.x)>Math.abs(n.y)?'x':'y';
   const texture=part.material?.[axis==='z'?'top':axis==='x'?'side':'front'],material=materials.get(texture);if(material===undefined)throw Error('Missing rigid material '+texture);
   const key=`${moving}:${material}`;if(!batches.has(key))batches.set(key,{moving,material,positions:[],normals:[],uvs:[]});const batch=batches.get(key),uv=[];
   for(const v of vertices){let u,w;if(part.material.uv==='cylindrical'&&axis!=='z'){u=Math.atan2(v.p.y/part.sy,v.p.x/part.sx)/(Math.PI*2)+.5;w=v.p.z/part.sz+.5;}
    else if(part.material.uv==='spherical'){u=Math.atan2(v.p.y/part.sy,v.p.x/part.sx)/(Math.PI*2)+.5;w=Math.asin(Math.max(-1,Math.min(1,v.p.z/(part.sz/2))))/Math.PI+.5;}
    else {const axes=axis==='z'?['x','y']:axis==='x'?['y','z']:['x','z'];u=v.p[axes[0]]/part['s'+axes[0]]+.5;w=v.p[axes[1]]/part['s'+axes[1]]+.5;}uv.push([u,w]);
   }
   if(part.material.uv&&Math.max(...uv.map(v=>v[0]))-Math.min(...uv.map(v=>v[0]))>.5)for(const v of uv)if(v[0]<.5)v[0]++;
   tri.forEach((v,i)=>{const p=v.p.clone();if(moving)p.sub(new T.Vector3(pivot.x,pivot.y,pivot.z));batch.positions.push(p.y*scale,p.z*scale,p.x*scale);batch.normals.push(v.n.y,v.n.z,v.n.x);batch.uvs.push(uv[i][0],1-uv[i][1]);});
  }
 };
 for(const p of sources.filter(p=>p.operation!=='Subtract')){
  if(p.operation&&p.operation!=='Add')throw Error('Unsupported rigid operation');
  let body=mesh(p);const moving=movingGroups.includes(p.group);
  for(const cut of cuts.filter(c=>c.cutTarget.id===p.group)){const cutter=mesh(cut);if(!overlap(body,cutter))continue;const result=subtractConvex(body,cutter);body=result.outside;emit(cut,result.caps,moving);}
  emit(p,body,moving);
 }
 for(const b of batches.values())if(b.positions.length)data.meshes[b.moving?1:0].primitives.push({attributes:{POSITION:accessor(b.positions,'VEC3'),NORMAL:accessor(b.normals,'VEC3'),TEXCOORD_0:accessor(b.uvs,'VEC2')},material:b.material});
 data.nodes[0].translation=[-origin.y*scale,-origin.z*scale,-origin.x*scale];
 if(!data.meshes[1].primitives.length){delete data.nodes[2].mesh;data.meshes.pop();}
 data.buffers[0].byteLength=length;const json=Buffer.from(JSON.stringify(data)),jp=Buffer.alloc((4-json.length%4)%4,32),binary=Buffer.concat(buffers),bp=Buffer.alloc((4-binary.length%4)%4),jhead=Buffer.alloc(8),bhead=Buffer.alloc(8),header=Buffer.alloc(12);
 jhead.writeUInt32LE(json.length+jp.length);jhead.write('JSON',4);bhead.writeUInt32LE(binary.length+bp.length);bhead.write('BIN\0',4);header.write('glTF');header.writeUInt32LE(2,4);header.writeUInt32LE(12+8+json.length+jp.length+8+binary.length+bp.length,8);
 return Buffer.concat([header,jhead,json,jp,bhead,binary,bp]);
}
