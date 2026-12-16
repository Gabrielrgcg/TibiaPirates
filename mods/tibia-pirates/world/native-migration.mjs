import {authoredTerrainHeight,LAND_BODY,surfaceContains,surfaceHeight,landFloorHeight} from '../naval/src/land-surfaces.mjs';
const logical=entry=>{const {elevation,sceneryKey,draws,...data}=entry;return JSON.stringify(data,(_key,value)=>value&&typeof value==='object'&&!Array.isArray(value)?Object.fromEntries(Object.entries(value).sort(([a],[b])=>a.localeCompare(b))):value);};

function unbakedAnchor(prior,entry,land,runtimeLand,surfaces){
 const revision=land.geometry.index?.revision;
 if(!runtimeLand||typeof revision!=='string'||!/^[a-f0-9]{64}$/.test(revision)||runtimeLand.geometry.index?.revision!==revision||Math.abs(entry.point.z-prior.point.z)>LAND_BODY.step+1e-7)return false;
 const flat=surfaces.filter(s=>!s.shore&&!s.r.triangle&&s.r.slice(5,9).every(n=>n===s.r[5]));
 if(!flat.length||Math.abs(Math.max(...flat.map(s=>surfaceHeight(s.r,entry.point.x,entry.point.y)))-entry.point.z)>1e-7)return false;
 const p={...entry.point,z:landFloorHeight(entry.source.floor)},raw=land.floorPoint(p,entry.source.floor),live=runtimeLand.floorPoint(p,entry.source.floor);
 return Math.abs(raw.z-entry.point.z)<=1e-7&&Math.abs(live.z-prior.point.z)<=1e-7;
}

// Prove both heights against the same authored solid before accepting a lower cap.
function supportingCaps(land,entry){
 const p=entry.point,floor=entry.source.floor,base=landFloorHeight(floor);
 if(p.z<=base||Math.abs(land.floorPoint({...p,z:base},floor).z-p.z)>1e-7)return [];
 return land.geometry.query(p.x,p.y,p.x,p.y).solids.filter(r=>
  Math.abs(r[5]-p.z)<=1e-7&&authoredTerrainHeight([r],land.geometry.authoredModels,p,floor,base)>base
 ).map(r=>r[7]);
}

/** Explicit geometry rebind; preserve every saved gameplay row and verify the new geometry. */
export function migrateNativeGeometry(db,before,after,land,{runtimeLand,previousLand}={}){
 if(before?.version!==1||after?.version!==1||!Array.isArray(before.items)||!Array.isArray(after.items)||!before.sourceSha256||before.sourceSha256!==after.sourceSha256||!before.renderRevision||before.renderRevision!==after.renderRevision)throw Error('Native source or raster changed.');
 const canonical=value=>JSON.stringify(value,(_key,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b))):v),old=new Map(before.items.map(e=>[e.id,e]));let heights=0,bounds=0,unbaked=0;
 const normalized=after.items.map(entry=>{
  const prior=old.get(entry.id);if(!prior)throw Error('Native item identity changed.');
  const normalized={...entry,point:{...entry.point,z:prior.point.z},bounds:prior.bounds};if(canonical(normalized)!==canonical(prior))throw Error('Native contents, identity or rendering changed: '+entry.id);
  if(entry.point.z!==prior.point.z){
   const p=entry.point,surfaces=land.geometry.query(p.x,p.y,p.x,p.y).surfaces.filter(s=>s.r[9]===entry.source.floor&&surfaceContains(s.r,p.x,p.y)),banks=surfaces.filter(s=>s.shore);
   const bank=banks.length&&Math.abs(Math.max(...banks.map(s=>surfaceHeight(s.r,p.x,p.y)))-p.z)<=1e-7,cap=authoredTerrainHeight(land.geometry.query(p.x,p.y,p.x,p.y,prior.point.z,prior.point.z+LAND_BODY.step).solids,land.geometry.authoredModels,p,entry.source.floor,prior.point.z);
   if(!bank&&!(cap>prior.point.z&&Math.abs(cap-p.z)<=1e-7)){
    if(unbakedAnchor(prior,entry,land,runtimeLand,surfaces))unbaked++;
    else {
     const original=previousLand&&p.z<prior.point.z?supportingCaps(previousLand,prior):[];
     if(!original.length||!supportingCaps(land,entry).some(key=>original.includes(key)))throw Error('Unverified native bank or authored terrain height: '+entry.id);
    }
   }
   heights++;
  }
  if(canonical(entry.bounds)!==canonical(prior.bounds)){
   const p=entry.point,solids=land.geometry.query(p.x-2,p.y-2,p.x+2,p.y+2).solids.filter(r=>entry.solidIds.includes(r[7])),expected=solids.map(r=>[r[0]-p.x,r[1]-p.y,r[2],r[3],r[4]-p.z,r[5]-p.z]);
   if(entry.bounds.length!==expected.length||entry.bounds.some((r,i)=>r.length!==6||r.some((n,j)=>!Number.isFinite(n)||Math.abs(n-expected[i][j])>1e-7)))throw Error('Unverified native collision bounds: '+entry.id);bounds++;
  }
  return normalized;
 });
 return {...migrateNativeRenderMetadata(db,before,{...after,items:normalized}),heights,bounds,...(unbaked?{unbaked}:{})};
}

/** Explicit render-metadata migration; changed identities, contents or collision require a different migration. */
export function migrateNativeRenderMetadata(db,before,after){
 if(before?.version!==1||after?.version!==1||!Array.isArray(before.items)||!Array.isArray(after.items)||typeof after.revision!=='string')throw Error('Unsupported native overlay migration.');
 const old=new Map(before.items.map(e=>[e.id,e]));if(old.size!==before.items.length||after.items.length!==old.size)throw Error('Native item identities changed.');
 const seen=new Set();for(const entry of after.items){if(seen.has(entry.id)||!old.has(entry.id)||logical(old.get(entry.id))!==logical(entry))throw Error('Native item identity, contents or collision changed: '+entry.id);seen.add(entry.id);}
 db.exec('BEGIN IMMEDIATE');try{const marker=db.prepare("SELECT value FROM world_metadata WHERE key='native-items'").get()?.value;if(marker!==before.revision)throw Error('The saved overlay does not match the supplied old export.');db.prepare("UPDATE world_metadata SET value=? WHERE key='native-items'").run(after.revision);db.exec('COMMIT');}catch(error){db.exec('ROLLBACK');throw error;}
 return {from:before.revision,to:after.revision,instances:after.items.length};
}
