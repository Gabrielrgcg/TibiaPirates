// Three's compileAsync polls currentProgram even after material.dispose() releases it.
// Streamed scenes retire materials while other programs are linking.
function compileResidentMaterials(renderer,scene,camera){
 const materials=renderer.compile(scene,camera);
 return new Promise((resolve,reject)=>{
  function poll(){
   try{
    for(const material of materials){
     const program=renderer.properties.get(material).currentProgram;
     if(!program||program.isReady())materials.delete(material);
    }
    if(materials.size)setTimeout(poll,10);
    else resolve();
   }catch(error){reject(error);}
  }
  poll();
 });
}
/** First draws must wait for the actual material/geometry variants, not just a warmup scene. */
export class ScenePrograms{
 constructor(renderer,prepareMaterial=()=>{}){this.renderer=renderer;this.prepareMaterial=prepareMaterial;this.prepared=new WeakMap();}
 ready(scene,camera,target){
  if(this.disposed)return false;if(this.error)throw this.error;if(this.pending)return false;
  const entries=this.entries(scene,target),missing=entries.filter(([m,key])=>this.prepared.get(m)?.get(key)!==m.version);
  this.missing=missing.map(([m,key])=>({type:m.type,version:m.version,prepared:this.prepared.get(m)?.get(key),key}));if(!missing.length){this.frameEntries=entries;return true;}
  const r=this.renderer,previous=r.getRenderTarget();let work;
  try{this.compilations=(this.compilations??0)+1;r.setRenderTarget(target);work=compileResidentMaterials(r,scene,camera);for(const entry of missing)entry[4]=entry[0].version;}finally{r.setRenderTarget(previous);}
  this.pending=Promise.resolve(work).then(()=>{this.pending=null;if(this.disposed)return;this.remember(missing);},error=>{this.pending=null;if(!this.disposed)this.error=error;});
  return false;
 }
 key(o,m,environment){return [environment,o.isInstancedMesh,o.isBatchedMesh,Boolean(o.instanceColor),o.isSkinnedMesh,Boolean(o.geometry?.morphAttributes?.position?.length),m.fog,m.vertexColors,m.side,m.transparent].join(':');}
 entries(scene,target,visit){
  const lights=[],objects=[];scene.traverseVisible(o=>{if(o.isLight)lights.push(o.type+':'+Boolean(o.castShadow));if(o.material)objects.push(o);});lights.sort();
  const environment=[scene.fog?.isFogExp2?'exp':Boolean(scene.fog),target?.texture?.colorSpace??'',lights.join(',')].join('|'),entries=[],seen=new Map();
  for(const o of objects)for(const m of Array.isArray(o.material)?o.material:[o.material]){const key=this.key(o,m,environment);visit?.(o,m,key);let variants=seen.get(m);if(!variants)seen.set(m,variants=new Set());if(variants.has(key))continue;variants.add(key);this.prepareMaterial(m,o);entries.push([m,key,o,environment,m.version]);}return entries;
 }
 drawPrepared(scene,target,draw){
  const hidden=new Set(),entries=this.entries(scene,target,(object,material,key)=>{
   if(this.prepared.get(material)?.get(key)!==material.version)hidden.add(object);
  });
  const ready=entries.filter(([m,key])=>this.prepared.get(m)?.get(key)===m.version);
  if(!ready.length)return false;
  for(const object of hidden)object.visible=false;
  try{draw();for(const entry of ready)entry[4]=entry[0].version;this.remember(ready);}
  finally{for(const object of hidden)object.visible=true;}
  return true;
 }
 remember(entries){for(const [m,key,,,version]of entries){let keys=this.prepared.get(m);if(!keys)this.prepared.set(m,keys=new Map());keys.set(key,version);}}
 // Three increments material.version internally for each double-sided transparent pass.
 rendered(scene,target){if(!this.disposed){const entries=this.frameEntries??this.entries(scene,target);for(const e of entries)e[4]=e[0].version;this.remember(entries);this.frameEntries=null;}}
 dispose(){this.disposed=true;this.frameEntries=null;this.prepared=new WeakMap();}
}
