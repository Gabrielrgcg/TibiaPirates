import {readShoreProfile} from './shoreline-profile.mjs';
import {mainlandSelection,mainlandTerrainTiles} from './mainland-selection.mjs';
import {readFileSync as read,writeFileSync as write,existsSync} from 'node:fs';import {resolve} from 'node:path';import {pathToFileURL} from 'node:url';
import {tilesInBoxes} from '../../../../tools/otbm-slice/src/inspect.ts';import {parseItemsOtb} from '../../../../tools/otbm-slice/src/itemsotb.ts';import {parseItemsXml} from '../../../../tools/otbm-slice/src/itemsxml.ts';import {parseDat,SpriteFile} from '../../naval/vendor/tibiaweb/tibia-sprites.mjs';
import {createHash} from 'node:crypto';
import {buildCoastWorld} from './build-coast-world.mjs';import {validateStreamManifest} from '../src/native-stream.mjs';

export function tagAuthoredTerrain(world,ids,atlasBytes){
 world.authoredModels=[...ids].sort((a,b)=>a-b);delete world.revision;
 world.revision=createHash('sha256').update(atlasBytes).update(JSON.stringify(world)).digest('hex');
}

export async function buildMainlandWorld({shared,tiles,inventory,origin,directory:inputDirectory='assets/map/mainland',assetRoot=resolve(process.env.TW_PRIVATE_ASSET_ROOT??'assets/map')}={}){
 const directory=resolve(inputDirectory),shoreProfile=readShoreProfile(directory);inventory??=JSON.parse(read(resolve(directory,'inventory.json')));const manifest=JSON.parse(read(resolve(directory,'manifest.json')));origin??=manifest.origin;
 const sceneryFile=resolve(directory,'scenery/index.json'),authoredModels=existsSync(sceneryFile)?JSON.parse(read(sceneryFile)).models.filter(m=>m.placementKind==='tile').map(m=>m.id):[];
 const bounds=inventory.sourceBounds,selection=mainlandSelection(directory);if(!shared){const source=read('assets/map/master.otbm'),dat=read('assets/client/860/Tibia.dat'),sprBytes=read('assets/client/860/Tibia.spr'),types=parseDat(dat.buffer.slice(dat.byteOffset,dat.byteOffset+dat.byteLength),{mapAttributes:true}).items,mapping=new Map([...parseItemsOtb(read('third_party/tfs/data/items/items.otb')).items].map(([id,t])=>[id,t.clientId])),names=parseItemsXml(read('third_party/tfs/data/items/items.xml','latin1')),spr=await new SpriteFile({range:async(a,b)=>sprBytes.subarray(a,b)}).open();shared={source,dat,sprBytes,types,mapping,names,spr};}
 const member=t=>selection.member(t);
 tiles=mainlandTerrainTiles(tiles??[...tilesInBoxes(shared.source,[bounds])],selection,shared.names,shoreProfile?.reach);const regions=[],reports=[];
 async function region(b,name){
  const x=b.x1-bounds.x1,y=b.y1-bounds.y1,selected=tiles.filter(t=>t.x>=b.x1-16&&t.x<=b.x2+16&&t.y>=b.y1-16&&t.y<=b.y2+16);
  if(!selected.some(t=>member(t)&&t.x>=b.x1&&t.x<=b.x2&&t.y>=b.y1&&t.y<=b.y2))return;
  const artOrigin={x:origin.x+x,y:origin.y-y};console.log(`Mainland 3D: ${name}, ${selected.length} source tiles`);
  let built;try{built=await buildCoastWorld({directory:resolve(directory,name),report:{sourceBounds:b,artOrigin},tiles:selected,shared,shoreProfile,assetRoot,coreOnly:true,exportModels:false,updateManifest:false,quiet:true});}
  catch(error){if(error.code!=='WORLD_REGION_CAPACITY'||b.x2-b.x1<63||b.y2-b.y1<63)throw error;const mx=Math.floor((b.x1+b.x2)/2),my=Math.floor((b.y1+b.y2)/2);console.log('Subdividing dense region '+name);for(const [n,q]of [[b.x1,b.y1,mx,my],[mx+1,b.y1,b.x2,my],[b.x1,my+1,mx,b.y2],[mx+1,my+1,b.x2,b.y2]].entries())await region({...b,x1:q[0],y1:q[1],x2:q[2],y2:q[3]},name+(name.includes('_q')?'':'_q')+n);return;}
  const {world,result}=built;if(!world)return;tagAuthoredTerrain(world,authoredModels,read(resolve(directory,name,'world-atlas.png')));write(resolve(directory,name,'world.json'),JSON.stringify(world));regions.push({x:artOrigin.x,y:artOrigin.y-(b.y2-b.y1+1),width:b.x2-b.x1+1,height:b.y2-b.y1+1,filename:name+'/world.json',atlas:name+'/world-atlas.png',revision:world.revision,textureBytes:result.textureBytes});reports.push({name,...result,jsonBytes:Buffer.byteLength(JSON.stringify(world))});
 }
 for(let y=0;y<inventory.height;y+=128)for(let x=0;x<inventory.width;x+=128)await region({x1:bounds.x1+x,y1:bounds.y1+y,z1:0,x2:Math.min(bounds.x2,bounds.x1+x+127),y2:Math.min(bounds.y2,bounds.y1+y+127),z2:15},`w${x/128}_${y/128}`);
 manifest.worldRegions=regions;validateStreamManifest(manifest);write(resolve(directory,'manifest.json'),JSON.stringify(manifest));write(resolve(directory,'world-report.json'),JSON.stringify({regions:reports,records:reports.reduce((n,r)=>n+r.records,0),encodedBytes:reports.reduce((n,r)=>n+r.encodedAtlasBytes+r.jsonBytes,0),note:'All source floors0..15; only nearby regions loaded in optional 3D.'},null,2));console.log('Mainland 3D complete: '+regions.length+' regions.');return regions;
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url)await buildMainlandWorld({directory:process.env.MAINLAND_DIRECTORY,assetRoot:process.env.TW_PRIVATE_ASSET_ROOT});
