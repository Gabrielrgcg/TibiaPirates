import {mapShoreArtwork} from './map-shore-artwork.mjs';
import {oceanSandTile,oceanShorePixels} from '../src/ocean-sand.mjs';
import {OCEAN_RISE} from '../../world/water.mjs';
import {shoreFacePixels} from '../src/shore-texture.mjs';
import {sourceBoundaryCode} from '../src/world-boundary.mjs';
import {coastModelRecipe} from '../src/coast-model-recipe.mjs';
import {readFileSync as read,writeFileSync as write,mkdirSync,statfsSync,existsSync} from 'node:fs';
import {resolve,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {tilesInBoxes} from '../../../../tools/otbm-slice/src/inspect.ts';
import {parseItemsOtb} from '../../../../tools/otbm-slice/src/itemsotb.ts';
import {parseItemsXml} from '../../../../tools/otbm-slice/src/itemsxml.ts';
import {encodePng} from '../../../../tools/otbm-slice/src/png.ts';
import {parseDat,SpriteFile} from '../../naval/vendor/tibiaweb/tibia-sprites.mjs';
import {nativeMapCommands,composeNativeChunk} from '../src/native-map.mjs';
import {buildWorldLayout,worldModel,nativeWallAxis,STOREY_HEIGHT,GROUND_HEIGHT,validateCoastWorld,WorldRegionCapacityError} from '../src/coast-world.mjs';
import {landFloorHeight} from '../../naval/src/land-surfaces.mjs';
import {shoreStandard,nativeWaterItems,shoreTerrain,shoreHeight,shoreWaterHeight} from '../../naval/src/shore-banks.mjs';
import {coastalDiskFloor} from './coastal-disk.mjs';

export async function buildCoastWorld({directory='assets/map/coasts/thais-native',report:inputReport,tiles:inputTiles,shared={},exportModels=true,updateManifest=true,coreOnly=false,quiet=false,shoreProfile,assetRoot=resolve(process.env.TW_PRIVATE_ASSET_ROOT??'assets/map')}={}){
const output=resolve(directory);if(!output.startsWith(resolve(assetRoot)+sep))throw Error('Private world assets must remain under the configured asset root.');mkdirSync(output,{recursive:true});const models=resolve(output,'models');if(exportModels)mkdirSync(models,{recursive:true});
const start=performance.now(),report=inputReport??JSON.parse(read('assets/map/coasts/thais.report.json')),bounds=report.sourceBounds,origin={x:bounds.x1,y:bounds.y1},source=shared.source??read('assets/map/master.otbm'),dat=shared.dat??read('assets/client/860/Tibia.dat'),sprBytes=shared.sprBytes??read('assets/client/860/Tibia.spr');
const types=shared.types??parseDat(dat.buffer.slice(dat.byteOffset,dat.byteOffset+dat.byteLength),{mapAttributes:true}).items,xml=shared.names??parseItemsXml(read('third_party/tfs/data/items/items.xml','latin1'));
const mapping=shared.mapping??new Map([...parseItemsOtb(read('third_party/tfs/data/items/items.otb')).items].map(([id,t])=>[id,t.clientId])),catalog=new Map([...mapping].map(([id,client])=>[id,{name:xml.get(id)?.name??'',flags:types.get(client)?.flags??0}]));
const tiles=inputTiles??[...tilesInBoxes(source,[{...bounds,x1:bounds.x1-16,y1:bounds.y1-16,x2:bounds.x2+16,y2:bounds.y2+16,z1:0,z2:bounds.z2??7}])],layout=buildWorldLayout(tiles,catalog,origin,shoreProfile);
const spr=shared.spr??await new SpriteFile({range:async(a,b)=>sprBytes.subarray(a,b)}).open(),commands=nativeMapCommands(tiles,types,mapping,origin,{maxFloor:bounds.z2??7});await spr.load(commands.map(c=>c.sprite));
const wallSources=new Map();for(const r of layout)if(r.kind==='wall'){const name=catalog.get(r.id).name,old=wallSources.get(name);if(!old||(catalog.get(r.id).flags&(1<<18)))wallSources.set(name,r);}
const sha=b=>createHash('sha256').update(b).digest('hex'),textures=[],textureIds=new Map(),materials=[],materialIds=new Map(),materialPixels=[];
function texture(pixels){const key=sha(pixels);if(textureIds.has(key))return textureIds.get(key);const id=textures.length;textures.push(pixels);textureIds.set(key,id);return id;}
function material(faces){const slots=faces.map(texture),key=slots.join(':');if(materialIds.has(key))return materialIds.get(key);const id=materials.length;materials.push(slots);materialPixels.push(faces);materialIds.set(key,id);return id;}
function itemPixels(r,size=32){const t={...(r.textureTile??r.tile),items:[r.item]},c=nativeMapCommands([t],types,mapping,{x:t.x,y:t.y},{maxFloor:15}).map(c=>({...c,x:c.x+(7-t.z)*32,y:c.y+(7-t.z)*32}));return composeNativeChunk(c,spr,32-size,32-size,size,size);}
// Unproject the original P45 south/east/top faces, then extend edge texels into hidden faces.
function wallFaces(r){
 if(r.kind==='wall')r=wallSources.get(catalog.get(r.id).name)??r;
 const source=itemPixels(r,64),east=(nativeWallAxis(catalog.get(r.id).flags)||r.mask)===5;
 const face=kind=>{
  const p=new Uint8Array(4096),queue=[];
  for(let y=0;y<32;y++)for(let x=0;x<32;x++){
   const u=(x+.5)/32,z=1-(y+.5)/32;let px,py;
   if(kind==='top'){px=32+32*(u-1);py=64-32*((y+.5)/32+1);}
   else if(kind==='east'){px=64-32*z;py=64-32*(u+z);}
   else{px=32+32*(u-z);py=64-32*z;}
   const from=(Math.max(0,Math.min(63,Math.floor(py)))*64+Math.max(0,Math.min(63,Math.floor(px))))*4,to=(y*32+x)*4;
   if(source[from+3]){p.set(source.subarray(from,from+4),to);queue.push(y*32+x);}
  }
  if(!queue.length){const first=source.findIndex((v,i)=>i%4===3&&v);if(first<0)throw Error('Empty wall source '+r.id);p.set(source.subarray(first-3,first+1),0);queue.push(0);}
  for(let i=0;i<queue.length;i++){const n=queue[i];for(const next of [n%32?n-1:-1,n%32<31?n+1:-1,n>=32?n-32:-1,n<992?n+32:-1])if(next>=0&&!p[next*4+3]){p.set(p.subarray(n*4,n*4+4),next*4);queue.push(next);}}
  return p;
 };
 const front=face(east?'east':'south'),side=face(east?'south':'east');return [face('top'),front,side];
}
const cache=new Map(),chunks=new Map(),counts={},floors=Array(16).fill(0),recipes=new Map(),examples=new Map(),grouped=new Map();
for(const r of layout){if(r.shoreArt)continue;if(r.kind==='liquid'&&r.z<=7)continue;if(coreOnly&&(r.x<0||r.y<0||r.x>bounds.x2-bounds.x1||r.y>bounds.y2-bounds.y1))continue;const key=`${r.x}:${r.y}:${r.z}:${r.kind==='floor'?(r.shore?'bank':'floor'):r.kind.includes('roof')?'roof':r.id}`;if(!grouped.has(key))grouped.set(key,[]);grouped.get(key).push(r);}
const artOrigin=report.artOrigin??{x:384,y:340},mappedEdges=mapShoreArtwork(tiles,types,mapping,catalog,origin);
function mappedFace(r,edge){
 const x=artOrigin.x+r.x,north=artOrigin.y-r.y,sand=oceanSandTile(x,north);
 const draws=edge?.draws??[],mask=draws.length?(r.shore??0):0;
 const key='ocean:'+x%3+':'+north%3+':'+mask+':'+draws.map(d=>[d.sprite,d.x,d.y].join('/')).join(',');
 if(!cache.has(key)){
  const water=shoreWaterHeight(7,shoreProfile)+OCEAN_RISE;
  const face=draws.length?oceanShorePixels(composeNativeChunk(draws,spr,0,0,32,32),sand,
   mask?(u,v)=>shoreHeight(mask,7,u,v,shoreProfile)>=water:null):sand;
  cache.set(key,material([face,face,face]));
 }
 return cache.get(key);
}
// Interior pool banks keep their local soil.
const dryGround=new Map();
for(const r of layout)if(r.z!==7&&r.kind==='floor'&&!r.shore&&shoreTerrain(catalog.get(r.id)?.name??'')&&(catalog.get(r.id).flags&1))
 dryGround.set([r.x,r.y,r.z].join(':'),r);
function bankGround(r){
 const reach=Math.ceil(shoreProfile?.reach??2)+1;
 for(let d=0;d<=reach;d++)for(let j=-d;j<=d;j++)for(let i=-d;i<=d;i++){
  if(Math.abs(i)+Math.abs(j)!==d)continue;
  const g=dryGround.get([r.x+i,r.y+j,r.z].join(':'));if(g)return g;
 }
}
function groupMaterial(group,r,flat){
 if(r.z===7&&r.kind==='floor'){
  const edge=mappedEdges.get(r.x+':'+r.y);
  if(r.shore||edge?.hasBorder)return mappedFace(r,edge);
 }
 const ground=r.shore?bankGround(r):null;
 const key=flat?(r.shore?'bank:':'surface:')+(r.shoreVirtual?'extension:':'')+[...group,...(ground?[ground]:[])].map(a=>{
  const type=types.get(mapping.get(a.id)),tile=a.textureTile??a.tile;
  return [a.id,tile.x%type.patternX,tile.y%type.patternY,a.z%type.patternZ].join(':');
 }).join(','):'wall:'+r.id+':'+((nativeWallAxis(catalog.get(r.id).flags)||r.mask)===5);
 if(cache.has(key))return cache.get(key);
 let faces;
 if(flat){
  const pixels=new Uint8Array(4096);
  for(const a of group){
   const layer=itemPixels(a);
   for(let i=0;i<4096;i+=4)if(layer[i+3])pixels.set(layer.subarray(i,i+4),i);
  }
  const base=ground?itemPixels(ground):null;
  const face=r.shoreVirtual&&base?base:r.shore?shoreFacePixels(pixels,32,base):pixels;
  faces=[face,face,face];
 }else faces=wallFaces(r);
 const mat=material(faces);cache.set(key,mat);return mat;
}
for(const group of grouped.values()){
 const r=group.at(-1),flat=['floor','roof','flat-roof','solid-ground','liquid'].includes(r.kind);
 const t=types.get(mapping.get(r.id)),mat=groupMaterial(group,r,flat);
 const model=worldModel(r),shape=model<22?[r.wallHeight,(r.wallTopCap?1:0)|(r.wallBottomCap?2:0),r.height-landFloorHeight(r.z),r.boundary??0]:(r.corners??[0,0,0,0]),record=[r.x,r.y,r.z,model,mat,r.shoreAnchor??r.id,...shape.map(n=>Math.round(n*1000)/1000),...(r.shore?[r.shore,...(r.shoreNeighbours??[])]:[])],cx=Math.floor(r.x/16)*16,cy=Math.floor(r.y/16)*16,chunkKey=cx+':'+cy;
 if(!chunks.has(chunkKey))chunks.set(chunkKey,{x:cx,y:cy,records:[]});chunks.get(chunkKey).records.push(record);counts[r.kind]=(counts[r.kind]??0)+1;floors[r.z]++;
 if(!recipes.has(model)&&(!flat||!t.patternX||t.patternX===1))recipes.set(model,{r,mat});
 const name=catalog.get(r.id).name,opaque=materialPixels[mat][0].reduce((n,v,i)=>n+(i%4===3&&v>0?1:0),0),old=examples.get(name);if(!old||opaque>old.opaque)examples.set(name,{r,mat,opaque});
}
if(!chunks.size&&coreOnly)return {world:null,result:null};
const width=1020,height=Math.ceil(textures.length/30)*34;if(height>4080)throw new WorldRegionCapacityError('World texture atlas exceeds its 16 MiB budget.');const pixels=new Uint8Array(width*height*4);
for(let i=0;i<textures.length;i++){const ox=i%30*34,oy=Math.floor(i/30)*34;for(let y=0;y<34;y++)for(let x=0;x<34;x++){const from=(Math.max(0,Math.min(31,y-1))*32+Math.max(0,Math.min(31,x-1)))*4;pixels.set(textures[i].subarray(from,from+4),((oy+y)*width+ox+x)*4);}}
const atlas=encodePng(width,height,pixels,{alpha:true,adaptive:true}),world={version:1,bankTexture:3,shoreline:shoreStandard(shoreProfile),...(shoreProfile?{waterItems:nativeWaterItems(catalog)}:{}),storeyHeight:STOREY_HEIGHT,groundHeight:GROUND_HEIGHT,origin:artOrigin,atlas:{filename:'world-atlas.png',width,height},materials,chunks:[...chunks.values()]};
world.revision=sha(Buffer.concat([atlas,Buffer.from(JSON.stringify(world))]));validateCoastWorld(world);
let written=0;function save(file,bytes){bytes=Buffer.from(bytes);const path=resolve(output,file);if(existsSync(path)&&read(path).equals(bytes))return;written+=bytes.length;if(written>100*1048576||statfsSync(output).bavail*statfsSync(output).bsize-bytes.length<coastalDiskFloor())throw Error('3D export exceeds its approved disk budget.');write(path,bytes);}
save('world-atlas.png',atlas);save('world.json',JSON.stringify(world));
const bases=[];if(exportModels){const stone=examples.get('stone wall');if(!stone)throw Error('Missing representative stone wall.');
function recipeEntry(model){
 if(model<16)return stone;if(model===22)return examples.get('wooden floor');if(model===23)return examples.get('tiled roof');
 return recipes.get(model)??(model>=20?recipes.get(model-2):null)??stone;
}
for(let model=0;model<24;model++){const entry=recipeEntry(model),name=model<16?'wall-mask-'+model:model<18?'window-'+(model%2?'ns':'ew'):model<20?'door-'+(model%2?'ns':'ew'):model<22?'open-door-'+(model%2?'ns':'ew'):model===22?'floor':'roof';save('models/'+name+'.json',JSON.stringify(coastModelRecipe(model,materialPixels[entry.mat],name)));bases.push(name);}
for(const [name,source,model]of [['framework-wall','framework wall',10],['brick-wall','brick wall',10],['flat-roof','flat roof',22],['stone-floor','stone tile',22]]){const entry=examples.get(source);if(entry){save('models/'+name+'.json',JSON.stringify(coastModelRecipe(model,materialPixels[entry.mat],name)));bases.push(name);}}
save('models/index.json',JSON.stringify({version:1,unitsPerTile:32,storeyHeight:STOREY_HEIGHT*32,metresPerUnit:1/32,models:bases,atlas:'../world-atlas.png',note:'Private Tibia textures. Surface Creator v2 editable base recipes; 8/32 wall thickness. Roof pitch is inferred per map footprint at runtime.'}));
for(const name of ['stone wall','framework wall','brick wall']){const r=wallSources.get(name),p=itemPixels(r,64);save('models/'+name.replaceAll(' ','-')+'-source.png',encodePng(64,64,p,{alpha:true,adaptive:true}));const faces=wallFaces(r),sheet=new Uint8Array(64*32*4);for(let y=0;y<32;y++){sheet.set(faces[1].subarray(y*128,y*128+128),y*256);sheet.set(faces[0].subarray(y*128,y*128+128),y*256+128);}save('models/'+name.replaceAll(' ','-')+'-textures.png',encodePng(64,32,sheet,{alpha:true,adaptive:true}));}
}
if(updateManifest){const nativePath=resolve(output,'manifest.json'),native=JSON.parse(read(nativePath));native.world={filename:'world.json',atlas:'world-atlas.png',revision:world.revision};save('manifest.json',JSON.stringify(native));}
const result={sourceBounds:bounds,sourceSha256:sha(source),datSha256:sha(dat),sprSha256:sha(sprBytes),counts,floors,records:world.chunks.reduce((n,c)=>n+c.records.length,0),chunks:chunks.size,materials:materials.length,textures:textures.length,textureBytes:pixels.length,encodedAtlasBytes:atlas.length,jsonBytes:Buffer.byteLength(JSON.stringify(world)),writtenBytes:written,buildMs:Math.round(performance.now()-start),baseRecipes:bases.length,storeyHeight:STOREY_HEIGHT,maximumMeasuredHeroHeight:1.4062501,roof:'Dedicated roof band beneath the upper slab; inferred hip pitch up to 0.8 m, flat roofs remain flat.',collision:'Mainland collision uses the same physical structural volumes; boat coast collision stays coarse.'};save('world-report.json',JSON.stringify(result,null,2));if(!quiet)console.log(JSON.stringify(result,null,2));return {world,result};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url)await buildCoastWorld();
