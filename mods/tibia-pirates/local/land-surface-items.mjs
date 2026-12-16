import {createHash} from 'node:crypto';
import {existsSync,readFileSync,statSync} from 'node:fs';
import {resolve,sep} from 'node:path';
import {PNG} from 'pngjs';
import {roofAlphaRows} from '../naval/src/roof-coverage.mjs';

import {SEWER_GRATE,fixedHullRim} from '../naval/src/land-surfaces.mjs';
import {depthSource} from '../naval/src/ocean-depth.mjs';

const cache=new Map();
// Native 8.60 straight planks and their inner and outer bridge corners.
const bridgeEdge=id=>id>=434&&id<=445;

// The native map stacks a plank deck over the hull outline. Planks alone
// also occur inside houses, so only fill the enclosed ship footprints.
export function fixedHullWaters({origin,placements},level){
 const rim=new Set(),rows=new Map();
 for(const item of placements)if(fixedHullRim(item.id,item.z))
  rim.add((origin.x+item.x)+':'+(origin.y-item.y-1));
 while(rim.size){
  const first=rim.values().next().value,points=[first.split(':').map(Number)];
  rim.delete(first);
  for(const [x,y] of points)for(let j=-1;j<=1;j++)for(let i=-1;i<=1;i++)
   if(rim.delete((x+i)+':'+(y+j)))points.push([x+i,y+j]);
  const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]);
  const left=Math.min(...xs)-1,bottom=Math.min(...ys)-1;
  const width=Math.max(...xs)-left+2,height=Math.max(...ys)-bottom+2;
  const cells=new Uint8Array(width*height);
  for(const [x,y] of points)cells[(y-bottom)*width+x-left]=1;
  const outside=[0];cells[0]=2;
  for(const at of outside){
   const x=at%width,y=Math.floor(at/width);
   for(const [u,v] of [[x-1,y],[x+1,y],[x,y-1],[x,y+1]]){
    const k=v*width+u;
    if(u>=0&&u<width&&v>=0&&v<height&&cells[k]===0){cells[k]=2;outside.push(k);}
   }
  }
  for(let j=1;j<height-1;j++){
   let run=null;
   for(let i=1;i<width-1;i++){
    if(cells[j*width+i]===2){run=null;continue;}
    const x=left+i,y=bottom+j,key=Math.floor(x/32)+':'+Math.floor(y/32);
    if(!run||x%32===0){
     run=[x,y,0,1,level,7];if(!rows.has(key))rows.set(key,[]);rows.get(key).push(run);
    }
    run[2]++;
   }
  }
 }
 return rows;
}
/** Shared immutable item identity index from the same revisioned structural export. */
export function landSurfaceItems(directory){
 const manifest=JSON.parse(readFileSync(resolve(directory,'manifest.json'))),regions=manifest.worldRegions??[];
 const shoreline=JSON.parse(readFileSync(resolve(directory,'profile.json'))).shoreline;
 const mapFile=resolve(directory,'map-placements.json'),mapStamp=existsSync(mapFile)?statSync(mapFile):null;
 const structure=JSON.stringify(regions.map(r=>[r.filename,r.revision]));
 const key=resolve(directory)+':'+createHash('sha256').update(structure).digest('hex')+':'+JSON.stringify(shoreline)+':'+mapStamp?.mtimeMs;if(cache.has(key))return cache.get(key);
 const map=mapStamp?JSON.parse(readFileSync(mapFile)):null;
 const grates=(map?.placements??[]).filter(p=>p.id===SEWER_GRATE).map(p=>[map.origin.x+p.x,map.origin.y-p.y-1,p.z]);
 const hulls=map?fixedHullWaters(map,shoreline?.profile?.seaLevel??0):new Map();
 const hullCells=new Set(),depth=[];
 for(const rows of hulls.values())for(const [x,y,w] of rows){
  depth.push(x,y,w,3,0,0);
  for(let i=0;i<w;i++)hullCells.add((x+i)+':'+y);
 }
 const sectors=new Map(),coverageSectors=new Map(),stamps=[];
 for(const region of regions){
  const file=resolve(directory,region.filename);if(!file.startsWith(resolve(directory)+sep)||statSync(file).size>8*1048576)throw Error('Invalid structural item source.');
  const stat=statSync(file);stamps.push([file,stat.size,stat.mtimeMs]);const world=JSON.parse(readFileSync(file));if(world.revision!==region.revision)throw Error('Structural item revision mismatch.');if((shoreline?.profile||world.shoreline?.profile)&&JSON.stringify(shoreline)!==JSON.stringify(world.shoreline))throw Error('Structural shoreline and collision profile mismatch. Rebuild the complete export.');
  let atlas;const slots=new Map();
  for(const chunk of world.chunks){
   const spans=[],footprints=new Map();
   for(const r of chunk.records){
    const x=world.origin.x+r[0],y=world.origin.y-r[1]-1,key=Math.floor(x/32)+':'+Math.floor(y/32);
    if(r[3]===22||r[3]===23){if(!sectors.has(key))sectors.set(key,[]);sectors.get(key).push(x,y,r[2],r[5],r[3]===23?1:0);}
    if(r[3]===23||r[3]===22&&!r[10]&&bridgeEdge(r[5])){
     const slot=world.materials[r[4]][0];
     if(!slots.has(slot)){
      const path=resolve(directory,region.atlas);
      if(!path.startsWith(resolve(directory)+sep))throw Error('Invalid surface atlas path.');
      atlas??=PNG.sync.read(readFileSync(path));
      slots.set(slot,roofAlphaRows(atlas.data,atlas.width,slot));
     }
     const mask=slots.get(slot),cell=[x,y,r[2],r[3]].join(':');
     const entry=footprints.get(cell);
     if(!entry)footprints.set(cell,{x,y,floor:r[2],model:r[3],key,mask});
     else if(entry.mask!==mask&&entry.mask)entry.mask=mask?mask.map((bits,i)=>(bits|entry.mask[i])>>>0):null;
    }
    const source=depthSource(r,hullCells.has(x+':'+y));
    if(source)spans.push([x,y,...source]);
   }
   // A separate floor beneath a trim sprite still carries the character.
   if(footprints.size)for(const r of chunk.records)if(r[3]===22&&!r[10]&&!bridgeEdge(r[5]))
    footprints.delete([world.origin.x+r[0],world.origin.y-r[1]-1,r[2],22].join(':'));
   for(const {x,y,floor,model,key,mask} of footprints.values()){
    if(!mask||mask.every(bits=>bits===0xffffffff))continue;
    if(!coverageSectors.has(key))coverageSectors.set(key,{});
    const coverage=coverageSectors.get(key),name=model===23?'roofCoverage':'floorCoverage';
    const section=coverage[name]??={tiles:[],masks:[]};
    let index=section.masks.indexOf(mask);
    if(index<0){index=section.masks.length;section.masks.push(mask);}
    section.tiles.push(x,y,floor,index);
   }
   spans.sort((a,b)=>a[1]-b[1]||a[2]-b[2]||a[3]-b[3]||a[4]-b[4]||a[0]-b[0]);
   let run;
   for(const [x,y,kind,id,z] of spans){
    if(run&&run[0]+run[2]===x&&run[1]===y&&run[3]===kind&&run[4]===id&&run[5]===z){run[2]++;continue;}
    if(run)depth.push(...run);run=[x,y,1,kind,id,z];
   }
   if(run)depth.push(...run);
  }
 }
 const depthRuns=Int16Array.from(depth);
 const revision=createHash('sha256').update(structure).update('surface-footprints:2').update(JSON.stringify(grates)).update(JSON.stringify([...hulls])).update(Buffer.from(depthRuns.buffer)).digest('hex');
 let bytes=0;for(const [key,rows]of sectors){const packed=Uint16Array.from(rows);sectors.set(key,packed);bytes+=packed.byteLength;}if(bytes>16*1048576)throw Error('Structural item identity exceeds its budget.');
 const unchanged=()=>{for(const [file,size,mtime]of stamps){const now=statSync(file);if(now.size!==size||now.mtimeMs!==mtime)throw Error('Structural export changed. Restart the preview.');}};
 const result={bytes,revision,depthRuns,enrichIndex(index){
  const mappedLandings=index.mappedLandings??(index.landings??[]).filter(([x,y,,,,,,,,floor])=>{
   const rows=sectors.get(Math.floor(x/32)+':'+Math.floor(y/32))??[];
   for(let i=0;i<rows.length;i+=5)if(rows[i]===x&&rows[i+1]===y&&rows[i+2]===floor&&!rows[i+4])return true;
   return false;
  }).map(r=>[r[0],r[1],r[9]]);
  return {...index,grates:map?grates:index.grates,mappedLandings};
 },withSectorGeometry(key,data){const coverage=coverageSectors.get(key);if(coverage)data={...data,...coverage};const rows=hulls.get(key);return rows?{...data,waters:[...(data.waters??[]),...rows],hullWaterCount:rows.length}:data;},tiles(key){unchanged();return sectors.get(key)??new Uint16Array();},tag(key,data){unchanged();return {...data,surfaceItems:data.surfaceItems??data.surfaces.map(()=>0),surfaceTiles:Array.from(sectors.get(key)??[])};}};
 cache.set(key,result);while(cache.size>2)cache.delete(cache.keys().next().value);return result;
}
