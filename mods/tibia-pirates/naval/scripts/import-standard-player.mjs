import * as T from '../vendor/three/three.module.min.js';
import {MODEL_WORLD_SCALE} from '../src/hero-models.mjs';
import {playerColorRegion} from '../src/player-colors.mjs';
import {png} from './surface-pirates.mjs';

const basis=new T.Matrix4().set(-1,0,0,0,0,0,1,0,0,1,0,0,0,0,0,1);
const aliases={Spine:'Spine02',Chest:'Spine',Neck:'neck',LeftForearm:'LeftForeArm',RightForearm:'RightForeArm',LeftToe:'LeftToeBase',RightToe:'RightToeBase'};
const name=id=>aliases[id]??id;
const rotate=p=>new T.Quaternion().setFromEuler(new T.Euler(...['rx','ry','rz'].map(k=>(p[k]??0)*Math.PI/180),'ZYX'));
const position=p=>new T.Vector3(p.x,p.y,p.z);

export function playerGeometry(document){
 const scene=document?.model?.scene,nodes=scene?.rig?.nodes;
 if(document.format!=='model-editor'||document.version!==1||!nodes?.length||nodes.length>64||!scene.parts?.length||scene.parts.length>32)throw Error('Expected the saved rigged ModelEditor project.');
 const pieces=scene.parts.filter(p=>p.visible!==false),raw=new Map();let min=Infinity,max=-Infinity;
 for(const p of pieces){const m=p.mesh;if(p.kind!=='Mesh'||!m?.positions?.length||!m.uv||!m.skinIndices||!m.skinWeights||m.positions.length/3>50000)throw Error('Preserve weighted mesh geometry: '+p.id);
  const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(m.positions,3));
  if(m.normals){if(m.normals.length!==m.positions.length||!m.normals.every(Number.isFinite))throw Error('Invalid source normals: '+p.id);g.setAttribute('normal',new T.Float32BufferAttribute(m.normals,3));}
  g.scale(p.sx,p.sy,p.sz);g.applyQuaternion(rotate(p));g.translate(p.x,p.y,p.z);for(let i=0;i<g.attributes.position.count;i++){min=Math.min(min,g.attributes.position.getZ(i));max=Math.max(max,g.attributes.position.getZ(i));}raw.set(p.id,g);
 }
 const scale=1.4/MODEL_WORLD_SCALE/(max-min),origin=position(nodes.find(n=>n.id==='Hips')?.pivot??{x:0,y:0,z:0});origin.z=0;
 const worlds=new Map(nodes.map(n=>[n.id,basis.clone().multiply(new T.Matrix4().makeRotationFromQuaternion(rotate(n))).multiply(basis).setPosition(position(n.pivot).sub(origin).applyMatrix4(basis).multiplyScalar(scale))]));
 const legacy=nodes.some(n=>n.id==='Chest'),bones=nodes.map(n=>{const bone=new T.Bone();bone.name=legacy?name(n.id):n.id;const local=n.parent?worlds.get(n.parent).clone().invert().multiply(worlds.get(n.id)):worlds.get(n.id);local.decompose(bone.position,bone.quaternion,bone.scale);return bone;}),group=new T.Group(),by=new Map(nodes.map((n,i)=>[n.id,bones[i]]));
 nodes.forEach((n,i)=>(n.parent?by.get(n.parent):group).add(bones[i]));group.updateMatrixWorld(true);
 const geometries=[];
 for(const p of pieces){const m=p.mesh,g=raw.get(p.id),count=g.attributes.position.count;
  if(m.uv.length!==count*2||m.skinWeights.length!==count*4||m.skinIndices.length!==count*4)throw Error('Invalid weighted attributes: '+p.id);
  const skin=m.skinIndices.map((j,i)=>{const id=nodes.findIndex(n=>n.id===m.jointNames[j]);if(id<0||!Number.isFinite(m.skinWeights[i])||m.skinWeights[i]<0)throw Error('Invalid skin joint/weight.');return id;});
  for(let i=0;i<count;i++)if(Math.abs(m.skinWeights.slice(i*4,i*4+4).reduce((a,b)=>a+b,0)-1)>.001)throw Error('Skin weights must sum to one.');
  g.translate(-origin.x,-origin.y,0);g.applyMatrix4(basis);g.scale(scale,scale,scale);g.setAttribute('uv',new T.Float32BufferAttribute(m.uv,2));g.setAttribute('skinIndex',new T.Uint16BufferAttribute(skin,4));g.setAttribute('skinWeight',new T.Float32BufferAttribute(m.skinWeights,4));
  if(m.indices){if(m.indices.length%3||m.indices.some(i=>!Number.isInteger(i)||i<0||i>=count))throw Error('Invalid mesh triangles.');g.setIndex(m.indices);}if(!m.normals)g.computeVertexNormals();geometries.push({part:p,geometry:g});
 }
 // Skin weights refer to these original transforms, even when the exported standing pose differs.
 const inverseBindMatrices=new Float32Array(bones.length*16);
 bones.forEach((bone,i)=>bone.matrixWorld.clone().invert().toArray(inverseBindMatrices,i*16));
 return {group,bones,geometries,scale,nodes,inverseBindMatrices};
}
export function playerMask(scene,{classify=playerColorRegion,requireAll=true}={}){
 const image=scene.textures[0].image,{width,height}=image;if(![width,height].every(n=>Number.isInteger(n)&&n>0&&n<=2048))throw Error('Expected a source paint atlas up to 2048px per side.');
 const paint=Buffer.from(image.rgba,'base64');if(paint.length!==width*height*4)throw Error('Invalid source texture.');const mask=Buffer.alloc(paint.length),coverage=new Uint8Array(width*height),counts=[0,0,0,0,0];
 for(const part of scene.parts.filter(p=>p.visible!==false)){const m=part.mesh,ids=m.indices??Array.from({length:m.positions.length/3},(_,i)=>i);
  for(let i=0;i<ids.length;i+=3){const vertices=ids.slice(i,i+3),uv=vertices.map(v=>[m.uv[v*2]*width,m.uv[v*2+1]*height]),[a,b,c]=uv,den=(b[1]-c[1])*(a[0]-c[0])+(c[0]-b[0])*(a[1]-c[1]);if(Math.abs(den)<1e-8)continue;
   const x1=Math.max(0,Math.floor(Math.min(a[0],b[0],c[0]))),x2=Math.min(width-1,Math.ceil(Math.max(a[0],b[0],c[0]))),y1=Math.max(0,Math.floor(Math.min(a[1],b[1],c[1]))),y2=Math.min(height-1,Math.ceil(Math.max(a[1],b[1],c[1])));
   for(let y=y1;y<=y2;y++)for(let x=x1;x<=x2;x++){const u=((b[1]-c[1])*(x+.5-c[0])+(c[0]-b[0])*(y+.5-c[1]))/den,v=((c[1]-a[1])*(x+.5-c[0])+(a[0]-c[0])*(y+.5-c[1]))/den,w=1-u-v;if(Math.min(u,v,w)<-1e-5)continue;
    const at=(y*width+x)*4,z=vertices.reduce((n,index,j)=>n+m.positions[index*3+2]*[u,v,w][j],0),region=classify(paint.subarray(at,at+3),{z,part:part.id});mask[at]=region;mask[at+3]=255;coverage[y*width+x]=1;
   }
  }
 }
 for(let i=0;i<coverage.length;i++)if(coverage[i])counts[mask[i*4]]++;if(requireAll)for(let i=1;i<=4;i++)if(counts[i]<100)throw Error('Missing player color region '+i);
 return {paint,mask,width,height,counts};
}
export function encodePlayerGLB(asset,clips,texture,{outfit}={}){
 const data={asset:{version:'2.0',generator:'TibiaCamp saved standard player importer'},scene:0,scenes:[{nodes:[asset.bones.length]}],nodes:[],meshes:[{name:'Standard player',primitives:[]}],skins:[],animations:[],accessors:[],bufferViews:[],images:[],textures:[],samplers:[{magFilter:9728,minFilter:9728,wrapS:33071,wrapT:33071}],materials:[{name:'Saved warrior paint',pbrMetallicRoughness:{baseColorTexture:{index:0},metallicFactor:0,roughnessFactor:1},doubleSided:true}],extras:{standardPlayer:{version:1,maskTexture:1,regions:['head','body','legs','feet']}}},parts=[];let length=0;
 const append=bytes=>{const pad=Buffer.alloc((4-length%4)%4);parts.push(pad,bytes);length+=pad.length;const id=data.bufferViews.length;data.bufferViews.push({buffer:0,byteOffset:length,byteLength:bytes.length});length+=bytes.length;return id;};
 const access=(array,type)=>{const count=array.length/({SCALAR:1,VEC2:2,VEC3:3,VEC4:4,MAT4:16}[type]),a={bufferView:append(Buffer.from(array.buffer,array.byteOffset,array.byteLength)),componentType:array instanceof Uint16Array?5123:array instanceof Uint32Array?5125:5126,count,type};if(type==='VEC3'){a.min=[0,1,2].map(j=>{let n=Infinity;for(let i=j;i<array.length;i+=3)n=Math.min(n,array[i]);return n;});a.max=[0,1,2].map(j=>{let n=-Infinity;for(let i=j;i<array.length;i+=3)n=Math.max(n,array[i]);return n;});}data.accessors.push(a);return data.accessors.length-1;};
 asset.bones.forEach(b=>data.nodes.push({name:b.name,translation:b.position.toArray(),rotation:b.quaternion.toArray(),scale:b.scale.toArray(),...(b.children.length?{children:b.children.map(c=>asset.bones.indexOf(c))}:{})}));
 data.nodes.push({name:'Standard player',children:[asset.bones.findIndex(b=>!b.parent?.isBone),asset.bones.length+1]},{name:'Player mesh',mesh:0,skin:0});
 data.skins.push({joints:asset.bones.map((_,i)=>i),inverseBindMatrices:access(asset.inverseBindMatrices,'MAT4'),skeleton:0});
 for(const {part,geometry:g}of asset.geometries){const attributes={};for(const [field,semantic,type]of [['position','POSITION','VEC3'],['normal','NORMAL','VEC3'],['uv','TEXCOORD_0','VEC2'],['skinIndex','JOINTS_0','VEC4'],['skinWeight','WEIGHTS_0','VEC4']])attributes[semantic]=access(g.attributes[field].array,type);const indices=g.index?.array??new Uint32Array(Array.from({length:g.attributes.position.count},(_,i)=>i));data.meshes[0].primitives.push({attributes,indices:access(indices,'SCALAR'),material:0,extras:{name:part.name,surfacePartId:part.id}});}
 for(const clip of clips){const animation={name:clip.name,samplers:[],channels:[]};for(const track of clip.tracks){const [bone,property]=track.name.split('.'),index=asset.bones.findIndex(b=>b.name===bone);animation.channels.push({sampler:animation.samplers.length,target:{node:index,path:property==='quaternion'?'rotation':'translation'}});animation.samplers.push({input:access(track.times,'SCALAR'),output:access(track.values,property==='quaternion'?'VEC4':'VEC3'),interpolation:'LINEAR'});}data.animations.push(animation);}
 for(const pixels of [texture.paint,texture.mask]){data.images.push({bufferView:append(png(texture.width,texture.height,pixels)),mimeType:'image/png'});data.textures.push({sampler:0,source:data.images.length-1});}
 if(outfit){data.extras.riggedOutfit=outfit;data.extras.standardPlayer.retainDefaultPaint=true;data.meshes[0].name=outfit.name;data.materials[0].name=outfit.name+' paint';}
 const binary=Buffer.concat([...parts,Buffer.alloc((4-length%4)%4)]);data.buffers=[{byteLength:binary.length}];const raw=Buffer.from(JSON.stringify(data)),json=Buffer.concat([raw,Buffer.alloc((4-raw.length%4)%4,32)]),head=Buffer.alloc(20),binHead=Buffer.alloc(8);head.write('glTF');head.writeUInt32LE(2,4);head.writeUInt32LE(28+json.length+binary.length,8);head.writeUInt32LE(json.length,12);head.write('JSON',16);binHead.writeUInt32LE(binary.length);binHead.write('BIN\0',4);return Buffer.concat([head,json,binHead,binary]);
}
