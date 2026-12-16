const indexes=new WeakMap(),cellSize=16;
const radius=body=>Math.max(body.radius??0,body.geometry?.radius??0);

/** Fixed poses belong to a terrain revision. Floating bodies are refreshed before queries. */
class TerrainIndex{
 constructor(terrain){
  this.source=terrain;this.length=terrain.length;this.revision=terrain.revision;this.cells=new Map();this.records=new Map();this.fixed=[];this.moving=[];this.maxRadius=0;
  this.stats={builds:1,movingUpdates:0,queries:0,candidates:0,gridBuilds:0};
  terrain.forEach((body,order)=>{const record={body,order,x:body.x,y:body.y,radius:radius(body)};this.records.set(body,record);(body.fixed?this.fixed:this.moving).push(body);this.maxRadius=Math.max(this.maxRadius,record.radius);this.place(record);});
 }
 place(record){
  const x=Math.floor(record.x/cellSize),y=Math.floor(record.y/cellSize),key=x+':'+y;
  if(record.key===key)return;
  if(record.key!==undefined){const bucket=this.cells.get(record.key);bucket.delete(record);if(!bucket.size)this.cells.delete(record.key);}
  let bucket=this.cells.get(key);if(!bucket){bucket=new Set();this.cells.set(key,bucket);}bucket.add(record);Object.assign(record,{key,cellX:x,cellY:y});
 }
 update(body){
  const record=this.records.get(body);if(!record)return;
  const x=body.x,y=body.y,r=radius(body);
  if(x===record.x&&y===record.y&&r===record.radius)return;
  Object.assign(record,{x,y,radius:r});this.maxRadius=Math.max(this.maxRadius,r);this.stats.movingUpdates++;this.place(record);
 }
 sync(){for(const body of this.moving)this.update(body);return this;}
 beginCollision(){
  // Each solver call previously started with authored order; separation then appends
  // bodies entering another cell. Restore only cells that contain floating bodies.
  const keys=new Set(this.moving.map(body=>this.records.get(body).key));
  for(const key of keys)this.cells.set(key,new Set([...this.cells.get(key)].sort((a,b)=>a.order-b.order)));
 }
 box(left,bottom,right,top){
  this.stats.queries++;const found=[];
  const minX=Math.floor(left/cellSize),maxX=Math.floor(right/cellSize),minY=Math.floor(bottom/cellSize),maxY=Math.floor(top/cellSize);
  if((maxX-minX+1)*(maxY-minY+1)>this.cells.size*2){
   const occupied=[];
   for(const bucket of this.cells.values()){const {cellX:x,cellY:y}=bucket.values().next().value;if(x>=minX&&x<=maxX&&y>=minY&&y<=maxY)occupied.push({x,y,bucket});}
   occupied.sort((a,b)=>a.x-b.x||a.y-b.y);for(const {bucket}of occupied)for(const record of bucket)found.push(record);
  }else for(let x=minX;x<=maxX;x++)for(let y=minY;y<=maxY;y++)for(const record of this.cells.get(x+':'+y)??[])found.push(record);
  this.stats.candidates+=found.length;return found;
 }
 circle(body,r){
  const reach=r+this.maxRadius;
  // Keep the full cell query: an earlier contact can move the caller into a later one.
  return this.box(body.x-reach,body.y-reach,body.x+reach,body.y+reach).map(o=>o.body);
 }
 segment(a,b,padding){
  const reach=padding+this.maxRadius,dx=b.x-a.x,dy=b.y-a.y,length=dx*dx+dy*dy;
  return this.box(Math.min(a.x,b.x)-reach,Math.min(a.y,b.y)-reach,Math.max(a.x,b.x)+reach,Math.max(a.y,b.y)+reach).filter(o=>{
   const t=length?Math.max(0,Math.min(1,((o.x-a.x)*dx+(o.y-a.y)*dy)/length)):0;
   return Math.hypot(o.x-a.x-dx*t,o.y-a.y-dy*t)<=o.radius+padding;
  }).map(o=>o.body);
 }
}
function retained(terrain){let index=indexes.get(terrain);if(!index||index.length!==terrain.length||index.revision!==terrain.revision){index=new TerrainIndex(terrain);indexes.set(terrain,index);}return index;}
export const terrainIndex=terrain=>retained(terrain).sync();
export const movingTerrain=terrain=>retained(terrain).moving;
/** Editors replacing/repositioning fixed obstacles must invalidate their retained metadata. */
export const invalidateTerrain=terrain=>indexes.delete(terrain);
export const terrainIndexStats=terrain=>({...retained(terrain).stats});
