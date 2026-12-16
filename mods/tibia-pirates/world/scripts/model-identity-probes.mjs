import assert from 'node:assert/strict';

export async function verifyModelIdentity({browser,app,character,wait,pause}){
 await wait('!qa.renderer.perspective.programs.pending');
 const savedCamera=await browser.evaluate('qa.renderer.cameraController.settings()');
 const actors=await browser.evaluate(`(async()=>{
  const T=await import('/pirates/modules/naval/vendor/three/three.module.min.js'),{NativeAtlas}=await import('/pirates/modules/naval/src/native-atlas.mjs');
  const painter=qa.renderer.outfitPainter,renderer=qa.renderer.perspective.renderer;await painter.library.prepare('cutthroat');if(qa.renderer.perspective.programs.pending)await qa.renderer.perspective.programs.pending;
  const atlas=new NativeAtlas(painter.raster.size),camera=new T.PerspectiveCamera(70,1,.025,45);camera.position.set(0,2,4);camera.lookAt(0,0,0);camera.updateMatrixWorld();
  const a={id:'identity-a',heroId:'corsair',facing:0},b={id:'identity-b',heroId:'cutthroat',facing:0},captures=[],allocations=[];
  try{for(const actor of [a,b,a]){atlas.begin([actor.id]);const region=atlas.region(actor.id);allocations.push(region.allocation);if(!painter.perspectiveTile(actor,0,camera,{x:0,y:0,z:0},512,512,()=>({renderer,target:atlas.target,region})))throw Error('Actor identity capture unavailable');const rgba=new Uint8Array(painter.raster.size**2*4);renderer.readRenderTargetPixels(atlas.target,0,0,painter.raster.size,painter.raster.size,rgba);captures.push(rgba);}const difference=(a,b)=>a.reduce((n,v,i)=>n+Number(v!==b[i]),0);return {differentActors:difference(captures[0],captures[1]),returningActor:difference(captures[0],captures[2]),allocations};}finally{painter.release(a.id);painter.release(b.id);atlas.dispose();}
 })()`);
 assert(actors.differentActors>100);assert.equal(actors.returningActor,0,'reused image slot must show its returning actor');

 const world=app.world.world,actor=world.crew.find(a=>a.id===character.id),home={...world.point(actor)},revision=world.land.geometry.index.revision;
 const offsets=[0,.25,-.25,.5,-.5,.75,-.75,1,-1,1.5,-1.5,2,-2],point=offsets.flatMap(dx=>offsets.map(dy=>world.land.floorPoint({x:199.5+dx,y:355.5+dy,z:1.205},7))).find(p=>world.land.support(p)?.floor===7&&world.land.clearance(p));assert(point,'screenshot area needs a clear ground fixture');
 world.place(actor,point);await wait('Math.abs(qa.renderer.state.crew.find(a=>a.id===qa.renderer.selected).worldPosition.x-'+point.x+')<.1');
 await browser.evaluate('qa.renderer.cameraController.yaw=-55*Math.PI/180;qa.renderer.cameraController.distance=12;qa.renderer.cameraController.pitches.third=.8;true');
 await wait('qa.renderer.perspective.coast.world.readyNear(qa.renderer.perspective.eye)&&!qa.renderer.perspective.coast.world.scenery.work&&!qa.renderer.perspective.programs.pending');await pause(500);
 const scenery=await browser.evaluate(`(async()=>{
  const T=await import('/pirates/modules/naval/vendor/three/three.module.min.js'),v=qa.renderer.perspective,s=v.coast.world.scenery,batches=s.pageBatches,entries=[],matrix=new T.Matrix4();
  if(!batches)throw Error('Native fixture requires batched scenery');s.work?.return();s.work=null;
  for(const [page,mesh]of batches.pages)for(const [model]of mesh.userData.models){const items=[];for(const [key,id]of mesh.userData.instances)if(Number(key.split(':')[0])===model){if(mesh.getGeometryIdAt(id)!==mesh.userData.models.get(model).id)throw Error('Instance references the wrong model');mesh.getMatrixAt(id,matrix);items.push({x:matrix.elements[12],y:matrix.elements[13],z:matrix.elements[14]});}if(!items.length)continue;const geometry=s.geometries.get(model)?.geometry;if(!geometry)throw Error('Source model is not resident');entries.push({key:'identity-'+model,signature:JSON.stringify(items),model,page:typeof page==='string'?Number(page.split(':')[0]):page,billboard:typeof page==='string'&&page.endsWith(':plant'),geometry,material:mesh.material,items});}
  const candidate=[...batches.pages].find(([page,m])=>typeof page==='number'&&m.userData.models.size>1)?.[1];if(!candidate)throw Error('Native compaction fixture unavailable');
  const retired=[...candidate.userData.models].sort((a,b)=>candidate.getGeometryRangeAt(a[1].id).vertexStart-candidate.getGeometryRangeAt(b[1].id).vertexStart)[0][0],checks=[];
  const audit=label=>{const hooks=[];try{for(const mesh of batches.pages.values()){const original=mesh.onAfterRender;let checked=false;mesh.onAfterRender=function(renderer,...args){original.call(this,renderer,...args);if(checked)return;checked=true;const gl=renderer.getContext(),program=gl.getParameter(gl.CURRENT_PROGRAM),previous=gl.getParameter(gl.COPY_READ_BUFFER_BINDING);let values=0,mismatches=0,sourceMismatches=0;const liveModels=new Set([...this.userData.instances.keys()].map(k=>Number(k.split(':')[0])));try{
     for(const name of ['position','uv']){const attribute=this.geometry.attributes[name],location=gl.getAttribLocation(program,name);if(location<0)continue;const buffer=gl.getVertexAttrib(location,gl.VERTEX_ATTRIB_ARRAY_BUFFER_BINDING),gpu=new attribute.array.constructor(attribute.array.length);gl.bindBuffer(gl.COPY_READ_BUFFER,buffer);gl.getBufferSubData(gl.COPY_READ_BUFFER,0,gpu);for(const [model,info]of this.userData.models){if(!liveModels.has(model))continue;const range=this.getGeometryRangeAt(info.id),source=s.geometries.get(model).geometry.attributes[name].array;for(let i=0;i<range.vertexCount*attribute.itemSize;i++){const index=range.vertexStart*attribute.itemSize+i;values++;if(gpu[index]!==attribute.array[index])mismatches++;if(source[i]!==attribute.array[index])sourceMismatches++;}}}
     const index=this.geometry.index,gpu=new index.array.constructor(index.array.length);gl.bindBuffer(gl.COPY_READ_BUFFER,gl.getParameter(gl.ELEMENT_ARRAY_BUFFER_BINDING));gl.getBufferSubData(gl.COPY_READ_BUFFER,0,gpu);for(const info of this.userData.models.values()){const range=this.getGeometryRangeAt(info.id);for(let i=range.indexStart;i<range.indexStart+range.indexCount;i++){values++;if(gpu[i]!==index.array[i])mismatches++;}}
    }finally{gl.bindBuffer(gl.COPY_READ_BUFFER,previous);}checks.push({label,values,mismatches,sourceMismatches,models:this.userData.models.size});};hooks.push([mesh,original]);}v.outline.render(v.scene,v.camera,v.renderBatches,v.rigidObjects);}finally{for(const [mesh,original]of hooks)mesh.onAfterRender=original;}};
  try{audit('before');batches.update(entries.filter(e=>e.model!==retired));audit('compacted');return {checks,retiredNativeType:s.index.models[retired].id,instances:entries.reduce((n,e)=>n+e.items.length,0)};}finally{batches.update(entries);s.dirty=true;s.cell=null;}
 })()`);
 assert(scenery.checks.some(c=>c.label==='compacted'&&c.values>100));for(const check of scenery.checks){assert.equal(check.mismatches,0,'GPU packed geometry differs from model buffers');assert.equal(check.sourceMismatches,0,'packed geometry differs from the declared source model');}
 await pause(300);await browser.screenshot('screenshot-area-models');assert(world.land.clearance(point));assert.equal(world.land.geometry.index.revision,revision);world.place(actor,home);
 await wait('Math.abs(qa.renderer.state.crew.find(a=>a.id===qa.renderer.selected).worldPosition.x-'+home.x+')<.1');
 await browser.evaluate('Object.assign(qa.renderer.cameraController,'+JSON.stringify({yaw:savedCamera.yaw,distance:savedCamera.distance,pitches:savedCamera.pitches})+');true');
 await wait('Math.abs(qa.renderer.perspective.eye.x-'+home.x+')<.1&&qa.renderer.perspective.coast.world.readyNear(qa.renderer.perspective.eye)&&qa.renderer.perspective.sceneReady&&!qa.renderer.perspective.programs.pending');
 // The map tour changes the working set. Restore a prepared P45/3D baseline before timing warm switches.
 await browser.evaluate("qa.renderer.setCameraMode('aligned');true");await wait('qa.renderer.cameraController.mode==="aligned"&&!qa.renderer.cameraController.transition');
 await browser.evaluate("qa.renderer.setCameraMode('third');true");await wait('qa.renderer.perspectiveActive&&!qa.renderer.cameraLoading&&!qa.renderer.cameraController.transition');await pause(400);
 return {actors,point,scenery,collisionRevision:revision};
}
