import {encodeScenerySprites} from '../src/scenery-sprites.mjs';
import {sceneryLibraryReader} from './scenery-library.mjs';
import {alignBoundaryModels} from '../src/scenery-boundary.mjs';
import {isBillboardPlant,plantBillboardSpec} from '../src/plant-billboards.mjs';
import {readFile,writeFile,mkdir,statfs} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {validateSceneryIndex,validateSceneryDescriptor,SCENERY_LIMITS} from '../src/world-scenery.mjs';
import {encodePng} from '../../../../tools/otbm-slice/src/png.ts';
const hash=b=>createHash('sha256').update(b).digest('hex');
// Nearest sampling without mipmaps needs no power-of-two padding.
export const sceneryAtlasHeight=rows=>Math.max(4,Math.ceil(rows));
/** Reserve a padded rectangle at the lowest available skyline, leftmost on ties. */
export function placeSceneryTile(skyline,width,height){
 const span=width+2,rows=height+2,limit=skyline.length;
 let bestX=-1,bestY=limit-rows+1;
 for(let x=0;x+span<=limit;x++){
  let y=0;
  for(let i=x;i<x+span;i++){
   y=Math.max(y,skyline[i]);
   if(y>=bestY){x=i;break;}
  }
  if(y<bestY){bestX=x;bestY=y;if(y===0)break;}
 }
 if(bestX<0)return null;
 skyline.fill(bestY+rows,bestX,bestX+span);
 return {x:bestX+1,y:bestY+1};
}
export function sceneryPlacementSectors(placements){
 const groups=new Map();for(const p of placements){const x=Math.floor(p.x/64)*64,y=Math.floor(p.y/64)*64,key=x+':'+y;if(!groups.has(key))groups.set(key,{x,y,size:64,items:[]});groups.get(key).items.push(p);}
 const result=[];function split(group){if(group.items.length*8<=SCENERY_LIMITS.sector){result.push(group);return;}if(group.size<=16)throw Error('Scenery sector exceeds 64KiB.');const size=group.size/2,children=new Map();for(const p of group.items){const x=Math.floor(p.x/size)*size,y=Math.floor(p.y/size)*size,key=x+':'+y;if(!children.has(key))children.set(key,{x,y,size,items:[]});children.get(key).items.push(p);}for(const child of children.values())split(child);}
 for(const group of groups.values())split(group);if(result.length>1024)throw Error('Scenery exceeds its bounded sector count.');return result;
}
/** Repo-owned bounded packer; geometry and saved/shared master resolution use ModelEditor's read-only APIs. */
export async function exportMainlandScenery({sourcePath,placementPath,library,editorRoot,output,sharedConfig}){
 const module=p=>import(pathToFileURL(resolve(editorRoot,p)).href),{bakeSceneryModel}=await module('core/world-scenery.mjs'),{sharedLibraryReader}=await module('core/shared-library.mjs'),{fromSurface,validateProject}=await module('public/js/model.mjs'),settings=resolve(editorRoot,'.local/settings.json'),config=sharedConfig===undefined?(existsSync(settings)?settings:null):sharedConfig,source=JSON.parse(await readFile(sourcePath)),map=JSON.parse(await readFile(placementPath));
 const reader=await sceneryLibraryReader({config,items:source.items,placements:map.placements,reader:await sharedLibraryReader({config,models:join(library,'models')})});
 const itemsById=new Map(source.items.map(item=>[item.id,item])),variants=new Map(),byId=new Map(),variantIndices=new Map(),assemblyVariants=[];
 for(const [p,variant] of reader.selected)variants.set(p.id+':'+variant.key,{item:itemsById.get(p.id),variant});
 if(source.items.length>SCENERY_LIMITS.models)throw Error('Too many scenery models.');const pages=[],geometry=[],models=[],sourceHashes=[],sharedModels=[],spriteAnchors=new Map();
 function allocate(images){
  const keys=images.map(i=>hash(Buffer.concat([Buffer.from(i.width+':'+i.height+':'),i.lit,i.glow])));if(images.some(i=>i.width+2>1024||i.height+2>1024))throw Error('Model materials exceed the atlas page.');
  let chosen;for(let index=0;index<=pages.length;index++){
   const page=pages[index]??{width:1024,skyline:new Uint16Array(1024),used:0,tiles:new Map(),lit:new Uint8Array(1024**2*4),glow:new Uint8Array(1024**2*4)},trial={skyline:page.skyline.slice(),tiles:new Map(page.tiles)},result=[];let fits=true;
   for(let j=0;j<images.length;j++){const i=images[j],old=trial.tiles.get(keys[j]);if(old){result.push(old);continue;}const position=placeSceneryTile(trial.skyline,i.width,i.height);if(!position){fits=false;break;}const tile={page:index,pageWidth:1024,...position,width:i.width,height:i.height};trial.tiles.set(keys[j],tile);result.push(tile);}
   if(fits){chosen={page,index,trial,result};break;}
  }
  if(!chosen)throw Error('One model cannot fit in an atlas page.');const {page,index,trial,result}=chosen;if(index===pages.length)pages.push(page);
  for(let j=0;j<images.length;j++){const tile=result[j],image=images[j];if(page.tiles.has(keys[j]))continue;for(const channel of ['lit','glow'])for(let y=-1;y<=image.height;y++)for(let x=-1;x<=image.width;x++){const a=(Math.max(0,Math.min(image.height-1,y))*image.width+Math.max(0,Math.min(image.width-1,x)))*4,b=((tile.y+y)*1024+tile.x+x)*4;page[channel].set(image[channel].subarray(a,a+4),b);}page.tiles.set(keys[j],tile);}
  Object.assign(page,{skyline:trial.skyline,used:Math.max(...trial.skyline)});return result;
 }
 const originals=[...source.items].sort((a,b)=>b.image.height-a.image.height||b.image.width-a.image.width||a.id-b.id);
 let offset=0;for(const {item,variant} of [...originals.map(item=>({item})),...variants.values()]){
  const resolved=await reader.read(item,variant);validateProject(fromSurface(resolved.model));const mesh=bakeSceneryModel(resolved.model,resolved.source,allocate);if(variant){
   variantIndices.set(item.id+':'+variant.key,models.length);
   assemblyVariants.push([models.length,item.id,variant.key,resolved.sha256]);
  }else{
   byId.set(item.id,models.length);
   spriteAnchors.set(item.id,{...(resolved.model.spriteModel?.anchor??{x:item.image.width/2,y:item.image.height}),nativeOrigin:resolved.source.nativeOrigin});sourceHashes.push([item.id,resolved.sha256]);if(resolved.master)sharedModels.push([item.id,resolved.master]);
  }
  geometry.push(mesh);const billboard=isBillboardPlant(item.id)?plantBillboardSpec({...item,nativeOrigin:resolved.source.nativeOrigin},resolved.model.spriteModel?.anchor??{x:item.image.width/2,y:item.image.height},allocate):undefined;models.push({id:item.id,...(variant?{variant:models.length}:{}),...(item.placementKind?{placementKind:item.placementKind}:{}),offset,vertices:mesh.positions.length/3,indices:mesh.indices.length,page:mesh.page,bounds:mesh.bounds,...(billboard?{billboard}:{})});if(models.length%200===0)console.log('Baked '+models.length+'/'+source.items.length+' saved models');
 }
 const alignment=alignBoundaryModels(new Map([...byId].map(([id,i])=>[id,geometry[i]])));for(let i=0;i<models.length;i++){models[i].bounds=geometry[i].bounds;}
 const pageInfo=pages.map((p,i)=>({lit:`scenery/p${i}-lit.png`,glow:`scenery/p${i}-glow.png`,width:p.width,height:sceneryAtlasHeight(p.used)})),textureBytes=pageInfo.reduce((n,p)=>n+p.width*p.height*8,0);if(textureBytes>SCENERY_LIMITS.textureCache)throw Error('Scenery textures exceed 24MiB: '+textureBytes+' bytes on '+pages.length+' pages.');
 const meshes=geometry.map((m,i)=>{const uv=m.uv.map((v,j)=>j%2?1-v/pageInfo[m.page].height:v),arrays=[new Float32Array(m.positions),new Float32Array(m.normals),new Float32Array(uv),new Uint32Array(m.indices)],bytes=Buffer.concat(arrays.map(a=>Buffer.from(a.buffer)));models[i].offset=offset;models[i].length=bytes.length;offset+=bytes.length;return bytes;});if(offset>SCENERY_LIMITS.geometry)throw Error('Scenery geometry exceeds 64MiB.');
 const groups=sceneryPlacementSectors(map.placements);
 const sectors=[],placementParts=[];offset=0;for(const {x,y,size,items}of groups){const bytes=Buffer.alloc(items.length*8);for(let i=0;i<items.length;i++){const p=items[i],variant=reader.selected.get(p),model=variant?variantIndices.get(p.id+':'+variant.key):byId.get(p.id);if(model===undefined||!Number.isInteger(p.z)||p.z<0||p.z>15)throw Error('Invalid scenery placement.');bytes.writeUInt16LE(p.x,i*8);bytes.writeUInt16LE(p.y,i*8+2);bytes.writeUInt16LE(model,i*8+4);bytes[i*8+6]=p.z;bytes[i*8+7]=p.elevation;}sectors.push([x,y,offset,bytes.length,items.length,...(size===64?[]:[size])]);offset+=bytes.length;placementParts.push(bytes);}
 const files=new Map([['geometry.bin',Buffer.concat(meshes)],['placements.bin',Buffer.concat(placementParts)],['sprites.bin',encodeScenerySprites({models},source,spriteAnchors)]]);for(let i=0;i<pages.length;i++)for(const channel of ['lit','glow']){const p=pages[i],height=pageInfo[i].height;files.set(`p${i}-${channel}.png`,encodePng(p.width,height,p[channel].subarray(0,p.width*height*4),{alpha:true,adaptive:true}));}
 const index={version:1,origin:map.origin,pages:pageInfo,models,sectors},revision=hash(Buffer.concat([Buffer.from(JSON.stringify(index)),...files.values()]));index.revision=revision;validateSceneryIndex(index);files.set('index.json',Buffer.from(JSON.stringify(index)));const descriptor=validateSceneryDescriptor({filename:'scenery/index.json',revision,files:[...files].map(([filename,b])=>({filename:'scenery/'+filename,bytes:b.length}))});
 await reader.verify();await mkdir(output,{recursive:true});const total=[...files.values()].reduce((n,b)=>n+b.length,0),disk=await statfs(output);if(disk.bavail*disk.bsize-total<3*1024**3)throw Error('Keep the 3GiB disk reserve.');for(const [file,bytes]of files)await writeFile(join(output,file),bytes);
 const report={descriptor,alignment,models:models.length,instances:map.placements.length,sectors:sectors.length,pages:pages.length,textureBytes,bytes:total,sourceHashes,sharedModels,assemblyVariants,sourceMapSha256:map.sourceSha256};await writeFile(join(output,'export-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({models:report.models,instances:report.instances,pages:report.pages,textureBytes,bytes:total}));return report;
}
