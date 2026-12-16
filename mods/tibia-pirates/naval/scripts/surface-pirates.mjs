import * as T from '../vendor/three/three.module.min.js';
import { deflateSync } from 'node:zlib';

const basis = new T.Matrix4().set(-1,0,0,0, 0,0,1,0, 0,1,0,0, 0,0,0,1);
const axes = ['x','y','z'];
const vector = p => new T.Vector3(p.x,p.y,p.z);
const rotation = p => new T.Matrix4().makeRotationFromEuler(new T.Euler(...['rx','ry','rz'].map(k => (p[k] ?? 0)*Math.PI/180), 'ZYX'));
const hashTable = Array.from({length:256}, (_,n) => { for(let i=0;i<8;i++) n=n&1?0xedb88320^(n>>>1):n>>>1; return n>>>0; });
function chunk(type, bytes) {
  const body=Buffer.concat([Buffer.from(type),bytes]); let crc=0xffffffff;
  for(const b of body) crc=hashTable[(crc^b)&255]^(crc>>>8);
  const length=Buffer.alloc(4),end=Buffer.alloc(4);length.writeUInt32BE(bytes.length);end.writeUInt32BE((crc^0xffffffff)>>>0);
  return Buffer.concat([length,body,end]);
}
export function png(width,height,pixels) {
  const header=Buffer.alloc(13);header.writeUInt32BE(width);header.writeUInt32BE(height,4);header[8]=8;header[9]=6;
  const rows=Buffer.alloc(height*(width*4+1));
  for(let y=0;y<height;y++) Buffer.from(pixels.buffer,pixels.byteOffset+y*width*4,width*4).copy(rows,y*(width*4+1)+1);
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('IDAT',deflateSync(rows)),chunk('IEND',Buffer.alloc(0))]);
}
export function readGLB(bytes) {
  if(bytes.toString('ascii',0,4)!=='glTF'||bytes.readUInt32LE(4)!==2) throw Error('Expected GLB 2.0');
  const length=bytes.readUInt32LE(12),data=JSON.parse(bytes.toString('utf8',20,20+length));
  return {data,binary:bytes.subarray(28+length)};
}
function polygon(points, normal, triangles) {
  points=points.filter((p,i)=>points.findIndex(q=>p.distanceToSquared(q)<1e-16)===i);
  if(points.length<3) return;
  const center=points.reduce((a,p)=>a.add(p),new T.Vector3()).divideScalar(points.length);
  const u=points[0].clone().sub(center).normalize(),v=new T.Vector3().crossVectors(normal,u);
  points.sort((a,b)=>Math.atan2(a.clone().sub(center).dot(v),a.clone().sub(center).dot(u))-Math.atan2(b.clone().sub(center).dot(v),b.clone().sub(center).dot(u)));
  for(let i=1;i<points.length-1;i++) triangles.push([points[0],points[i],points[i+1]].map(p=>({p:p.clone(),n:normal.clone()})));
}
function loftTriangles(part) {
  const aa={X:['x','y','z'],Y:['y','x','z'],Z:['z','x','y']}[part.loft.axis];
  const rings=part.loft.sections.map(s=>{
    if(s.roundness) throw Error('Rounded lofts require an explicit exporter extension.');
    const dx=(s.right-s.left)*s.bevel,dz=(s.top-s.bottom)*s.bevel,c=(s.left+s.right)/2;
    return [[s.left+dx,s.bottom],[s.right-dx,s.bottom],[s.right,s.bottom+dz],[s.right,s.top-dz],[s.right-dx,s.top-s.crown*dz],[c,s.top],[s.left+dx,s.top-s.crown*dz],[s.left,s.top-dz],[s.left,s.bottom+dz]].map(([u,v])=>{
      const p=new T.Vector3();p[aa[0]]=s.t*part['s'+aa[0]];p[aa[1]]=(c+(u-c)*(1-(1-(s.topScale??1))*(v-s.bottom)/(s.top-s.bottom)))*part['s'+aa[1]];p[aa[2]]=v*part['s'+aa[2]];return p;
    });
  });
  const triangles=[];
  for(let span=1;span<rings.length;span++) {
    const points=[...rings[span-1],...rings[span]].filter((p,i,a)=>a.findIndex(q=>p.distanceToSquared(q)<1e-16)===i),planes=[];
    for(let i=0;i<points.length-2;i++) for(let j=i+1;j<points.length-1;j++) for(let k=j+1;k<points.length;k++) {
      const n=new T.Vector3().crossVectors(points[j].clone().sub(points[i]),points[k].clone().sub(points[i]));if(n.length()<1e-9) continue;n.normalize();let d=n.dot(points[i]);
      const distances=points.map(p=>n.dot(p)-d),pos=distances.some(v=>v>1e-7),neg=distances.some(v=>v< -1e-7);
      if(pos&&neg) continue;if(pos){n.negate();d=-d;}
      if(planes.some(p=>p.n.dot(n)>1-1e-10&&Math.abs(p.d-d)<1e-7))continue;
      planes.push({n,d});polygon(points.filter(p=>Math.abs(n.dot(p)-d)<1e-6),n,triangles);
    }
  }
  return triangles;
}
export function primitiveTriangles(part) {
  if(part.loft) return loftTriangles(part);
  let geometry;
  if(part.kind==='Cube') geometry=new T.BoxGeometry(part.sx,part.sy,part.sz);
  else if(part.kind==='Sphere') geometry=new T.SphereGeometry(1,20,12).rotateX(Math.PI/2).scale(part.sx/2,part.sy/2,part.sz/2);
  else if(part.kind==='Cylinder') geometry=new T.CylinderGeometry(1,1,1,20).rotateX(Math.PI/2).scale(part.sx/2,part.sy/2,part.sz);
  else throw Error('Unsupported primitive '+part.kind);
  const triangles=[],pos=geometry.attributes.position,norm=geometry.attributes.normal;
  for(let i=0;i<geometry.index.count;i+=3) triangles.push([0,1,2].map(j=>{const v=geometry.index.getX(i+j);return {p:new T.Vector3().fromBufferAttribute(pos,v),n:new T.Vector3().fromBufferAttribute(norm,v)};}));
  geometry.dispose();return triangles;
}
// Split at dominant-normal boundaries before assigning planar atlas coordinates.
// This keeps curved primitives' six face projections from interpolating across atlas seams.
function facePieces(triangle,axis,sign) {
  let points=triangle;
  for(const other of axes.filter(a=>a!==axis)) for(const side of [-1,1]) {
    const out=[],distance=v=>sign*v.n[axis]-side*v.n[other];
    if(axes.indexOf(axis)>axes.indexOf(other)&&points.every(v=>Math.abs(distance(v))<1e-10))return [];
    for(let i=0;i<points.length;i++) {
      const a=points[i],b=points[(i+1)%points.length],da=distance(a),db=distance(b);
      if(da>=-1e-10)out.push(a);
      if((da<0&&db>0)||(da>0&&db<0)){const t=da/(da-db);out.push({p:a.p.clone().lerp(b.p,t),n:a.n.clone().lerp(b.n,t)});}
    }
    points=out;if(points.length<3)return [];
  }
  return points;
}
export function surfaceGLB(model, motionBytes) {
  const source=readGLB(motionBytes),data=structuredClone(source.data),buffers=[source.binary];let length=source.binary.length;
  const append=bytes=>{const padding=Buffer.alloc((4-length%4)%4);buffers.push(padding);length+=padding.length;const index=data.bufferViews.length;data.bufferViews.push({buffer:0,byteOffset:length,byteLength:bytes.length});buffers.push(bytes);length+=bytes.length;return index;};
  const accessor=(values,type,componentType=5126)=>{
    const array=componentType===5123?new Uint16Array(values):componentType===5125?new Uint32Array(values):new Float32Array(values),size={SCALAR:1,VEC2:2,VEC3:3,VEC4:4,MAT4:16}[type];
    if(values.some(v=>!Number.isFinite(v)))throw Error('Nonfinite exported transform');
    const a={bufferView:append(Buffer.from(array.buffer)),componentType,count:values.length/size,type};
    if(type==='VEC3'){a.min=[0,1,2].map(j=>{let v=Infinity;for(let i=j;i<values.length;i+=3)v=Math.min(v,values[i]);return v;});a.max=[0,1,2].map(j=>{let v=-Infinity;for(let i=j;i<values.length;i+=3)v=Math.max(v,values[i]);return v;});}
    data.accessors.push(a);return data.accessors.length-1;
  };
  const readAccessor=index=>{const a=data.accessors[index],view=data.bufferViews[a.bufferView],start=(view.byteOffset??0)+(a.byteOffset??0);return new Float32Array(source.binary.buffer,source.binary.byteOffset+start,a.count*({VEC3:3,VEC4:4}[a.type]));};
  const scene=model.scene,joints=data.skins[0].joints,names=joints.map(i=>data.nodes[i].name),nodes=new Map(scene.rig.nodes.map(n=>[n.id,n]));
  if(names.length!==24||names.some(n=>!nodes.has(n)))throw Error('Saved rig must contain every supplied bone');
  const origin=vector(nodes.get('Hips').pivot);origin.z=0;
  const worlds=names.map(name=>{const n=nodes.get(name),m=rotation(n);m.setPosition(vector(n.pivot).sub(origin));return basis.clone().multiply(m).multiply(basis).setPosition(vector(n.pivot).sub(origin).applyMatrix4(basis).multiplyScalar(.05));});
  const parents=names.map(name=>{let n=nodes.get(name);while(n.parent&&!names.includes(n.parent))n=nodes.get(n.parent);return names.indexOf(n.parent);});
  const locals=worlds.map((m,i)=>parents[i]<0?m.clone():worlds[parents[i]].clone().invert().multiply(m));
  const oldBind=joints.map(i=>new T.Quaternion(...(data.nodes[i].rotation??[0,0,0,1]))),newBind=locals.map(m=>new T.Quaternion().setFromRotationMatrix(new T.Matrix4().extractRotation(m)));
  const oldRoot=new T.Vector3(...data.nodes[joints[0]].translation),newRoot=new T.Vector3().setFromMatrixPosition(locals[0]);
  for(let i=0;i<joints.length;i++){const n=data.nodes[joints[i]];n.translation=new T.Vector3().setFromMatrixPosition(locals[i]).toArray();n.rotation=newBind[i].toArray();delete n.matrix;}
  const oldLeg=new T.Vector3(...source.data.nodes[joints[names.indexOf('LeftLeg')]].translation).length();
  const legScale=new T.Vector3().setFromMatrixPosition(locals[names.indexOf('LeftLeg')]).length()/oldLeg;
  for(const animation of data.animations)for(const channel of animation.channels){
    const sampler=animation.samplers[channel.sampler],input=readAccessor(sampler.output),out=[],index=joints.indexOf(channel.target.node);
    if(channel.target.path==='rotation')for(let i=0;i<input.length;i+=4)out.push(...newBind[index].clone().multiply(oldBind[index].clone().invert()).multiply(new T.Quaternion(...input.subarray(i,i+4))).normalize().toArray());
    else if(channel.target.path==='translation'&&index===0)for(let i=0;i<input.length;i+=3)out.push(newRoot.x,newRoot.y+(input[i+1]-oldRoot.y)*legScale,newRoot.z);
    else throw Error('Unexpected animation track');
    sampler.output=accessor(out,channel.target.path==='rotation'?'VEC4':'VEC3');
  }
  data.skins[0].inverseBindMatrices=accessor(worlds.flatMap(m=>m.clone().invert().toArray()),'MAT4');
  const atlas=scene.textures[0].image,{width,height}=atlas,pixels=new Uint8Array(width*height*4),known=new Uint8Array(width*height);
  let pixel=0;for(let i=0;i<atlas.runs.length;i+=2){const count=atlas.runs[i],c=atlas.runs[i+1];for(let j=0;j<count;j++,pixel++)pixels.set([c&255,c>>>8&255,c>>>16&255,c>>>24],pixel*4);}if(pixel!==width*height)throw Error('Invalid atlas RLE');
  for(const p of scene.parts)for(const rect of Object.values(p.surfacePaint.faces))for(let y=0;y<rect.height;y++)for(let x=0;x<rect.width;x++)known[(rect.y+y)*width+rect.x+x]=rect.known[y*rect.width+x]==='1'?1:0;
  const lit=pixels.slice(),emissive=pixels.slice();for(let i=0;i<known.length;i++)for(let c=0;c<3;c++){if(known[i])lit[i*4+c]=0;else emissive[i*4+c]=0;}
  data.images=[lit,emissive].map(p=>({bufferView:append(png(width,height,p)),mimeType:'image/png'}));
  data.samplers=[{magFilter:9728,minFilter:9728,wrapS:33071,wrapT:33071}];data.textures=[0,1].map(source=>({sampler:0,source}));
  data.materials=[{name:'Confirmed paint / original materials',pbrMetallicRoughness:{baseColorTexture:{index:0},metallicFactor:0,roughnessFactor:1},emissiveFactor:[1,1,1],emissiveTexture:{index:1}}];
  const ownership=new Map();for(const n of nodes.values())for(const id of n.parts??[]){let owner=n;while(!names.includes(owner.id))owner=nodes.get(owner.parent);ownership.set(id,names.indexOf(owner.id));}
  const primitives=[],parts=[];
  for(const p of scene.parts){
    if(!p.visible||p.operation==='Subtract')throw Error('Hidden/subtractive source parts need explicit export support');
    const positions=[],normals=[],uv=[],weights=[],skin=[],r=rotation(p),normalMatrix=new T.Matrix3().setFromMatrix4(r),bone=ownership.get(p.id);
    if(bone===undefined)throw Error('Unbound part '+p.id);
    for(const triangle of primitiveTriangles(p))for(const axis of axes)for(const sign of [-1,1]){
      const face=axis+(sign>0?'p':'n'),points=facePieces(triangle,axis,sign),rect=p.surfacePaint.faces[face],padding=p.surfacePaint.padding??0;
      for(let t=1;t<points.length-1;t++){
        const tri=[points[0],points[t],points[t+1]];
        if(new T.Vector3().crossVectors(tri[1].p.clone().sub(tri[0].p),tri[2].p.clone().sub(tri[0].p)).lengthSq()<1e-16)continue;
        for(const v of tri){
          const a=axis==='x'?'y':'x',b=axis==='z'?'y':'z';
          const u=(v.p[a]+p['s'+a]/2+padding)/(p['s'+a]+2*padding),vv=(p['s'+b]/2-v.p[b]+padding)/(p['s'+b]+2*padding);
          uv.push((rect.x+u*rect.width)/width,(rect.y+vv*rect.height)/height);
          positions.push(...v.p.clone().applyMatrix4(r).add(vector(p)).sub(origin).applyMatrix4(basis).multiplyScalar(.05).toArray());
          normals.push(...v.n.clone().applyMatrix3(normalMatrix).transformDirection(basis).toArray());skin.push(bone,0,0,0);weights.push(1,0,0,0);
        }
      }
    }
    const unique=new Map(),attributes={position:[],normal:[],uv:[],skin:[],weight:[]},indices=[];
    for(let i=0;i<positions.length/3;i++){
      const vertex=[...positions.slice(i*3,i*3+3),...normals.slice(i*3,i*3+3),...uv.slice(i*2,i*2+2)].map(Math.fround),key=vertex.join(',');
      if(!unique.has(key)){unique.set(key,unique.size);attributes.position.push(...vertex.slice(0,3));attributes.normal.push(...vertex.slice(3,6));attributes.uv.push(...vertex.slice(6));attributes.skin.push(...skin.slice(i*4,i*4+4));attributes.weight.push(...weights.slice(i*4,i*4+4));}
      indices.push(unique.get(key));
    }
    primitives.push({attributes:{POSITION:accessor(attributes.position,'VEC3'),NORMAL:accessor(attributes.normal,'VEC3'),TEXCOORD_0:accessor(attributes.uv,'VEC2'),JOINTS_0:accessor(attributes.skin,'VEC4',5123),WEIGHTS_0:accessor(attributes.weight,'VEC4')},indices:accessor(indices,'SCALAR',5125),material:0,extras:{surfacePartId:p.id,name:p.name,bone:names[bone]}});
    parts.push({id:p.id,name:p.name,bone:names[bone],vertices:unique.size});
  }
  data.meshes=[{name:model.name,primitives}];data.extras={nativePixelsPerMetre:20,surfaceCreator:true,neutralPose:'Saved TibiaPirates rig',paintedTexels:known.reduce((a,b)=>a+b,0),parts};
  // Retain only referenced accessors/views: the source GLB supplies animation, not stale geometry.
  const combined=Buffer.concat(buffers),usedAccessors=new Map(),usedViews=new Map(),compactBuffers=[];let compactLength=0;
  const viewIndex=index=>{if(usedViews.has(index))return usedViews.get(index);const old=data.bufferViews[index],padding=Buffer.alloc((4-compactLength%4)%4);compactBuffers.push(padding);compactLength+=padding.length;const mapped=usedViews.size;usedViews.set(index,mapped);compactBuffers.push(combined.subarray(old.byteOffset??0,(old.byteOffset??0)+old.byteLength));old.byteOffset=compactLength;compactLength+=old.byteLength;return mapped;};
  const accessorIndex=index=>{if(usedAccessors.has(index))return usedAccessors.get(index);const a=data.accessors[index],mapped=usedAccessors.size;usedAccessors.set(index,mapped);a.bufferView=viewIndex(a.bufferView);return mapped;};
  for(const primitive of primitives){for(const key of Object.keys(primitive.attributes))primitive.attributes[key]=accessorIndex(primitive.attributes[key]);primitive.indices=accessorIndex(primitive.indices);}
  for(const skin of data.skins)skin.inverseBindMatrices=accessorIndex(skin.inverseBindMatrices);
  for(const animation of data.animations)for(const sampler of animation.samplers){sampler.input=accessorIndex(sampler.input);sampler.output=accessorIndex(sampler.output);}
  for(const image of data.images)image.bufferView=viewIndex(image.bufferView);
  data.accessors=[...usedAccessors.keys()].map(index=>data.accessors[index]);data.bufferViews=[...usedViews.keys()].map(index=>data.bufferViews[index]);
  const binary=Buffer.concat([...compactBuffers,Buffer.alloc((4-compactLength%4)%4)]);data.buffers=[{byteLength:binary.length}];
  const json=Buffer.from(JSON.stringify(data)),header=Buffer.concat([json,Buffer.alloc((4-json.length%4)%4,32)]),head=Buffer.alloc(20),binHead=Buffer.alloc(8);
  head.write('glTF');head.writeUInt32LE(2,4);head.writeUInt32LE(28+header.length+binary.length,8);head.writeUInt32LE(header.length,12);head.write('JSON',16);binHead.writeUInt32LE(binary.length);binHead.write('BIN\0',4);
  return {bytes:Buffer.concat([head,header,binHead,binary]),report:{bones:24,clips:data.animations.map(a=>a.name),parts:parts.length,paintedTexels:data.extras.paintedTexels,atlas:{width,height},neutralPivots:worlds.map((m,i)=>({name:names[i],position:new T.Vector3().setFromMatrixPosition(m).toArray()}))}};
}
