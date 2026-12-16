import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {readGLB,png} from './surface-pirates.mjs';
import {GHOST_CREW,PLAYER_REFERENCE_HEIGHT} from '../src/ghost-crew.mjs';

function values(glb,index) {
 const a=glb.data.accessors[index],view=glb.data.bufferViews[a.bufferView],size={VEC2:2,VEC3:3,MAT4:16}[a.type],out=[];
 if(a.componentType!==5126||!size)throw Error('Expected float vector/matrix');
 for(let i=0;i<a.count;i++)for(let j=0;j<size;j++)out.push(glb.binary.readFloatLE((view.byteOffset??0)+(a.byteOffset??0)+i*(view.byteStride??size*4)+j*4));
 return out;
}
function writeValues(glb,index,out) {
 const a=glb.data.accessors[index],view=glb.data.bufferViews[a.bufferView],size={VEC2:2,VEC3:3,MAT4:16}[a.type];
 for(let i=0;i<a.count;i++)for(let j=0;j<size;j++)glb.binary.writeFloatLE(out[i*size+j],(view.byteOffset??0)+(a.byteOffset??0)+i*(view.byteStride??size*4)+j*4);
 if(a.min||a.max){const rounded=values(glb,index);a.min=Array.from({length:size},(_,j)=>{let n=Infinity;for(let i=j;i<rounded.length;i+=size)n=Math.min(n,rounded[i]);return n;});a.max=Array.from({length:size},(_,j)=>{let n=-Infinity;for(let i=j;i<rounded.length;i+=size)n=Math.max(n,rounded[i]);return n;});}
}
export function writeGLB(data,binary) {
 data.buffers[0].byteLength=binary.length;
 const text=Buffer.from(JSON.stringify(data)),json=Buffer.concat([text,Buffer.alloc((4-text.length%4)%4,32)]),body=Buffer.concat([binary,Buffer.alloc((4-binary.length%4)%4)]);
 const head=Buffer.alloc(20),tail=Buffer.alloc(8);head.write('glTF');head.writeUInt32LE(2,4);head.writeUInt32LE(28+json.length+body.length,8);head.writeUInt32LE(json.length,12);head.write('JSON',16);tail.writeUInt32LE(body.length);tail.write('BIN\0',4);
 return Buffer.concat([head,json,tail,body]);
}
export function measureHeight(bytes) {
 const glb=readGLB(bytes);let min=Infinity,max=-Infinity;
 for(const mesh of glb.data.meshes)for(const p of mesh.primitives){const v=values(glb,p.attributes.POSITION);for(let i=1;i<v.length;i+=3){min=Math.min(min,v[i]);max=Math.max(max,v[i]);}}
 return {min,max,height:max-min};
}
export function scaleGLB(bytes,factor) {
 if(!(factor>0&&Number.isFinite(factor)))throw Error('Invalid model scale');
 const input=readGLB(bytes),g={data:structuredClone(input.data),binary:Buffer.from(input.binary)},vectors=new Set(),matrices=new Set();
 for(const mesh of g.data.meshes)for(const p of mesh.primitives)vectors.add(p.attributes.POSITION);
 for(const a of g.data.animations??[])for(const c of a.channels)if(c.target.path==='translation')vectors.add(a.samplers[c.sampler].output);
 for(const index of vectors)writeValues(g,index,values(g,index).map(v=>v*factor));
 for(const node of g.data.nodes)if(node.translation)node.translation=node.translation.map(v=>v*factor);
 for(const s of g.data.skins)matrices.add(s.inverseBindMatrices);
 for(const index of matrices){const v=values(g,index);for(let i=0;i<v.length;i+=16)for(const j of [12,13,14])v[i+j]*=factor;writeValues(g,index,v);}
 return writeGLB(g.data,g.binary);
}
function atlasGLB(bytes,model) {
 const original=readGLB(bytes),g={data:structuredClone(original.data),binary:Buffer.from(original.binary)},d=g.data;
 const tile=64,columns=4,width=columns*tile,height=Math.ceil(d.materials.length/columns)*tile;
 const lit=new Uint8Array(width*height*4),glow=new Uint8Array(lit.length),textures=new Map(model.scene.textures.map(t=>[t.id,t.image]));
 for(let slot=0;slot<d.materials.length;slot++) {
  const material=d.materials[slot],image=textures.get(material.name);if(!image||image.width!==32||image.height!==32)throw Error('Expected original 32px material swatches');
  const pixels=[];for(let i=0;i<image.runs.length;i+=2)for(let n=0;n<image.runs[i];n++)pixels.push(image.runs[i+1]);
  if(pixels.length!==1024)throw Error('Invalid material RLE');
  const sx=slot%columns*tile,sy=Math.floor(slot/columns)*tile,emission=material.emissiveFactor??[0,0,0];
  for(let y=0;y<tile;y++)for(let x=0;x<tile;x++) {
   const c=pixels[Math.max(0,Math.min(31,y-16))*32+Math.max(0,Math.min(31,x-16))],at=((sy+y)*width+sx+x)*4;
   lit.set([c&255,c>>>8&255,c>>>16&255,255],at);glow.set([Math.round((c&255)*emission[0]),Math.round((c>>>8&255)*emission[1]),Math.round((c>>>16&255)*emission[2]),255],at);
  }
 }
 const changed=new Set();
 for(const mesh of d.meshes)for(const p of mesh.primitives) {
  const index=p.attributes.TEXCOORD_0,slot=p.material;
  if(changed.has(index))throw Error('Material atlas requires independent UV accessors');
  changed.add(index);const uv=values(g,index),sx=slot%columns*tile,sy=Math.floor(slot/columns)*tile;
  for(let i=0;i<uv.length;i+=2){uv[i]=(sx+16+Math.max(-.49,Math.min(1.49,uv[i]))*32)/width;uv[i+1]=(sy+16+Math.max(-.49,Math.min(1.49,uv[i+1]))*32)/height;}
  writeValues(g,index,uv);p.material=0;
 }
 const pieces=[g.binary];let length=g.binary.length;
 const append=bytes=>{const pad=Buffer.alloc((4-length%4)%4);pieces.push(pad);length+=pad.length;const index=d.bufferViews.length;d.bufferViews.push({buffer:0,byteOffset:length,byteLength:bytes.length});pieces.push(bytes);length+=bytes.length;return index;};
 d.images=[lit,glow].map(p=>({bufferView:append(png(width,height,p)),mimeType:'image/png'}));
 d.textures=[{sampler:0,source:0},{sampler:0,source:1}];d.samplers=[{minFilter:9728,magFilter:9728,wrapS:33071,wrapT:33071}];
 d.materials=[{name:'Original ghost-crew material atlas',pbrMetallicRoughness:{baseColorTexture:{index:0},metallicFactor:0,roughnessFactor:1},emissiveFactor:[1,1,1],emissiveTexture:{index:1}}];
 // Prune replaced texture bytes; geometry and motion accessors retain their original values.
 const source=Buffer.concat(pieces),used=new Map(),buffers=[];let compactLength=0;
 const vi=index=>{if(used.has(index))return used.get(index);const view=d.bufferViews[index],pad=Buffer.alloc((4-compactLength%4)%4);buffers.push(pad);compactLength+=pad.length;const newIndex=used.size;used.set(index,newIndex);buffers.push(source.subarray(view.byteOffset??0,(view.byteOffset??0)+view.byteLength));view.byteOffset=compactLength;compactLength+=view.byteLength;return newIndex;};
 for(const a of d.accessors)a.bufferView=vi(a.bufferView);
 for(const image of d.images)image.bufferView=vi(image.bufferView);
 d.bufferViews=[...used.keys()].map(i=>d.bufferViews[i]);
 const binary=Buffer.concat(buffers);d.buffers=[{byteLength:binary.length}];
 return writeGLB(d,binary);
}
function scaleModel(model,factor) {
 const out=structuredClone(model),point=p=>{if(p)for(const k of ['x','y','z'])p[k]*=factor;};
 for(const p of out.scene.parts){point(p);for(const k of ['sx','sy','sz'])p[k]*=factor;if(p.material){point(p.material.min);point(p.material.max);}}
 for(const g of out.scene.groups)point(g.pivot);
 for(const n of out.scene.rig.nodes){point(n.pivot);point(n.handle);}
 return out;
}
export async function importGhostCrew(source,target=new URL('../assets/ghost-crew/',import.meta.url)) {
 const referenceBytes=await readFile(new URL('../assets/pirates/corsair-rigged.glb',import.meta.url)),reference=measureHeight(referenceBytes).height;
 if(Math.abs(reference-PLAYER_REFERENCE_HEIGHT)>1e-5)throw Error('Player reference changed; review enemy calibration');
 await mkdir(target,{recursive:true});await mkdir(new URL('models/',target),{recursive:true});
 const manifest={version:1,referenceHeight:reference,referenceSha256:createHash('sha256').update(referenceBytes).digest('hex'),models:[]};
 for(const enemy of GHOST_CREW) {
  const bytes=await readFile(resolve(source,'glb',enemy.id+'-rigged.glb')),model=JSON.parse(await readFile(resolve(source,'models',enemy.id+'.json')));
  const before=measureHeight(bytes).height,desired=reference*enemy.heightRatio,factor=['nix','sile'].includes(enemy.id)?1:desired/before;
  const scaled=scaleGLB(bytes,factor),output=atlasGLB(scaled,model),height=measureHeight(output).height;
  if(Math.abs(height/reference-enemy.heightRatio)>1e-5)throw Error('Incorrect enemy height');
  await writeFile(new URL(enemy.id+'-rigged.glb',target),output);
  await writeFile(new URL('models/'+enemy.id+'.json',target),JSON.stringify(scaleModel(model,factor)));
  manifest.models.push({...enemy,sourceHeight:before,sourceSha256:createHash('sha256').update(bytes).digest('hex'),height,uniformScale:factor,bytes:output.length,sha256:createHash('sha256').update(output).digest('hex')});
 }
 await writeFile(new URL('provenance.json',target),JSON.stringify(manifest,null,2)+'\n');return manifest;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){if(!process.argv[2])throw Error('Usage: node import-ghost-crew.mjs <approved player-motion pack>');console.log(JSON.stringify(await importGhostCrew(resolve(process.argv[2])),null,2));}
