import {landFloorHeight} from './land-surfaces.mjs';

export const isLandSurfaceId=value=>typeof value==='string'&&value.length<=64&&/^\d+:\d+\/\d+(?:\/p\d+)?$/.test(value);

/** Recover source item identity without changing the compiled surface or stair shape. */
export function tagLandSurfaces(data,tiles,{activeItems=null,fixedSurface}={}){
 if(data.surfaceItems)return data;
 // Only split compiled spans that can contain one of the edited source tiles.
 const editedRows=new Map();
 if(activeItems)for(let i=0;i<tiles.length;i+=5){
  if(!activeItems.has(tiles[i+3]))continue;
  const row=tiles[i+1]*16+tiles[i+2];
  if(!editedRows.has(row))editedRows.set(row,new Set());
  editedRows.get(row).add(tiles[i]);
 }
 function touchesEdit(r){
  for(let y=Math.ceil(r[1]);y<r[1]+r[3];y++){
   const xs=editedRows.get(y*16+r[9]);
   if(xs)for(const x of xs)if(x>=r[0]&&x<r[0]+r[2])return true;
  }
  return false;
 }
 const sources=new Map();
 for(let i=0;i<tiles.length;i+=5){
  const x=tiles[i],y=tiles[i+1],floor=tiles[i+2];
  if(activeItems&&!editedRows.get(y*16+floor)?.has(x))continue;
  const key=x+':'+y+':'+floor;
  if(!sources.has(key))sources.set(key,[]);
  sources.get(key).push({id:tiles[i+3],height:landFloorHeight(floor,Boolean(tiles[i+4]))});
 }
 const surfaces=[],surfaceItems=[],surfaceOrigins=[],used=new Map();
 for(const [origin,r]of data.surfaces.entries()){
  if(activeItems&&!touchesEdit(r)){
   surfaces.push(r);surfaceItems.push(0);surfaceOrigins.push(origin);continue;
  }
  const flat=r.slice(5,9).every(v=>v===0),integer=r.slice(0,4).every(Number.isInteger);
  if(fixedSurface?.(r)||!integer||!flat&&(r[2]!==1||r[3]!==1)){surfaces.push(r);surfaceItems.push(0);surfaceOrigins.push(origin);continue;}
  const groups=new Map();
  for(let y=r[1];y<r[1]+r[3];y++){let run;
   for(let x=r[0];x<r[0]+r[2];x++){
    const at=x+':'+y+':'+r[9],candidates=sources.get(at)?.filter(s=>Math.abs(s.height-r[4])<1e-6)??[],key=at+':'+r[4],count=used.get(key)??0,sourceItem=candidates[count]?.id??0,item=!activeItems||activeItems.has(sourceItem)?sourceItem:0;used.set(key,count+1);
    if(run&&run.item===item)run.r[2]++;else{run={item,r:[x,y,1,1,...r.slice(4)]};const key=x+':'+item;if(!groups.has(key))groups.set(key,[]);groups.get(key).push(run);}
   }
  }
  // Join equal horizontal runs; differing item IDs remain independently editable.
  for(const runs of groups.values()){let previous;for(const run of runs){if(previous&&previous.item===run.item&&previous.r[0]===run.r[0]&&previous.r[2]===run.r[2]&&previous.r[1]+previous.r[3]===run.r[1])previous.r[3]++;else{previous=run;surfaces.push(run.r);surfaceItems.push(run.item);surfaceOrigins.push(origin);}}}
 }
 return {...data,surfaces,surfaceItems,surfaceOrigins};
}
