import {readFileSync as read,writeFileSync as write,mkdirSync,statfsSync} from 'node:fs';
import {resolve} from 'node:path';import {createHash} from 'node:crypto';import {pathToFileURL} from 'node:url';
import {openMap,NODE,decodeMapNode,decodeArea} from '../../../../tools/otbm-slice/src/otbm.ts';
import {parseItemsXml} from '../../../../tools/otbm-slice/src/itemsxml.ts';
import {loadDatapackCatalog} from '../../../../tools/otbm-slice/src/catalog.ts';
import {connectedLandmasses,selectUnderground,includeCoastalWater} from '../src/mainland-map.mjs';
import {mainlandDirectory} from './mainland-selection.mjs';

export function inspectMainland({directory='assets/map/mainland',townNames=['Thais','Rookgaard']}={}){
 const output=mainlandDirectory(directory);mkdirSync(output,{recursive:true});const bytes=read('assets/map/master.otbm'),stream=openMap(bytes),names=parseItemsXml(read('third_party/tfs/data/items/items.xml','latin1')),catalog=loadDatapackCatalog('third_party/tfs/data');
 const low=30000,high=34000,width=high-low,size=width*width,surface=new Uint8Array(size),present=new Uint16Array(size),open=new Uint16Array(size),floors=Array(16).fill(0);let towns=[],readTiles=0;
 for(const node of stream.children()){
  if(node.type===NODE.TOWNS){towns=decodeMapNode(stream.materialize(node)).towns;continue;}if(node.type!==NODE.TILE_AREA)continue;
  const p=stream.areaBase(node);if(p.z>15||p.x<low||p.x>=high||p.y<low||p.y>=high)continue;
  for(const t of decodeArea(stream.materialize(node)).tiles){
   if(t.x<low||t.x>=high||t.y<low||t.y>=high)continue;const index=(t.y-low)*width+t.x-low,ground=t.items.find(i=>i.inline)??t.items[0],name=names.get(ground?.id)?.name??'';readTiles++;floors[t.z]++;present[index]|=1<<t.z;
   if(!ground)continue;if(t.z<=7){if(!/^(shallow water|water|sea|ocean)$/.test(name))surface[index]=1;else if(t.z===7)open[index]|=1<<7;}
   else if(!catalog.blocks(ground.id)||/^(shallow water|water|lava|swamp)$/.test(name))open[index]|=1<<t.z;
  }
 }
 const seeds=townNames.map(name=>{const town=towns.find(t=>t.name===name);if(!town)throw Error('Missing landmass seed town: '+name);return (town.temple.y-low)*width+town.temple.x-low;});
 const component=connectedLandmasses(surface,width,width,seeds),caves=includeCoastalWater(selectUnderground(component.included,present,open,width,width),component.included,open,width,width),b={...component.bounds};
 for(let i=0;i<size;i++)if(caves[i]){const x=i%width,y=Math.floor(i/width);b.minX=Math.min(b.minX,x);b.maxX=Math.max(b.maxX,x);b.minY=Math.min(b.minY,y);b.maxY=Math.max(b.maxY,y);}
 const bounds={x1:b.minX+low,y1:b.minY+low,z1:0,x2:b.maxX+low,y2:b.maxY+low,z2:15},w=b.maxX-b.minX+1,h=b.maxY-b.minY+1,cropped=new Uint8Array(w*h),floorBytes=Buffer.alloc(w*h*2),selectedFloorTiles=Array(16).fill(0);
 if(w+128>2048||h+128>2048)throw Error('Selected world exceeds the bounded map dimensions.');
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){const from=(y+b.minY)*width+x+b.minX,to=y*w+x;cropped[to]=component.included[from];const bits=caves[from]|(cropped[to]?present[from]&255:0);floorBytes.writeUInt16LE(bits,to*2);for(let z=0;z<=15;z++)if(bits&(1<<z))selectedFloorTiles[z]++;}
 const report={version:2,sourceSha256:createHash('sha256').update(bytes).digest('hex'),sourceBounds:bounds,width:w,height:h,selectedLandTiles:component.count,readTiles,floors,selectedFloorTiles,townSeeds:townNames,towns:towns.map(t=>({...t,onMainland:Boolean(component.included[(t.temple.y-low)*width+t.temple.x-low])})),mask:'land.bin',floorMask:'floor-mask.bin',note:'Selected surface landmasses plus all source floors 0–15. Cave components seeded beneath those landmasses extend under the coast; opaque solid-earth interiors are trimmed while their cave-facing border remains. Surface coastline is independent of cave coverage.'};
 if(statfsSync(output).bavail*statfsSync(output).bsize-cropped.length-floorBytes.length<3*1024**3)throw Error('World inventory would cross the 3 GiB reserve.');
 write(resolve(output,'land.bin'),cropped);write(resolve(output,'floor-mask.bin'),floorBytes);write(resolve(output,'inventory.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));return report;
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url)inspectMainland();
