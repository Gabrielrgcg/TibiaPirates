import {readFile,writeFile,mkdir,rename,statfs,access} from 'node:fs/promises';
import {resolve,join} from 'node:path';import {pathToFileURL} from 'node:url';import {createHash} from 'node:crypto';
import {parseItemsXml} from '../../../../tools/otbm-slice/src/itemsxml.ts';
import {encodePng} from '../../../../tools/otbm-slice/src/png.ts';
import {validateCoastWorld} from '../src/coast-world.mjs';
import {validateStreamManifest} from '../src/native-stream.mjs';
import {mainlandDirectory} from './mainland-selection.mjs';
import {pixelMapSize,pixelMapColor,PIXEL_MAP_PALETTE,validatePixelMapDescriptor} from '../../naval/src/pixel-map.mjs';
const hash=b=>createHash('sha256').update(b).digest('hex');
export function pixelMapLayers(worldWidth,worldHeight){
 const size=pixelMapSize(worldWidth,worldHeight),count=size.width*size.height,layers=Array.from({length:16},(_,f)=>new Uint8Array(count).fill(f===7?1:0)),ranks=Array.from({length:16},()=>new Uint8Array(count));
 return {...size,layers,paint(x,y,floor,color,rank){if(x<0||y<0||x>=worldWidth||y>=worldHeight)return;const px=Math.floor((x+.5)*size.width/worldWidth),py=Math.floor((worldHeight-y-.5)*size.height/worldHeight),at=py*size.width+px;if(rank>=ranks[floor][at]){layers[floor][at]=color;ranks[floor][at]=rank;}}};
}
/** Build flat cartography from the existing export; never read sprites or rebuild terrain. */
export async function buildPixelMap({directory=resolve('assets/map/mainland')}={}){
 directory=mainlandDirectory(directory);const file=join(directory,'manifest.json'),before=await readFile(file),manifest=validateStreamManifest(JSON.parse(before)),profile=JSON.parse(await readFile(join(directory,'profile.json'))),disk=await statfs(directory);if(disk.bavail*disk.bsize<3*1024**3+16*1048576)throw Error('Keep the 3 GiB disk reserve.');
 const names=parseItemsXml(await readFile('third_party/tfs/data/items/items.xml','latin1')),pixels=pixelMapLayers(profile.width,profile.height);
 for(const region of manifest.worldRegions){const world=validateCoastWorld(JSON.parse(await readFile(join(directory,region.filename))));if(world.revision!==region.revision)throw Error('Structural map changed during pixel export.');for(const c of world.chunks)for(const r of c.records)pixels.paint(world.origin.x+r[0],world.origin.y-r[1]-1,r[2],pixelMapColor(r[3],names.get(r[5])?.name??''),r[3]<22?4:r[3]===25?0:2);}
 const placements=JSON.parse(await readFile(join(directory,'map-placements.json')));for(const p of placements.placements){const name=names.get(p.id)?.name??'';if(/tree|palm|\b(fir|pine|bush)\b/.test(name))pixels.paint(placements.origin.x+p.x,placements.origin.y-p.y-1,p.z,3,3);}
 const palette=PIXEL_MAP_PALETTE.map(c=>[parseInt(c.slice(1,3),16),parseInt(c.slice(3,5),16),parseInt(c.slice(5,7),16)]),files=[],data=[],digest=createHash('sha256').update(JSON.stringify([profile.width,profile.height,pixels.width,pixels.height]));
 for(let floor=0;floor<16;floor++){const rgb=new Uint8Array(pixels.width*pixels.height*3);for(let i=0;i<pixels.layers[floor].length;i++)rgb.set(palette[pixels.layers[floor][i]],i*3);const bytes=encodePng(pixels.width,pixels.height,rgb,{adaptive:true});files.push({filename:`pixel-map/f${floor}.png`,bytes:bytes.length});data.push(bytes);digest.update(bytes);}
 const descriptor=validatePixelMapDescriptor({version:1,revision:digest.digest('hex'),width:pixels.width,height:pixels.height,worldWidth:profile.width,worldHeight:profile.height,files});
 if(!(await readFile(file)).equals(before))throw Error('Map changed while building cartography.');
 const stage=join(directory,'pixel-map-build-'+process.pid+'-'+Date.now()),backups=join(directory,'backups');await mkdir(stage);for(let i=0;i<16;i++)await writeFile(join(stage,`f${i}.png`),data[i]);await mkdir(backups,{recursive:true});const backup=join(backups,'manifest-pixel-map-'+hash(before)+'.json');await writeFile(backup,before);if(!(await readFile(backup)).equals(before))throw Error('Pixel map manifest backup failed.');
 if(!(await readFile(file)).equals(before))throw Error('Map changed before pixel publication.');
 const target=join(directory,'pixel-map');let existing=false;try{await access(target);existing=true;}catch(e){if(e.code!=='ENOENT')throw e;}if(existing)await rename(target,join(backups,'pixel-map-'+Date.now()));await rename(stage,target);manifest.pixelMap=descriptor;await writeFile(file+'.next',JSON.stringify(manifest));await rename(file+'.next',file);
 const report={revision:descriptor.revision,width:pixels.width,height:pixels.height,floors:16,totalBytes:files.reduce((n,f)=>n+f.bytes,0),largestFloor:Math.max(...files.map(f=>f.bytes)),decodedFloorBytes:pixels.width*pixels.height*4};console.log('Pixel map: '+JSON.stringify(report));return report;
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url)await buildPixelMap({directory:process.argv[2]});
