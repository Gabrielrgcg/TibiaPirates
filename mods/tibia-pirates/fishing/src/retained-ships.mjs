import * as T from '../../naval/vendor/three/three.module.min.js';

/** Static instances stay ship-local; only a chunk's parent matrix changes while sailing. */
export class RetainedShips{
 constructor(scene,material,geometry,{chunkSize=Infinity}={}){this.scene=scene;this.material=material;this.geometry=geometry;this.chunkSize=chunkSize;this.ships=new Map();this.batches=new Map();this.builds=0;this.frame=0;this.uploadBytes=0;}
 begin(ids){this.frame++;this.uploadBytes=0;const alive=new Set(ids);for(const [id,ship]of this.ships)if(!alive.has(id)){for(const chunk of ship.chunks.values())this.release(chunk);this.ships.delete(id);}}
 reuse(id,root){const ship=this.ships.get(id);if(!ship)return false;ship.root=root;ship.reused=this.frame;return true;}
 retain(id,piece,revision,compile,root,owner){
  let ship=this.ships.get(id);if(!ship){ship={entries:new Map(),chunks:new Map()};this.ships.set(id,ship);}ship.root=root;
  const key=[piece.kind,piece.objectId??'',piece.x,piece.y,piece.z,piece.rotation??0].join(':');
  owner.pieceId=key;let entry=ship.entries.get(key);
  if(!entry||entry.revision!==revision){
   const records=compile();entry={revision,records,kinds:[...new Set(records.map(r=>r.kind))],owner,frame:this.frame};ship.entries.set(key,entry);
  }entry.frame=this.frame;Object.assign(entry.owner,owner);
  const cell=this.chunkSize===Infinity?'floor':`${Math.floor(piece.x/this.chunkSize)}:${Math.floor(piece.y/this.chunkSize)}`,group=`${piece.deck??0}:${cell}`;
  for(const kind of entry.kinds){
   const chunkKey=group+':'+kind;let chunk=ship.chunks.get(chunkKey);
   if(!chunk){chunk={key:id+':'+chunkKey,kind,entries:new Map()};ship.chunks.set(chunkKey,chunk);}
   if(chunk.entries.get(key)!==entry){chunk.entries.set(key,entry);chunk.dirty=true;}
  }
 }
 release(chunk){const batch=this.batches.get(chunk.key);if(batch){this.scene.remove(batch.mesh);batch.mesh.geometry.dispose();batch.mesh.dispose();this.batches.delete(chunk.key);}}
 end(){
  for(const [id,ship] of this.ships){
   if(ship.reused!==this.frame)for(const [key,entry]of ship.entries)if(entry.frame!==this.frame)ship.entries.delete(key);
   for(const [key,chunk]of ship.chunks){
    if(ship.reused!==this.frame)for(const [id,entry]of chunk.entries)if(entry.frame!==this.frame||ship.entries.get(id)!==entry){chunk.entries.delete(id);chunk.dirty=true;}
    if(!chunk.entries.size){this.release(chunk);ship.chunks.delete(key);continue;}
    if(chunk.dirty){
     this.release(chunk);const records=[];for(const entry of chunk.entries.values())for(const record of entry.records)if(record.kind===chunk.kind)records.push({...record,owner:entry.owner});
     const geometry=this.geometry(chunk.kind).clone(),mesh=new T.InstancedMesh(geometry,this.material,records.length),color=new T.Color();
     const flags=new T.InstancedBufferAttribute(new Float32Array(records.length).fill(1),1),seabed=new T.InstancedBufferAttribute(new Float32Array(records.length).fill(-1000),1);
     geometry.setAttribute('outlineFlag',flags);geometry.setAttribute('seabed',seabed);mesh.matrixAutoUpdate=false;mesh.instanceMatrix.setUsage(T.StaticDrawUsage);
     records.forEach((r,i)=>{mesh.setMatrixAt(i,r.matrix);mesh.setColorAt(i,color.setRGB((r.color&255)/255,(r.color>>>8&255)/255,(r.color>>>16&255)/255,T.SRGBColorSpace));});
     mesh.instanceMatrix.needsUpdate=true;if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true;mesh.computeBoundingBox();mesh.computeBoundingSphere();this.scene.add(mesh);
     this.batches.set(chunk.key,{kind:chunk.kind,mesh,capacity:records.length,owners:records.map(r=>r.owner),retained:true});chunk.dirty=false;this.builds++;this.uploadBytes+=records.length*21*4;
    }
    const mesh=this.batches.get(chunk.key).mesh;mesh.matrix.copy(ship.root);mesh.matrixWorldNeedsUpdate=true;
   }
   if(!ship.chunks.size)this.ships.delete(id);
  }
 }
 dispose(){for(const ship of this.ships.values())for(const chunk of ship.chunks.values())this.release(chunk);this.ships.clear();}
}
