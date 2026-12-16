import {shoreHeight,shoreWaterHeight,shoreStandard} from './shore-banks.mjs';
import {boundaryOffset} from '../../fishing/src/world-boundary.mjs';
import {SEWER_GRATE,fixedHullRim,authoredTerrainSolid,LAND_BODY,landFloorHeight,floorAtHeight,authoredTerrainHeight,surfaceContains,surfaceHeight,LAND_WALL_BODY_HEIGHT} from './land-surfaces.mjs';
import {compileRegions,boundedNavigationPortals} from './land-regions.mjs';
import {sourceDoorState} from './land-doors.mjs';
import {StairCuts,stairOpensFloor} from './land-solids.mjs';
import {LandGeometry,LandWorld} from './land-world.mjs';
import {buildWorldLayout,layoutSurfaceOffsets,modelVolumes,worldModel,GROUND_HEIGHT,STOREY_HEIGHT} from '../../fishing/src/coast-world.mjs';

/** Compile native semantics and explicitly selected saved terrain bounds into server collision. */
export function compileLand(tiles,{catalog,items,definitions,doorPairs,modelBounds=new Map(),authoredModels=new Set(),origin,width,height,shoreProfile,onProgress=()=>{}}){
 const chunks=new Map(),stairs=[],landings=[],boundaries=[],passages=[],stairItems=new Set(),stairCarveItems=new Set(),openings=new Set(),stairFloors=new Map(),walkTiles=new Map();
 const position=t=>({x:origin.x+t.x-origin.sourceX,y:origin.y-(t.y-origin.sourceY)-1,z:GROUND_HEIGHT+(7-t.z)*STOREY_HEIGHT});
 const tileKey=(x,y,z)=>`${x}:${y}:${z}`,tileMap=new Map(tiles.map(t=>[tileKey(t.x,t.y,t.z),t]));
 const chunk=(x,y)=>{const key=Math.floor(x/32)+':'+Math.floor(y/32);let c=chunks.get(key);if(!c){c={surfaces:[],solids:[],doors:[],waters:[],banks:[]};chunks.set(key,c);}return c;};
 const add=(kind,r)=>{
  for(let x=Math.max(0,Math.floor(r[0]/32));x<=Math.min(Math.ceil(width/32)-1,Math.floor((r[0]+r[2]-1e-7)/32));x++)for(let y=Math.max(0,Math.floor(r[1]/32));y<=Math.min(Math.ceil(height/32)-1,Math.floor((r[1]+r[3]-1e-7)/32));y++)chunk(x*32,y*32)[kind].push(r);
 };
 const directions={north:[0,-1],south:[0,1],east:[1,0],west:[-1,0],southalt:[0,2],eastalt:[2,0]};
 for(const t of tiles)for(const item of t.items){
  const fc=definitions.get(item.id)?.floorchange,dir=directions[fc];if(!dir||t.z<1)continue;
  const dest=tileMap.get(tileKey(t.x+dir[0],t.y+dir[1],t.z-1));if(!dest)continue;
  const p=position(t),q=position(dest),dx=Math.sign(dir[0]),dy=-Math.sign(dir[1]);
  const name=definitions.get(item.id)?.name??catalog.get(item.id)?.name??'';
  const run=/stair|\bsteps?\b/i.test(name)?1:2;
  // The upper tile stays fully supported. Place the high edge flush with its near edge.
  const x=dx>0?q.x-run:dx<0?q.x+1:q.x,y=dy>0?q.y-run:dy<0?q.y+1:q.y;
  const corners=dx>0?[0,STOREY_HEIGHT,STOREY_HEIGHT,0]:dx<0?[STOREY_HEIGHT,0,0,STOREY_HEIGHT]:dy>0?[0,0,STOREY_HEIGHT,STOREY_HEIGHT]:[STOREY_HEIGHT,STOREY_HEIGHT,0,0];
  const r=[x,y,dx?run:1,dy?run:1,p.z,...corners,t.z],landing=[q.x,q.y,1,1,q.z,0,0,0,0,dest.z];
  for(let wx=Math.floor(r[0]);wx<Math.ceil(r[0]+r[2]);wx++)for(let wy=Math.floor(r[1]);wy<Math.ceil(r[1]+r[3]);wy++){const key=tileKey(origin.sourceX+wx-origin.x,origin.sourceY+origin.y-wy-1,t.z-1);if(!stairFloors.has(key))stairFloors.set(key,[]);stairFloors.get(key).push(r);}
  stairs.push(r);landings.push(landing);stairItems.add(item.id);openings.add(tileKey(dest.x,dest.y,dest.z));
 }
 const stairCuts=new StairCuts(stairs);
 const restricted=(t,i)=>Boolean(t.houseId)||Boolean(i.attrs?.some(a=>a.id===4||a.id===5));
 const sourceWalkable=t=>t&&t.items.some(i=>structureGround(i.id))&&!t.items.some(i=>items.blocks(i.id)&&!items.classes(i.id).some(c=>['ladder','rope-spot'].includes(c)));
 const grates=[],holes=new Set(),passageCandidates=new Map();
 for(const t of tiles){
  const p=position(t),covered=t.items.some(i=>i.id===SEWER_GRATE);
  if(covered)grates.push([p.x,p.y,t.z]);
  for(const item of t.items){
   const classes=items.classes(item.id),up=classes.includes('ladder')||classes.includes('rope-spot');
   const useDown=classes.includes('use-down'),down=definitions.get(item.id)?.floorchange==='down';
   if(!up&&(covered||!useDown&&!down))continue;
   let dest;const candidates=[];
   if(up&&t.z>0){
    for(const [dx,dy]of [[0,1],[0,-1],[1,0],[-1,0],[1,1],[-1,1],[-1,-1],[1,-1]]){
     const candidate=tileMap.get(tileKey(t.x+dx,t.y+dy,t.z-1));
     if(sourceWalkable(candidate))candidates.push(candidate);
    }
    dest=candidates[0];
   }else if(t.z<15)dest=tileMap.get(tileKey(t.x,t.y,t.z+1));
   if(!sourceWalkable(dest)){if(down||useDown)boundaries.push([p.x,p.y,p.z]);continue;}
   const locked=restricted(t,item)||Boolean(dest.houseId);
   if(!up&&!locked)holes.add(tileKey(t.x,t.y,t.z));
   const id=`passage:${p.x}:${p.y}:${t.z}`;
   if(passageCandidates.has(id))continue;
   const q=position(dest),kind=up?(classes.includes('ladder')?'ladder':'rope'):'descend';
   passages.push([id,p.x+.5,p.y+.5,p.z,t.z,q.x+.5,q.y+.5,q.z,dest.z,kind,locked?1:0]);
   passageCandidates.set(id,candidates.filter(c=>!c.houseId).map(c=>{const a=position(c);return [a.x+.5,a.y+.5,a.z,c.z];}));
  }
 }
 const layout=buildWorldLayout(tiles,catalog,{x:origin.sourceX,y:origin.sourceY},shoreProfile),surfaceOffsets=layoutSurfaceOffsets(layout,shoreProfile),handled=new Set(),bankCells=new Set(),mappedLandings=new Map();

 for(const r of layout){
  const p=position(r.tile),key=tileKey(r.tile.x,r.tile.y,r.z),kind=r.kind,id=`${p.x}:${p.y}:${r.z}:${r.id}`;
  handled.add(key+':'+r.id);if(r.shoreArt)continue;
  if(kind==='liquid'){if(!holes.has(key))add('waters',[p.x,p.y,1,1,r.height,r.z]);continue;}
  if(kind==='floor'||kind.includes('roof')){
   if(kind==='floor'&&openings.has(key))mappedLandings.set(key,[p.x,p.y,r.z]);
   if(openings.has(key)||holes.has(key)||(stairFloors.get(key)??[]).some(s=>stairOpensFloor(s,p.x,p.y,r.height,r.z)))continue;
   if(r.shore){const k=[p.x,p.y,r.z].join(':');if(!bankCells.has(k)){chunk(p.x,p.y).banks.push([p.x,p.y,r.z,r.shoreAnchor??r.id,r.shore,...(r.shoreNeighbours??[])]);bankCells.add(k);}continue;}
   const corners=r.corners??[0,0,0,0];add('surfaces',[p.x,p.y,1,1,r.height,corners[3],corners[2],corners[1],corners[0],r.z]);continue;
  }
  p.z=r.height;
  const door=kind==='door'||kind==='open-door',state=sourceDoorState(r.tile,r.item,{...items,name:id=>definitions.get(id)?.name??catalog.get(id)?.name},doorPairs),restricted=state.restricted;
  const doorId=`door:${p.x}:${p.y}:${r.z}`;
  const [dx,dy]=boundaryOffset(r.boundary);
  if(door)chunk(p.x,p.y).doors.push([doorId,p.x+.5+dx,p.y+.5-dy,p.z,r.mask===5?1:0,restricted?1:0,(doorPairs?state.open:kind==='open-door'&&!restricted)?1:0,r.id]);
  const saved=kind==='solid-ground'&&authoredModels.has(r.id)?modelBounds.get(r.id):null;
  const prisms=saved?[[saved[0],saved[2],saved[3],saved[5],saved[1],saved[4]]]:modelVolumes(door?20+(r.mask===5?1:0):worldModel(r),kind==='solid-ground'?r.corners[0]:r.wallHeight,r.boundary);
  for(const [a,b,c,d,z,top]of prisms)for(const box of stairCuts.clip([p.x+a,p.y+1-d,c-a,d-b,p.z+z,p.z+top,0,kind==='solid-ground'?`terrain:${r.z}:${r.id}`:id]))add('solids',box);
  // The stateful panel is separate from jambs and lintel, even for a source-open door.
  if(door)add('solids',r.mask===5?[p.x+.46+dx,p.y+.2-dy,.08,.6,p.z,p.z+LAND_WALL_BODY_HEIGHT*.85,1,doorId]:[p.x+.2+dx,p.y+.46-dy,.6,.08,p.z,p.z+LAND_WALL_BODY_HEIGHT*.85,1,doorId]);
 }
 // Saved caps can sit slightly above an upper native floor. Props share that support height.
 if(authoredModels.size){const caps=new Map();for(const c of chunks.values())for(const r of c.solids)if(authoredTerrainSolid(r,authoredModels)){const floor=floorAtHeight(r[5]);for(let x=Math.ceil(r[0]-.5);x<=Math.floor(r[0]+r[2]-.5);x++)for(let y=Math.ceil(r[1]-.5);y<=Math.floor(r[1]+r[3]-.5);y++){const key=tileKey(x,y,floor);caps.set(key,Math.max(caps.get(key)??-Infinity,r[5]));}}
  for(const c of chunks.values())for(const r of c.surfaces)for(let x=Math.floor(r[0]);x<Math.ceil(r[0]+r[2]);x++)for(let y=Math.floor(r[1]);y<Math.ceil(r[1]+r[3]);y++){const top=caps.get(tileKey(x,y,r[9]));if(top===undefined)continue;const height=surfaceHeight(r,x+.5,y+.5);if(top>height&&top<=height+LAND_BODY.step+1e-6)surfaceOffsets.set(tileKey(x-origin.x,origin.y-y-1,r[9]),top-landFloorHeight(r[9]));}
 }
 for(const t of tiles){const p=position(t);p.z+=surfaceOffsets.get(tileKey(t.x-origin.sourceX,t.y-origin.sourceY,t.z))??0;for(const item of t.items){
  if(handled.has(tileKey(t.x,t.y,t.z)+':'+item.id)||stairItems.has(item.id)||!items.blocks(item.id)||items.floorChangeDir(item.id)||items.classes(item.id).some(c=>c==='ladder'||c==='use-down'))continue;
  const name=definitions.get(item.id)?.name??catalog.get(item.id)?.name??'';if(/\b(door|wall|window|roof)\b/.test(name))continue;
  if(/^(shallow water|water|sea|ocean)$/.test(name))continue;
  const tree=/tree|palm|cactus|\b(fir|pine|willow|maple|beech|oak|birch|poplar|cherry|juniper|cypress|cedar)\b/.test(name),foliage=tree||/\b(bush|plant|grass|fern|flower|mud whip|mushroom)\b/.test(name),thin=/sign|pole|lamp|torch/.test(name),size=tree?.32:foliage?.5:thin?.14:.8,top=foliage?tree?1.5:.8:/bed|bench|table|chest|crate|barrel|stone|rock/.test(name)?.75:1.5;
  const rim=fixedHullRim(item.id,t.z),base=rim?landFloorHeight(t.z):p.z;
  const bounds=modelBounds.get(item.id),solid=bounds&&!foliage&&!thin?[p.x+bounds[0],p.y+1-bounds[5],bounds[3]-bounds[0],bounds[5]-bounds[2],base+Math.max(0,bounds[1]),base+Math.max(.02,bounds[4]),0,`prop:${p.x}:${p.y}:${t.z}:${item.id}`]:[p.x+(1-size)/2,p.y+(1-size)/2,size,size,base,base+(bounds?Math.max(.02,Math.min(foliage?top:Infinity,bounds[4])):top),0,`prop:${p.x}:${p.y}:${t.z}:${item.id}`];stairCarveItems.add(item.id);
  if(!rim&&bankCells.has([p.x,p.y,t.z].join(':')))solid[6]=2;
  for(const box of stairCuts.clip(solid))add('solids',box);
 }}
 for(const r of stairs)add('surfaces',r);
 const landingSurfaces=new Set(new Map(landings.map(r=>[r.join(':'),r])).values());
 for(const r of landingSurfaces)add('surfaces',r);
 for(const t of tiles){
  if(!t.items.some(i=>structureGround(i.id))||t.items.some(i=>items.blocks(i.id)&&!items.classes(i.id).some(c=>c.startsWith('door'))&&!items.floorChangeDir(i.id)))continue;
  const p=position(t);walkTiles.set(tileKey(p.x,p.y,t.z),{...p,floor:t.z});
 }
 function structureGround(id){return Boolean((catalog.get(id)?.flags??0)&3)&&! /^(shallow water|water|sea|ocean|lava)$/.test(catalog.get(id)?.name??'');}
 // Coalesce tile terrain in each sector; walls, doors, props and ramp cuts retain their shapes.
 for(const c of chunks.values()){
  for(const name of ['surfaces','waters','solids']){const rows=new Map(),other=[];for(const r of c[name]){if(r[2]!==1||r[3]!==1||name==='surfaces'&&(landingSurfaces.has(r)||r.slice(5,9).some(Boolean))||name==='solids'&&!r[7].startsWith('terrain:')){other.push(r);continue;}const key=JSON.stringify([r[1],...r.slice(4)]);if(!rows.has(key))rows.set(key,[]);rows.get(key).push(r);}
   const horizontal=[];for(const row of rows.values()){row.sort((a,b)=>a[0]-b[0]);let run;for(const r of row){if(run&&run[0]+run[2]===r[0])run[2]++;else{run=[...r];horizontal.push(run);}}}
   const columns=new Map();for(const r of horizontal){const key=JSON.stringify([r[0],r[2],...r.slice(4)]);if(!columns.has(key))columns.set(key,[]);columns.get(key).push(r);}for(const col of columns.values()){col.sort((a,b)=>a[1]-b[1]);let run;for(const r of col){if(run&&run[1]+run[3]===r[1])run[3]++;else{run=r;other.push(run);}}}c[name]=other;
  }
 }
 const geometry=new LandGeometry({version:1,authoredModels:[...authoredModels],shoreline:shoreStandard(shoreProfile),revision:'0'.repeat(64),size:32,width,height,stairs,landings,chunks:[...chunks.keys()].map((key,i)=>[...key.split(':').map(Number),i,1])},{readChunk:([x,y])=>chunks.get(x+':'+y)}),world=new LandWorld(geometry),blockedPassages=[];
 for(const data of chunks.values())for(const d of data.doors)if(!d[5])world.doors.set(d[0],true);
 walkTiles.clear();for(const chunk of chunks.values())for(const r of chunk.surfaces)for(let x=Math.floor(r[0]);x<Math.ceil(r[0]+r[2]);x++)for(let y=Math.floor(r[1]);y<Math.ceil(r[1]+r[3]);y++){const key=tileKey(x,y,r[9]),z=surfaceHeight(r,x+.5,y+.5),prior=walkTiles.get(key);if(!prior||z>prior.z)walkTiles.set(key,{x,y,z,floor:r[9]});}
 onProgress('Indexing '+walkTiles.size+' walkable source tiles');
 for(const c of chunks.values())for(const [x,y,floor,id,mask]of c.banks){const z=shoreHeight(mask,floor,.5,.5,shoreProfile);if(z>shoreWaterHeight(floor,shoreProfile)+.02)walkTiles.set(tileKey(x,y,floor),{x,y,z,floor});}
 const navigation=compileRegions(walkTiles,world,(p,floor)=>{const data=geometry.query(p.x,p.y,p.x,p.y,p.z-.1,p.z+STOREY_HEIGHT),surfaces=data.surfaces.filter(s=>s.r[9]===floor&&surfaceContains(s.r,p.x,p.y));return surfaces.length?authoredTerrainHeight(data.solids,authoredModels,p,floor,Math.max(...surfaces.map(s=>surfaceHeight(s.r,p.x,p.y)))):null;},onProgress);
 const portalGroups=new Map(),node=p=>navigation.node({x:p.x+.5,y:p.y+.5},p.floor);
 const portal=(a,b,verified=false)=>{const from=node(a),to=node(b);if(from===to||from.endsWith(':0')||to.endsWith(':0'))return;const pa={x:a.x+.5,y:a.y+.5,z:a.z},pb={x:b.x+.5,y:b.y+.5,z:b.z};if((!verified&&(!world.clearance(pa)||!world.clearance(pb)))||!navigation.adjacent(pa,pb))return;const key=[from,to].sort().join('|');let group=portalGroups.get(key);if(!group){group=[];portalGroups.set(key,group);}if(group.length<8&&(!group.length||Math.hypot(group.at(-1)[2]-a.x,group.at(-1)[3]-a.y)>=3))group.push([from,to,a.x+.5,a.y+.5,a.z,b.x+.5,b.y+.5,b.z]);};
 for(const p of navigation.points.values()){const a={x:p.x-.5,y:p.y-.5,z:p.z,floor:p.floor};for(const [dx,dy]of [[1,0],[0,1]]){const q=navigation.points.get(tileKey(Math.floor(p.x)+dx,Math.floor(p.y)+dy,p.floor));if(q)portal(a,{x:q.x-.5,y:q.y-.5,z:q.z,floor:q.floor},true);}}
 for(const [i,r]of stairs.entries()){
  const east=r[6]>r[5],west=r[5]>r[6],north=r[8]>r[5],sx=east?r[0]-1:west?r[0]+r[2]:r[0],sy=north?r[1]-1:r[8]<r[5]?r[1]+r[3]:r[1];
  const landing=landings[i];for(const fx of [.5,.1,.9])for(const fy of [.5,.1,.9]){const q={x:landing[0]+landing[2]*fx,y:landing[1]+landing[3]*fy,z:landing[4]};if(!world.clearance(q))continue;portal({x:sx,y:sy,z:r[4],floor:r[9]},{x:q.x-.5,y:q.y-.5,z:q.z,floor:r[9]-1});}
 }
 const portals=boundedNavigationPortals(portalGroups);onProgress('Navigation portals: '+[...portalGroups.values()].reduce((n,r)=>n+r.length,0)+' candidates, '+portals.length+' retained across '+portalGroups.size+' connections');
 onProgress('Connected navigation regions: '+navigation.regions.length+' sectors/floors');
 for(const r of passages){const source=world.support({x:r[1],y:r[2],z:r[3]},{rise:1,drop:1});if(source?.floor===r[4])r[3]=source.z;let landing=world.passageLanding(r);if(landing){r.splice(5,3,landing.point.x,landing.point.y,landing.point.z);continue;}if(r[10])continue;let valid=false;for(const candidate of passageCandidates.get(r[0])??[]){const trial=[...r];trial.splice(5,4,...candidate);landing=world.passageLanding(trial);if(landing){r.splice(5,4,landing.point.x,landing.point.y,landing.point.z,candidate[3]);valid=true;break;}}if(!valid)blockedPassages.push(r[0]);}geometry.clear();
 const sceneryHeights=[...surfaceOffsets].map(([key,offset])=>{const [x,y,floor]=key.split(':').map(Number);return [origin.x+x,origin.y-y-1,floor,Math.round(offset*1000)];});
 return {chunks,sceneryHeights,regions:navigation.regions,stairs,landings,boundaries,passages,blockedPassages,grates,mappedLandings:[...mappedLandings.values()],holes:[...holes].map(key=>{const [x,y,z]=key.split(':').map(Number),p=position({x,y,z});return [p.x,p.y,z];}),portals,stairItems:[...stairItems].sort((a,b)=>a-b),stairCarveItems:[...stairCarveItems].sort((a,b)=>a-b)};
}
