import {LAND_VERTICAL_LAYOUT,landFloorHeight,surfaceHeight,floorAtHeight} from '../naval/src/land-surfaces.mjs';

const oldFloor=f=>1.205+(7-f)*1.75;
function* records(statement){let after='';for(;;){const rows=statement.all(after);if(!rows.length)return;for(const row of rows)yield row;after=rows.at(-1).id;}}
function remapPoint(point,land,stairs){
 if(!point||![point.x,point.y,point.z].every(Number.isFinite))return point;
 const data=land.geometry.query(point.x-.2,point.y-.2,point.x+.2,point.y+.2);if(data.missing)throw Error('Collision is unavailable for the vertical save migration.');
 const candidates=[];
 const add=(z,oldZ,floor)=>{
  const p={...point,z},support=land.support(p,{rise:.02,drop:.02});
  if(support&&land.clearance({...p,z:support.z}))candidates.push({point:{...p,z:support.z,floor:support.floor??floor},error:Math.abs(point.z-oldZ)});
 };
 for(const {r}of data.surfaces){
  if(point.x<r[0]||point.x>r[0]+r[2]||point.y<r[1]||point.y>r[1]+r[3])continue;
  const z=surfaceHeight(r,point.x,point.y),f=r[9],offset=z-r[4],roof=Math.abs(r[4]-landFloorHeight(f,true))<1e-6;
  const oldZ=stairs.has(JSON.stringify(r))?oldFloor(f)+(z-landFloorHeight(f))*1.75/LAND_VERTICAL_LAYOUT.storey:oldFloor(f)+(roof ? .09 : 0)+offset;
  add(z,oldZ,f);
 }
 for(const r of data.solids){
  if(point.x+.2<r[0]||point.x-.2>r[0]+r[2]||point.y+.2<r[1]||point.y-.2>r[1]+r[3])continue;
  const id=String(r[7]),match=/^terrain:(\d+):/.exec(id)??/^(?:prop:)?\d+:\d+:(\d+):/.exec(id),floor=match?Number(match[1]):floorAtHeight(r[5]);
  add(r[5],oldFloor(floor)+r[5]-landFloorHeight(floor),floor);
 }
 candidates.sort((a,b)=>a.error-b.error);if(candidates[0]?.error<1)return candidates[0].point;
 const floor=Number.isInteger(point.floor)?point.floor:Math.max(0,Math.min(15,Math.round(7-(point.z-1.205)/1.75)));
 return {...point,z:landFloorHeight(floor)+point.z-oldFloor(floor),floor};
}

/** One atomic, replay-safe coordinate migration; careers, items and ship-local supports are untouched. */
export function migrateVerticalLayout(store,land){
 const version=Number(store.db.prepare("SELECT value FROM world_metadata WHERE key='vertical-layout'").get()?.value??1);
 if(version===LAND_VERTICAL_LAYOUT.version)return false;if(version!==1)throw Error('Unsupported saved vertical layout.');
 return store.atomic(()=>{
  const stairs=new Set((land.geometry.index.stairs??[]).map(r=>JSON.stringify(r))),report={characters:0,corpses:0};
  const saveCharacter=store.db.prepare('UPDATE world_characters SET data=? WHERE id=?'),saveObject=store.db.prepare('UPDATE world_objects SET data=? WHERE id=?');
  for(const row of records(store.db.prepare('SELECT id,data FROM world_characters WHERE id>? ORDER BY id LIMIT 256'))){
   const c=JSON.parse(row.data);if(!c.position||c.support?.kind==='ship')continue;
   c.position=remapPoint(c.position,land,stairs);c.revision++;saveCharacter.run(JSON.stringify(c),row.id);report.characters++;
  }
  for(const row of records(store.db.prepare("SELECT id,data FROM world_objects WHERE kind='corpse' AND id>? ORDER BY id LIMIT 256"))){
   const c=JSON.parse(row.data);if(!c.position||row.id.startsWith('salvage:')||Math.abs(c.position.z)<1e-7)continue;
   c.position=remapPoint(c.position,land,stairs);saveObject.run(JSON.stringify(c),row.id);report.corpses++;
  }
  store.db.prepare("INSERT OR REPLACE INTO world_metadata(key,value) VALUES('vertical-layout',?)").run(String(LAND_VERTICAL_LAYOUT.version));return report;
 });
}
