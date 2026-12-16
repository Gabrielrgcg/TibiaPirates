import {readShoreProfile} from './shoreline-profile.mjs';
import {shoreStandard} from '../../naval/src/shore-banks.mjs';
import {mainlandSelection,mainlandTerrainTiles} from './mainland-selection.mjs';
import {readDoorPairs} from './land-door-source.mjs';
import {readFileSync,writeFileSync,statfsSync,renameSync,existsSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {tilesInBoxes} from '../../../../tools/otbm-slice/src/inspect.ts';
import {parseItemsOtb} from '../../../../tools/otbm-slice/src/itemsotb.ts';
import {parseItemsXml} from '../../../../tools/otbm-slice/src/itemsxml.ts';
import {loadDatapackCatalog} from '../../../../tools/otbm-slice/src/catalog.ts';
import {parseDat} from '../../naval/vendor/tibiaweb/tibia-sprites.mjs';
import {compileLand} from '../../naval/src/land-export.mjs';
import {validateLandIndex,LandGeometry,LAND_LIMITS} from '../../naval/src/land-world.mjs';
import {LAND_VERTICAL_LAYOUT} from '../../naval/src/land-surfaces.mjs';
import {bindSceneryHeights} from './scenery-heights.mjs';

export function buildLand({directory=resolve('assets/map/mainland')}={}){
 const shoreProfile=readShoreProfile(directory),shoreline=shoreStandard(shoreProfile);
 const start=performance.now(),inventory=JSON.parse(readFileSync(resolve(directory,'inventory.json'))),manifest=JSON.parse(readFileSync(resolve(directory,'manifest.json'))),profile=JSON.parse(readFileSync(resolve(directory,'profile.json'))),source=readFileSync('assets/map/master.otbm');
 if(createHash('sha256').update(source).digest('hex')!==inventory.sourceSha256)throw Error('Mainland source changed; rebuild the inventory.');
 const defs=parseItemsXml(readFileSync('third_party/tfs/data/items/items.xml','latin1')),otb=parseItemsOtb(readFileSync('third_party/tfs/data/items/items.otb')).items,dat=readFileSync('assets/client/860/Tibia.dat'),types=parseDat(dat.buffer.slice(dat.byteOffset,dat.byteOffset+dat.byteLength),{mapAttributes:true}).items;
 const catalog=new Map([...otb].map(([id,item])=>[id,{name:defs.get(id)?.name??'',flags:types.get(item.clientId)?.flags??0}])),items=loadDatapackCatalog('third_party/tfs/data'),bounds=inventory.sourceBounds;
 const selection=mainlandSelection(directory),tiles=mainlandTerrainTiles([...tilesInBoxes(source,[{...bounds,z1:0,z2:15}])],selection,defs,shoreProfile?.reach);
 const sceneryFile=resolve(directory,'scenery/index.json'),models=existsSync(sceneryFile)?JSON.parse(readFileSync(sceneryFile)).models:[],modelBounds=new Map(models.filter(m=>m.variant===undefined).map(m=>[m.id,m.bounds])),authoredModels=new Set(models.filter(m=>m.placementKind==='tile').map(m=>m.id));
 const result=compileLand(tiles,{shoreProfile,onProgress:phase=>console.log('Land export: '+phase),catalog,items,definitions:defs,doorPairs:readDoorPairs(),modelBounds,authoredModels,origin:{...manifest.origin,sourceX:bounds.x1,sourceY:bounds.y1},width:profile.width,height:profile.height});
 const authoredMetadata=authoredModels.size?{authoredModels:[...authoredModels].sort((a,b)=>a-b)}:{};
 const parts=[],chunks=[];let offset=0;const hash=createHash('sha256');for(const [key,data]of [...result.chunks].sort(([a],[b])=>a.localeCompare(b))){const bytes=Buffer.from(JSON.stringify(data));if(bytes.length>LAND_LIMITS.sector)throw Error('Land sector exceeds its budget.');chunks.push([...key.split(':').map(Number),offset,bytes.length]);parts.push(bytes);hash.update(bytes);offset+=bytes.length;}
 hash.update(JSON.stringify({...authoredMetadata,shoreline,vertical:LAND_VERTICAL_LAYOUT,width:profile.width,height:profile.height,size:32,chunks,regions:result.regions,stairs:result.stairs,landings:result.landings,boundaries:result.boundaries,passages:result.passages,grates:result.grates,mappedLandings:result.mappedLandings,holes:result.holes,portals:result.portals,stairItems:result.stairItems,stairCarveItems:result.stairCarveItems}));
 const index={version:1,...authoredMetadata,shoreline,vertical:LAND_VERTICAL_LAYOUT,revision:hash.digest('hex'),width:profile.width,height:profile.height,size:32,chunks,regions:result.regions,stairs:result.stairs,landings:result.landings,boundaries:result.boundaries,passages:result.passages,grates:result.grates,mappedLandings:result.mappedLandings,holes:result.holes,portals:result.portals,stairItems:result.stairItems,stairCarveItems:result.stairCarveItems};
 const indexBytes=Buffer.from(JSON.stringify(index));if(indexBytes.length>LAND_LIMITS.index||offset>LAND_LIMITS.total||statfsSync(directory).bavail*statfsSync(directory).bsize-offset-indexBytes.length<3*1024**3)throw Error('Land export exceeds its budget or 3 GiB disk reserve.');
 try{validateLandIndex(index);}catch(error){const stem='land-rejected-'+Date.now();writeFileSync(resolve(directory,stem+'.json'),JSON.stringify({error:error.message,index,sceneryHeights:result.sceneryHeights,blockedPassages:result.blockedPassages}));writeFileSync(resolve(directory,stem+'.bin'),Buffer.concat(parts));throw Error(error.message+'; retained private diagnostics: '+stem,{cause:error});}
 const validation=new LandGeometry(index);for(const [key,data]of result.chunks)validation.install(key,data);validation.clear();
 for(const [file,data]of [['land-sectors.bin',Buffer.concat(parts)],['land-index.json',indexBytes]]){writeFileSync(resolve(directory,file+'.next'),data);renameSync(resolve(directory,file+'.next'),resolve(directory,file));}
 profile.shoreline=shoreline;profile.land={url:'/coastal-native/mainland/land-index.json',revision:index.revision,layout:LAND_VERTICAL_LAYOUT.version};manifest.land={filename:'land-index.json',revision:index.revision,bytes:offset};
 writeFileSync(resolve(directory,'profile.json'),JSON.stringify(profile));writeFileSync(resolve(directory,'manifest.json'),JSON.stringify(manifest));
 const scenery=bindSceneryHeights({directory,heights:result.sceneryHeights,collisionRevision:index.revision});if(scenery)console.log('Scenery height anchors: '+JSON.stringify(scenery));
 const report={revision:index.revision,sourceSha256:inventory.sourceSha256,sectors:chunks.length,bytes:offset,indexBytes:indexBytes.length,stairs:result.stairs.length,passages:result.passages.length,blockedPassages:result.blockedPassages,stairItems:result.stairItems,elapsedMs:performance.now()-start};writeFileSync(resolve(directory,'land-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));return index;
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url)buildLand({directory:process.env.MAINLAND_DIRECTORY});
