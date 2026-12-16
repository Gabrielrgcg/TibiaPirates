import assert from 'node:assert/strict';

export async function verifyCameraOcclusionGPU(browser){
 const gpu=await browser.evaluate(`(async()=>{
  const T=await import('/pirates/modules/naval/vendor/three/three.module.min.js'),{CameraOcclusion,bindCameraOcclusion}=await import('/pirates/modules/fishing/src/camera-occlusion.mjs'),{PixelOutline}=await import('/pirates/modules/fishing/src/pixel-outline.mjs');
  const renderer=new T.WebGLRenderer({antialias:false}),scene=new T.Scene(),camera=new T.PerspectiveCamera(60,1,.1,30),target=new T.WebGLRenderTarget(1,1),cut=new CameraOcclusion(),outline=new PixelOutline(renderer,{uSeaBase:{value:-100},uSeaTime:{value:0},uWaveCount:{value:0},uWaves:{value:Array.from({length:6},()=>new T.Vector4())},uVortex:{value:new T.Vector4()},uVortexDepth:{value:0}},cut.uniforms),green=new T.MeshBasicMaterial({color:0x00ff00,side:T.DoubleSide}),actorGeometry=new T.PlaneGeometry(.4,.4),actor=new T.Mesh(actorGeometry,green),results=[];
  renderer.setSize(1,1,false);scene.background=new T.Color(0x0000ff);scene.add(actor);
  const pixel=t=>{const bytes=new Uint8Array(4);renderer.readRenderTargetPixels(t,0,0,1,1,bytes);return [...bytes];};
  try{for(const kind of ['mesh','instances','batch','floor']){
   const geometry=new T.PlaneGeometry(4,4),material=new T.MeshBasicMaterial({color:0xff0000,side:T.DoubleSide});bindCameraOcclusion(material,cut.uniforms);let wall;
   if(kind==='mesh'){
    const atlas=new T.DataTexture(new Uint8Array([255,255,255,255,255,255,255,0]),2,1);
    atlas.repeat.x=.25;atlas.needsUpdate=true;material.map=atlas;material.alphaTest=.5;
   }
   if(kind==='instances'){wall=new T.InstancedMesh(geometry,material,1);wall.setMatrixAt(0,new T.Matrix4().makeTranslation(0,0,2));}
   else if(kind==='batch'){wall=new T.BatchedMesh(1,geometry.attributes.position.count,geometry.index.count,material);wall.setMatrixAt(wall.addInstance(wall.addGeometry(geometry)),new T.Matrix4().makeTranslation(0,0,2));}
   else{wall=new T.Mesh(geometry,material);if(kind==='floor'){wall.rotation.x=-Math.PI/2;wall.position.y=2;}else wall.position.z=2;}
   wall.userData.owner={type:'terrain'};scene.add(wall);camera.position.set(0,kind==='floor'?4:0,4);camera.lookAt(0,0,0);camera.updateMatrixWorld();actor.quaternion.copy(camera.quaternion);cut.update(new T.Vector3(),camera.position,false);renderer.setRenderTarget(target);renderer.render(scene,camera);const blocked=pixel(target),batches=kind==='instances'?new Map([['wall',{mesh:wall,capacity:1,owners:[{type:'terrain'}]}]]):new Map();outline.render(scene,camera,batches,[wall]);const blockedMask=pixel(outline.mask);
   let transparent;
   if(material.map){
    material.map.offset.x=.5;
    outline.render(scene,camera,batches,[wall]);transparent={color:pixel(outline.color),mask:pixel(outline.mask)};
    material.map.offset.x=0;
   }
   cut.update(new T.Vector3(),camera.position);renderer.render(scene,camera);const clear=pixel(target);let creature;
   if(kind==='instances'){geometry.getAttribute('outlineFlag').setX(0,0);geometry.getAttribute('outlineFlag').needsUpdate=true;renderer.render(scene,camera);creature=pixel(target);}
   outline.render(scene,camera,batches,[wall]);const mask=pixel(outline.mask);results.push({kind,blocked,blockedMask,clear,mask,creature,transparent});scene.remove(wall);wall.dispose?.();geometry.dispose();material.map?.dispose();material.dispose();
  }return results;}finally{outline.dispose();green.dispose();actorGeometry.dispose();target.dispose();renderer.dispose();renderer.forceContextLoss();}
 })()`);
 for(const result of gpu){assert(result.blocked[0]>240&&result.blocked[1]<10,result.kind+' starts occluded');assert(result.blockedMask[0]>240,result.kind+' starts with a visible outline mask');assert(result.clear[1]>240&&result.clear[0]<10,result.kind+' clears to the actor');assert.equal(result.mask[0],0,result.kind+' leaves no hidden outline');if(result.creature)assert(result.creature[0]>240&&result.creature[1]<10,'creature instances must retain their colour');}
 const transparent=gpu.find(r=>r.kind==='mesh').transparent;
 assert(transparent.color[1]>240&&transparent.color[0]<10,'transparent atlas texel reveals the actor');
 assert.equal(transparent.mask[0],0,'transparent atlas texel cannot create an outline');
 return gpu;
}
export async function verifyFreeOrbit({browser,app,character,wait,pause,home}){
 const gpu=await verifyCameraOcclusionGPU(browser);
 const w=app.world.world,a=w.crew.find(v=>v.id===character.id),room={x:230,y:367,z:3.06};assert(w.land.clearance(room));assert(w.land.ceiling(room)!==null);w.place(a,room);
 await wait('Math.abs(qa.renderer.state.crew.find(a=>a.id===qa.renderer.selected).worldPosition.x-230)<.05');await pause(1000);const saved=await browser.evaluate('qa.renderer.cameraController.settings()'),samples=[];let blocked=0,aboveCeiling=0;
 for(const arm of [4,12])for(const pitch of [.8,-.15])for(let i=0;i<12;i++){
  await browser.evaluate('Object.assign(qa.renderer.cameraController,{distance:'+arm+',yaw:'+i+'*Math.PI/6});qa.renderer.cameraController.pitches.third='+pitch+';true');await pause(85);
  const sample=await browser.evaluate('(()=>{const v=qa.renderer.perspective;return {arm:v.follow,pitch:v.renderedPitch,radius:v.camera.position.distanceTo(v.eye),camera:v.camera.position,eye:v.eye,failed:qa.renderer.cameraFailed,cut:v.occlusion.uniforms.cameraCutTarget.value.w};})()');assert.equal(sample.failed,false);assert(Math.abs(sample.radius-arm)<1e-5);assert.equal(sample.arm,arm);assert.equal(sample.pitch,pitch);assert.equal(sample.cut,1);
  const from={x:sample.eye.x,y:-sample.eye.z,z:sample.eye.y-.16},to={x:sample.camera.x,y:-sample.camera.z,z:sample.camera.y-.16};if(w.land.sweep(from,to,{radius:.16,height:.32}))blocked++;if(sample.camera.y>w.land.ceiling(room))aboveCeiling++;samples.push(sample);
 }
 assert(blocked>0,'native orbit must cross real obstructing geometry');assert(aboveCeiling>0,'native camera must orbit above the upper floor');await browser.screenshot('free-orbit-room');w.place(a,home);await browser.evaluate('Object.assign(qa.renderer.cameraController,{distance:'+saved.distance+',yaw:'+saved.yaw+'});qa.renderer.cameraController.pitches.third='+saved.pitches.third+';true');await wait('Math.abs(qa.renderer.state.crew.find(a=>a.id===qa.renderer.selected).worldPosition.x-'+home.x+')<.05');await pause(500);return {gpu,samples,blocked,aboveCeiling};
}
