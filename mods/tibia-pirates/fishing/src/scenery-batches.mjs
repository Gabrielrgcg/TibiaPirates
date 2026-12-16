import * as THREE from '../../naval/vendor/three/three.module.min.js';

/** Static scenery shares one multi-draw mesh per texture page; source geometry is copied once per model. */
export class SceneryBatches{
 constructor(scene,{byteBudget=8*1048576}={}){this.scene=scene;this.byteBudget=byteBudget;this.pages=new Map();this.builds=this.updates=this.resizes=0;}
 used(mesh){return [...mesh.userData.models.values()].reduce((n,g)=>({vertices:n.vertices+g.vertices,indices:n.indices+g.indices}),{vertices:0,indices:0});}
 capacity(vertices,indices,stride,old){
  let available=this.byteBudget-this.bytes+(old?Object.values(old.geometry.attributes).reduce((n,a)=>n+a.array.byteLength,0)+old.geometry.index.array.byteLength:0);
  if(vertices*stride+indices*4>available){for(const mesh of this.pages.values())if(mesh!==old){const used=this.used(mesh);mesh.setGeometrySize(used.vertices,used.indices);this.resizes++;}available=this.byteBudget-this.bytes+(old?Object.values(old.geometry.attributes).reduce((n,a)=>n+a.array.byteLength,0)+old.geometry.index.array.byteLength:0);}
  if(vertices*stride+indices*4>available)return null;
  const v=Math.ceil(vertices*1.25/64)*64,i=Math.ceil(indices*1.25/96)*96;return v*stride+i*4<=available?[v,i]:[vertices,indices];
 }
 placements(groups){const entries=new Map();for(const g of groups)for(const p of g.items)entries.set([g.model,p.x,p.y,p.z].join(':'),{model:g.model,p});return entries;}
 *syncJob(mesh,groups,{add=false}={}){
  const desired=this.placements(groups),instances=mesh.userData.instances,matrix=new THREE.Matrix4(),box=new THREE.Box3();
  for(const [key,id]of instances){yield;if(!desired.has(key)){mesh.deleteInstance(id);mesh.userData.drawBounds.delete(id);instances.delete(key);}}
  if(add){
   if(desired.size>mesh.maxInstanceCount)mesh.setInstanceCount(Math.ceil(desired.size/64)*64);
   for(const [key,{model,p}]of desired){yield;if(!instances.has(key)){const geometryId=mesh.userData.models.get(model).id,id=mesh.addInstance(geometryId);matrix.makeTranslation(p.x,p.y,p.z);mesh.setMatrixAt(id,matrix);instances.set(key,id);mesh.getBoundingBoxAt(geometryId,box);mesh.userData.drawBounds.set(id,[box.min.x+p.x,box.min.z+p.z,box.max.x+p.x,box.max.z+p.z,true,p.floor]);}}
  }
  mesh.userData.groups=new Map(groups.filter(g=>g.items.every(p=>instances.has([g.model,p.x,p.y,p.z].join(':')))).map(g=>[g.key,g.signature]));
  mesh.computeBoundingBox();mesh.computeBoundingSphere();this.cullEye=null;this.updates++;
 }
 cull(eye,radius,range){
  const first=range?.[0]??0,last=range?.[1]??15;
  if(this.cullEye?.x===eye.x&&this.cullEye.z===eye.z&&this.cullEye.radius===radius&&this.cullEye.first===first&&this.cullEye.last===last)return;
  this.cullEye={x:eye.x,z:eye.z,radius,first,last};
  for(const mesh of this.pages.values())for(const [id,b]of mesh.userData.drawBounds){const dx=Math.max(b[0]-eye.x,0,eye.x-b[2]),dz=Math.max(b[1]-eye.z,0,eye.z-b[3]),visible=dx*dx+dz*dz<radius*radius&&(b[5]==null||b[5]>=first&&b[5]<=last);if(visible!==b[4]){mesh.setVisibleAt(id,visible);b[4]=visible;}}
 }
 update(entries){for(const _ of this.prepare(entries)){} }
 *prepare(entries){
  const pages=new Map();for(const e of entries){const page=e.flat?e.page+':flat':e.billboard?e.page+':plant':e.page;if(!pages.has(page))pages.set(page,[]);pages.get(page).push(e);}
  for(const [page,mesh]of this.pages)if(!pages.has(page))this.remove(page,mesh);
  let built=0;this.pending=false;
  for(const [page,groups]of pages){
   yield;
   const signature=groups.map(g=>g.key+'='+g.signature).sort().join('|'),old=this.pages.get(page);
   if(old?.userData.signature===signature)continue;
   const models=new Map(groups.map(g=>[g.model,g.geometry]));
   if(old&&old.material===groups[0].material&&[...models.keys()].some(id=>old.userData.models.has(id))){
    yield* this.syncJob(old,groups);
    let removed=false;for(const [id,entry]of old.userData.models)if(!models.has(id)){old.deleteGeometry(entry.id);old.userData.models.delete(id);removed=true;}
    if(removed){
     old.optimize();
     // Three r180 records moved ranges without incrementing their upload versions.
     for(const attribute of Object.values(old.geometry.attributes))if(attribute.updateRanges.length)attribute.needsUpdate=true;
     if(old.geometry.index.updateRanges.length)old.geometry.index.needsUpdate=true;
    }
    const vertices=[...models.values()].reduce((n,g)=>n+g.attributes.position.count,0),indices=[...models.values()].reduce((n,g)=>n+g.index.count,0),stride=Object.values(groups[0].geometry.attributes).reduce((n,a)=>n+a.itemSize*a.array.BYTES_PER_ELEMENT,0);
    if(vertices>old.geometry.attributes.position.count||indices>old.geometry.index.count){const capacity=this.capacity(vertices,indices,stride,old);if(!capacity){this.pending=true;continue;}old.setGeometrySize(...capacity);this.resizes++;}
    for(const [id,g]of models){yield;if(!old.userData.models.has(id))old.userData.models.set(id,{id:old.addGeometry(g),vertices:g.attributes.position.count,indices:g.index.count});}
    yield* this.syncJob(old,groups,{add:true});old.userData.signature=signature;continue;
   }
   // Retire invalid placements immediately, retaining common instances until the replacement is ready.
   if(old)yield* this.syncJob(old,groups);
   if(built++>=1){this.pending=true;continue;}
   const instances=this.placements(groups).size;
   const vertices=[...models.values()].reduce((n,g)=>n+g.attributes.position.count,0),indices=[...models.values()].reduce((n,g)=>n+g.index.count,0);
   const stride=Object.values(groups[0].geometry.attributes).reduce((n,a)=>n+a.itemSize*a.array.BYTES_PER_ELEMENT,0),capacity=this.capacity(vertices,indices,stride,old);if(!capacity){this.pending=true;continue;}
   const mesh=new THREE.BatchedMesh(Math.ceil(instances/64)*64,...capacity,groups[0].material),ids=new Map();
   try{
    for(const [model,geometry]of models){yield;ids.set(model,{id:mesh.addGeometry(geometry),vertices:geometry.attributes.position.count,indices:geometry.index.count});}
    mesh.userData={signature,groups:new Map(),models:ids,instances:new Map(),drawBounds:new Map(),owner:{type:'terrain',islandId:'world-scenery'}};yield* this.syncJob(mesh,groups,{add:true});
    this.scene.add(mesh);this.pages.set(page,mesh);if(old){old.removeFromParent();old.dispose();}this.builds++;
   }finally{if(this.pages.get(page)!==mesh)mesh.dispose();}
  }
 }
 has(key,signature){for(const mesh of this.pages.values())if(mesh.userData.groups.get(key)===signature)return true;return false;}
 get chunks(){return [...this.pages.values()];}
 get bytes(){return this.chunks.reduce((n,m)=>n+Object.values(m.geometry.attributes).reduce((b,a)=>b+a.array.byteLength,0)+m.geometry.index.array.byteLength,0);}
 remove(page,mesh){mesh.removeFromParent();mesh.dispose();this.pages.delete(page);}
 dispose(){for(const [page,mesh]of this.pages)this.remove(page,mesh);}
}
