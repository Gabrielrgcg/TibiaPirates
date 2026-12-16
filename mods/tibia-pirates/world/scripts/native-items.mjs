import {readFileSync as read} from 'node:fs';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {tilesInBoxes} from '../../../../tools/otbm-slice/src/inspect.ts';
import {parseDat} from '../../naval/vendor/tibiaweb/tibia-sprites.mjs';
import {nativeMapCommands,nativeDetailGroups} from '../../fishing/src/native-map.mjs';
import {compareNativeDraws} from '../../fishing/src/native-stream.mjs';
import {landFloorHeight} from '../../naval/src/land-surfaces.mjs';
import {readDoorPairs} from '../../fishing/scripts/land-door-source.mjs';
import {loadDatapackCatalog} from '../../../../tools/otbm-slice/src/catalog.ts';

const sourceId=(tile,item,index)=>'map:'+tile.x+':'+tile.y+':'+tile.z+':'+index+':'+item.id;
function distances(input,w,h){const d=new Uint16Array(input.length).fill(65535);for(let i=0;i<input.length;i++)if(input[i])d[i]=0;for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=y*w+x;d[i]=Math.min(d[i],x?d[i-1]+1:65535,y?d[i-w]+1:65535,x&&y?d[i-w-1]+1:65535,x+1<w&&y?d[i-w+1]+1:65535);}for(let y=h-1;y>=0;y--)for(let x=w-1;x>=0;x--){const i=y*w+x;d[i]=Math.min(d[i],x+1<w?d[i+1]+1:65535,y+1<h?d[i+w]+1:65535,x+1<w&&y+1<h?d[i+w+1]+1:65535,x&&y+1<h?d[i+w-1]+1:65535);}return d;}

