import {FISHING_TILE_METRES,COAST_PLACEMENT,coastTilePoint} from '../src/fishing-world.mjs';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {createHash} from 'node:crypto';
import {tilesInBoxes} from '../../../../tools/otbm-slice/src/inspect.ts';
import {parseItemsXml} from '../../../../tools/otbm-slice/src/itemsxml.ts';
import {compactCoastGrid,validateCoastalMap,coastalWaterPoint,coastBlocked} from '../src/coastal-map.mjs';

// Source-derived geography must remain in ignored assets. No sprites or full-world runtime objects.
const output=resolve(process.argv.slice(2).find(arg=>!arg.startsWith('--'))??'assets/map/coasts/thais.json'),source=resolve('assets/map/master.otbm');
if(!output.startsWith(resolve('assets/map')+'/')&&!output.startsWith(resolve('assets/map')+'\\'))throw Error('Coastal geography must stay below ignored assets/map.');
const manifest=JSON.parse(readFileSync('assets/map/reports/port-candidates.json','utf8')),captain=manifest.ports.find(p=>p.captain==='Captain Bluebear');
if(!captain)throw Error('Import the TibiaCamp map and Captain Bluebear marker first.');
const tileSize=FISHING_TILE_METRES,step=2,{worldWidth:width,worldHeight:height}=COAST_PLACEMENT,halo=16,cols=(COAST_PLACEMENT.width+halo*2)/step,rows=(COAST_PLACEMENT.height+halo*2)/step;
const origin={x:captain.x-210,y:captain.y-85},box={x1:origin.x,y1:origin.y,z1:7,x2:origin.x+255,y2:origin.y+169,z2:7};
const collisionBox={...box,x1:box.x1-halo,y1:box.y1-halo,x2:box.x2+halo,y2:box.y2+halo};
const grid=Array.from({length:rows},()=>Array(cols).fill(0)),votes=Array.from({length:rows*cols},()=>[0,0,0,0,0]),houses=new Map();
const names=parseItemsXml(readFileSync('third_party/tfs/data/items/items.xml','latin1')),bytes=readFileSync(source);let readTiles=0;
for(const t of tilesInBoxes(bytes,[collisionBox])){
 const ground=t.items.find(i=>i.inline)??t.items[0],name=names.get(ground?.id)?.name??'',water=/water|sea|ocean|swamp/i.test(name),kind=water?0:/wood|drawbridge/.test(name)?4:/sand/.test(name)?2:/pavement|marble|stone tile/.test(name)?3:1;
 const x=Math.floor((t.x-collisionBox.x1)/step),y=rows-1-Math.floor((t.y-collisionBox.y1)/step);votes[y*cols+x][kind]++;readTiles++;
 if(t.houseId){if(!houses.has(t.houseId))houses.set(t.houseId,[]);houses.get(t.houseId).push(coastTilePoint(t,origin));}
}
for(let y=0;y<rows;y++)for(let x=0;x<cols;x++){const counts=votes[y*cols+x];let kind=0;for(let n=1;n<=4;n++)if(counts[n]>(counts[kind]??0)||kind===0&&counts[n]>0)kind=n;grid[y][x]=kind;}
const rects=compactCoastGrid(grid,step*tileSize,8).map(([x,y,w,h,kind])=>[x+COAST_PLACEMENT.x-halo*tileSize,y+COAST_PLACEMENT.y-halo*tileSize,w,h,kind]),props=[];
const near=coastTilePoint(captain,origin);
const proto={version:1,id:'thais-coast',name:'Thais Coast',width,height,cellSize:step*tileSize,rects,props,ports:[{id:'thais',name:'Thais Port',x:50,y:height/2,radius:20,heading:Math.PI}]};
const berth=coastalWaterPoint(proto,near,26);proto.ports[0]={...proto.ports[0],...berth};
for(const [id,points]of houses){
 const x=points.reduce((a,p)=>a+p.x,0)/points.length,y=points.reduce((a,p)=>a+p.y,0)/points.length;
 if(props.length>=48||Math.hypot(x-berth.x,y-berth.y)>190||x<8||y<8||x>width-12||y>height-12||!coastBlocked(proto,{x,y}))continue;
 const scale=tileSize/3,w=(6+(id%3)*2)*scale,h=(6+(id%2)*2)*scale,top=1.2+(5+(id%3)-1.2)*scale,left=x-w/2,bottom=y-h/2;
 props.push([left,bottom,w,h,1.2,top,4],[left-.4*scale,bottom-.4*scale,w+.8*scale,h+.8*scale,top,top+1.2*scale,5],[left+.8*scale,bottom-.05*scale,1.3*scale,.15*scale,top-2*scale,top-.8*scale,6]);
}
const profile=validateCoastalMap(proto);mkdirSync(dirname(output),{recursive:true});writeFileSync(output,JSON.stringify(profile));
const report={sourceCommit:manifest.sourceCommit,sourceSha256:createHash('sha256').update(bytes).digest('hex'),sourceBounds:box,collisionSourceBounds:collisionBox,artOrigin:{x:COAST_PLACEMENT.x,y:COAST_PLACEMENT.top},tileSize,cellTiles:step,readTiles,landRectangles:rects.length,sceneryBoxes:props.length,bytes:Buffer.byteLength(JSON.stringify(profile)),port:profile.ports[0],note:'Only coastline classification is imported. City scenery uses original box geometry; imported ground includes the native16-tile halo; no Tibia sprites, scripts, NPC simulation, tile physics or cloth.'};
writeFileSync(output.replace(/\.json$/,'.report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));

if(process.argv.includes('--native')){if(output!==resolve('assets/map/coasts/thais.json'))throw Error('Native Thais export uses the default coastal profile path.');await import('./build-native-coast.mjs');}
