import {coastalDiskFloor} from './coastal-disk.mjs';
import {readFileSync,writeFileSync,mkdirSync,statfsSync,statSync,existsSync} from 'node:fs';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {tilesInBoxes} from '../../../../tools/otbm-slice/src/inspect.ts';
import {parseItemsOtb} from '../../../../tools/otbm-slice/src/itemsotb.ts';
import {parseItemsXml} from '../../../../tools/otbm-slice/src/itemsxml.ts';
import {encodePng} from '../../../../tools/otbm-slice/src/png.ts';
import {parseDat,SpriteFile} from '../../naval/vendor/tibiaweb/tibia-sprites.mjs';
import {nativeMapCommands,composeNativeChunk,nativeDetailGroups} from '../src/native-map.mjs';
import {buildNativeAtlas} from '../src/native-atlas.mjs';
import {validateCoastWorldDescriptor} from '../src/coast-world.mjs';

// Derived Tibia images never leave ignored assets/map. Only these compiled chunks reach the local client.
const directory=resolve('assets/map/coasts/thais-native');mkdirSync(directory,{recursive:true});
const report=JSON.parse(readFileSync('assets/map/coasts/thais.report.json','utf8')),profilePath='assets/map/coasts/thais.json',profile=JSON.parse(readFileSync(profilePath,'utf8')),bounds=report.sourceBounds;
const bytes=readFileSync('assets/map/master.otbm'),datBytes=readFileSync('assets/client/860/Tibia.dat'),sprBytes=readFileSync('assets/client/860/Tibia.spr');
const types=parseDat(datBytes.buffer.slice(datBytes.byteOffset,datBytes.byteOffset+datBytes.length),{mapAttributes:true}).items,mapping=new Map([...parseItemsOtb(readFileSync('third_party/tfs/data/items/items.otb')).items].map(([id,t])=>[id,t.clientId]));
const names=parseItemsXml(readFileSync('third_party/tfs/data/items/items.xml','latin1'));
const tiles=[...tilesInBoxes(bytes,[{...bounds,x1:bounds.x1-16,y1:bounds.y1-16,x2:bounds.x2+16,y2:bounds.y2+16,z1:0,z2:7}])],surface=new Set(),waterIds=new Map(),floors=Array(8).fill(0);
for(const t of tiles){floors[t.z]++;if(t.z===7){surface.add(t.x+':'+t.y);const ground=t.items.find(i=>i.inline)??t.items[0];if(/^(shallow water|water)$/.test(names.get(ground?.id)?.name??''))waterIds.set(ground.id,(waterIds.get(ground.id)??0)+1);}}
const water=[...waterIds].sort((a,b)=>b[1]-a[1])[0]?.[0];if(!water)throw Error('No native sea ground found.');let filledWater=0;
for(let x=bounds.x1;x<=bounds.x2;x++)for(let y=bounds.y1;y<=bounds.y2;y++)if(!surface.has(x+':'+y)){tiles.push({x,y,z:7,items:[{id:water,attrs:[],items:[],inline:true}]});filledWater++;}
const commands=nativeMapCommands(tiles,types,mapping,{x:bounds.x1,y:bounds.y1}),chunkSize=256,groups=nativeDetailGroups(commands,mapping.get(water),chunkSize);
if(groups.size>1200)throw Error('Native coastal window exceeded its chunk budget.');
const spr=await new SpriteFile({range:async(a,b)=>sprBytes.subarray(a,b)}).open();await spr.load(commands.map(c=>c.sprite));
const chunks=[],reuseChunks=process.argv.includes('--background-only');let outputBytes=0;
for(const group of groups.values()){
 const filename=`c${group.x/chunkSize}_${group.y/chunkSize}.png`;
 if(reuseChunks){outputBytes+=statSync(resolve(directory,filename)).size;chunks.push([group.x,group.y,filename]);continue;}
 const pixels=composeNativeChunk(group.commands,spr,group.x,group.y,chunkSize,chunkSize),png=encodePng(chunkSize,chunkSize,pixels,{alpha:true,adaptive:true}),disk=statfsSync(directory);
 if(disk.bavail*disk.bsize-png.length<coastalDiskFloor())throw Error('Native export would cross the required 3 GiB free disk floor.');
 writeFileSync(resolve(directory,filename),png);chunks.push([group.x,group.y,filename]);outputBytes+=png.length;
 if(chunks.length%100===0)console.log(`Native map: ${chunks.length}/${groups.size} chunks, ${(outputBytes/1048576).toFixed(2)} MiB`);
}
let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity;for(const c of commands){minX=Math.min(minX,c.x);minY=Math.min(minY,c.y);maxX=Math.max(maxX,c.x+32);maxY=Math.max(maxY,c.y+32);}minX=Math.floor(minX/256)*256;minY=Math.floor(minY/256)*256;
const width=Math.ceil(maxX/256)*256-minX,height=Math.ceil(maxY/256)*256-minY;
const stride=16,overview={filename:'overview.png',x:minX,y:minY,width,height,stride},preview=composeNativeChunk(commands,spr,minX,minY,Math.ceil(width/stride),Math.ceil(height/stride),{stride});
const overviewPng=encodePng(Math.ceil(width/stride),Math.ceil(height/stride),preview,{alpha:true,adaptive:true});const free=statfsSync(directory);if(free.bavail*free.bsize-overviewPng.length<coastalDiskFloor())throw Error('Native overview would cross the disk floor.');writeFileSync(resolve(directory,'overview.png'),overviewPng);
const waterType=types.get(mapping.get(water)),waterWidth=waterType.patternX*32,waterHeight=waterType.patternY*32;if(waterWidth>256||waterHeight>256)throw Error('Native water pattern exceeds its budget.');
const waterTiles=[];for(let x=0;x<waterType.patternX;x++)for(let y=0;y<waterType.patternY;y++)waterTiles.push({x:bounds.x1+x,y:bounds.y1+y,z:7,items:[{id:water,attrs:[],items:[],inline:true}]});
const waterCommands=nativeMapCommands(waterTiles,types,mapping,{x:bounds.x1,y:bounds.y1});await spr.load(waterCommands.map(c=>c.sprite));
const waterPng=encodePng(waterWidth,waterHeight,composeNativeChunk(waterCommands,spr,0,0,waterWidth,waterHeight),{alpha:true,adaptive:true});if(statfsSync(directory).bavail*statfsSync(directory).bsize-waterPng.length<coastalDiskFloor())throw Error('Native water pattern would cross the disk floor.');writeFileSync(resolve(directory,'water.png'),waterPng);
const seaPattern={filename:'water.png',width:waterWidth,height:waterHeight};
const pack=buildNativeAtlas(groups,spr.cache),atlasPng=encodePng(pack.descriptor.width,pack.descriptor.height,pack.pixels,{alpha:true,adaptive:true});
if(statfsSync(directory).bavail*statfsSync(directory).bsize-atlasPng.length-pack.commands.length<coastalDiskFloor())throw Error('Native atlas would cross the disk floor.');
const revision=createHash('sha256').update(atlasPng).update(pack.commands).update(overviewPng).update(waterPng).update(JSON.stringify(pack.descriptor)).digest('hex'),atlas={...pack.descriptor,revision};
writeFileSync(resolve(directory,atlas.filename),atlasPng);writeFileSync(resolve(directory,atlas.commands),pack.commands);
const manifest={version:1,id:'thais',chunkSize,pixelsPerTile:32,tileSize:report.tileSize,worldHeight:profile.height,origin:report.artOrigin??{x:0,y:profile.height},floors:[0,7],chunks,overview,water:seaPattern,atlas};
const worldReportPath=resolve(directory,'world-report.json'),previousManifestPath=resolve(directory,'manifest.json');
if(existsSync(worldReportPath)&&existsSync(previousManifestPath)){
 const worldReport=JSON.parse(readFileSync(worldReportPath)),previous=JSON.parse(readFileSync(previousManifestPath));
 if(worldReport.sourceSha256===createHash('sha256').update(bytes).digest('hex')&&worldReport.datSha256===createHash('sha256').update(datBytes).digest('hex')&&worldReport.sprSha256===createHash('sha256').update(sprBytes).digest('hex')&&JSON.stringify(worldReport.sourceBounds)===JSON.stringify(bounds)&&previous.world&&existsSync(resolve(directory,'world.json'))&&existsSync(resolve(directory,'world-atlas.png')))manifest.world=validateCoastWorldDescriptor(previous.world);
}
writeFileSync(resolve(directory,'manifest.json'),JSON.stringify(manifest));
profile.raster={url:'/coastal-native/thais/manifest.json'};writeFileSync(profilePath,JSON.stringify(profile));
const result={sourceSha256:createHash('sha256').update(bytes).digest('hex'),datSha256:createHash('sha256').update(datBytes).digest('hex'),sprSha256:createHash('sha256').update(sprBytes).digest('hex'),sourceFloors:floors,undergroundTiles:0,filledWaterTiles:filledWater,drawCommands:commands.length,uniqueSprites:spr.cache.size,chunks:chunks.length,encodedBytes:outputBytes,atlasBytes:atlasPng.length,atlasDecodedBytes:pack.pixels.length,commandBytes:pack.commands.length,overviewBytes:overviewPng.length,waterPatternBytes:waterPng.length,overviewStride:stride,phase:0,nativePixelSize:32,note:'Original sprite pixels, RME floor/leaf/item order and offsets. Unmapped sea cells use the native local water ground. Private source/derived images remain ignored.'};
writeFileSync(resolve(directory,'report.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result,null,2));
if(process.argv.includes('--world'))await (await import('./build-coast-world.mjs')).buildCoastWorld();