/** Identities and draw indices are verified against the already-installed private export. */
export function nativeMovableItems({selection,directory,origin,otb,definitions,land,mechanisms}){
 const b=selection.inventory.sourceBounds,inventory=selection.inventory,source=read('assets/map/master.otbm'),dat=read('assets/client/860/Tibia.dat'),types=parseDat(dat.buffer.slice(dat.byteOffset,dat.byteOffset+dat.byteLength),{mapAttributes:true}).items,mapping=new Map([...otb].map(([id,v])=>[id,v.clientId])),manifest=JSON.parse(read(resolve(directory,'manifest.json'))),catalog=loadDatapackCatalog('third_party/tfs/data');
 if(createHash('sha256').update(source).digest('hex')!==inventory.sourceSha256)throw Error('Native items require the matching source map.');
 const halo=16,aw=inventory.width+halo*2,ah=inventory.height+halo*2,expanded=new Uint8Array(aw*ah);for(let y=0;y<inventory.height;y++)expanded.set(selection.surface.subarray(y*inventory.width,(y+1)*inventory.width),(y+halo)*aw+halo);const shore=distances(expanded,aw,ah);
 const water=t=>/^(shallow water|water|sea|ocean)$/.test(definitions.get((t.items.find(i=>i.inline)??t.items[0])?.id)?.name??'');
 const tiles=[...tilesInBoxes(source,[{...b,x1:b.x1-halo,y1:b.y1-halo,x2:b.x2+halo,y2:b.y2+halo}])].filter(t=>selection.member(t)||t.z===7&&water(t)&&shore[(t.y-b.y1+halo)*aw+t.x-b.x1+halo]<=halo),waterCounts=new Map(),entries=new Map(),blocked=new Set(mechanisms.map(m=>m.id));
 const attr=(item,id)=>item.attrs.find(a=>a.id===id)?.value,point=t=>land.floorPoint({x:origin.x+t.x-b.x1+.5,y:origin.y-(t.y-b.y1+.5),z:landFloorHeight(t.z)},t.z,{nativeItem:true});
 const children=item=>item.items.map(child=>({type:child.id,count:otb.get(child.id)?.flags&128?Math.max(1,Number(attr(child,15)??1)):1,...(attr(child,4)?{actionId:attr(child,4)}:{}),children:children(child)}));
 for(const tile of tiles){if(tile.z===7&&water(tile)){const id=(tile.items.find(i=>i.inline)??tile.items[0]).id;waterCounts.set(id,(waterCounts.get(id)??0)+1);}if(tile.houseId||!selection.member(tile))continue;
  for(const [index,item]of tile.items.entries()){
   const native=otb.get(item.id),mechanism='native:'+tile.x+':'+tile.y+':'+tile.z+':'+item.id;if(!definitions.has(item.id)||!(native?.flags&64)||attr(item,4)||attr(item,5)||blocked.has(mechanism)||tile.x===32099&&tile.y===32198&&tile.z===9||tile.x===32005&&tile.y===32139&&tile.z===3)continue;
   const elevation=Math.min(manifest.nativeSourceElevationCap??Infinity,tile.items.slice(0,index).reduce((n,i)=>n+(types.get(mapping.get(i.id))?.elevation??0),0)),p=point(tile);if(!Number.isFinite(p.z))throw Error('Native item has no source floor.');const id=sourceId(tile,item,index),ref='prop:'+Math.floor(p.x)+':'+Math.floor(p.y)+':'+tile.z+':'+item.id,solids=land.geometry.query(p.x-2,p.y-2,p.x+2,p.y+2).solids.filter(r=>r[7]===ref);
   entries.set(id,{id,type:item.id,count:native.flags&128?Math.max(1,Number(attr(item,15)??1)):1,movable:true,point:p,elevation:elevation/16,source:{x:tile.x,y:tile.y,floor:tile.z,stack:index},children:children(item),solidIds:[...new Set(solids.map(r=>r[7]))],bounds:solids.map(r=>[r[0]-p.x,r[1]-p.y,r[2],r[3],r[4]-p.z,r[5]-p.z]),sceneryKey:[item.id,Math.floor(p.x),Math.floor(p.y),tile.z,elevation].join(':'),draws:[]});
  }
 }
 const doorPairs=readDoorPairs(),doorIds=new Set(tiles.flatMap(t=>t.items.filter(i=>/\bdoor$/.test(definitions.get(i.id)?.name??'')&&!/trapdoor/.test(definitions.get(i.id)?.name??'')).map(i=>i.id))),doorFrames=new Map();for(const id of doorIds){const pair=doorPairs.get(id)??{closed:id,open:id};doorFrames.set(id,{closed:types.get(mapping.get(pair.closed)),opened:types.get(mapping.get(pair.open))});}
 // Version-2 raster exports before floor bands used 1.75 m storeys. Verify every command below.
 const nativeFloorScale=manifest.nativeFloorScale??1.75/2;
 const sea=[...waterCounts].sort((a,b)=>b[1]-a[1])[0]?.[0],commands=nativeMapCommands(tiles,types,mapping,{x:b.x1,y:b.y1},{maxFloor:15,tileOrder:true,maxElevation:manifest.nativeSourceElevationCap??Infinity,floorScale:nativeFloorScale,doorFrames,doorPairs,doorCatalog:catalog,doorKey:t=>{const p=point(t);return 'door:'+Math.floor(p.x)+':'+Math.floor(p.y)+':'+t.z;},itemIdentity:sourceId}),groups=nativeDetailGroups(commands,mapping.get(sea));
 const bytes=read(resolve(directory,'sectors.bin')),floors=read(resolve(directory,'floors.bin')),view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 for(const [x,y,sector,start,count]of manifest.chunks){const group=groups.get(x/256+':'+y/256);if(!group||group.commands.length!==count)throw Error('Native item draw identities differ from the installed mainland. Rebuild the matching native export.');group.commands.sort(compareNativeDraws);const byteStart=manifest.sectors[sector][0];
  for(let i=0;i<count;i++){const cmd=group.commands[i],at=byteStart+(start+i)*6;if(view.getInt16(at,true)!==Math.trunc(cmd.x-x)||view.getInt16(at+2,true)!==Math.trunc(cmd.y-y)||floors[at/6]!==cmd.floor)throw Error('Native item painter order differs from the installed export: '+JSON.stringify({sector,start,i,x,y,expected:[cmd.x-x,cmd.y-y,cmd.floor],actual:[view.getInt16(at,true),view.getInt16(at+2,true),floors[at/6]]}));const entry=entries.get(cmd.sourceItem);if(entry)entry.draws.push([sector,start+i]);}
 }
 const items=[...entries.values()].filter(e=>e.draws.length>0),solidOwners=new Map();for(const e of items)for(const ref of e.solidIds){if(solidOwners.has(ref))throw Error('Native solids need unique instance references before this map can be exported: '+ref);solidOwners.set(ref,e.id);}for(const e of items){const pending=[...e.children];while(pending.length){const child=pending.pop();if(!definitions.has(child.type))throw Error('Native container has an undefined child item: '+child.type);pending.push(...(child.children??[]));}}const revision=createHash('sha256').update(inventory.sourceSha256).update(manifest.atlas.revision).update(JSON.stringify(items)).digest('hex');return {version:1,revision,sourceSha256:inventory.sourceSha256,renderRevision:manifest.atlas.revision,items};
}
