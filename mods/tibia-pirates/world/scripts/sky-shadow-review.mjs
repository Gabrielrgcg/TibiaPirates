// This function runs inside the isolated lighting review's Chromium page.
export async function checkSkyAndGroundShadows(view,proxy){
 const T=await import('/pirates/modules/naval/vendor/three/three.module.min.js');
 const {applyWorldSunFilter}=await import('/pirates/modules/world/web/world-light-view.mjs');
 const renderer=view.renderer,previous=renderer.getRenderTarget(),scene=new T.Scene();
 const width=192,height=108,target=new T.WebGLRenderTarget(width,height);
 const pixels=new Uint8Array(width*height*4),sky=view.environment.sky.clone(),camera=view.camera.clone();
 const coverage=[],groundProbes=[];
 const ground=new T.Mesh(new T.PlaneGeometry(10,10),new T.MeshLambertMaterial({color:0xaaaaaa}));
 const reference=ground.material,filtered=reference.clone();
 filtered.onBeforeCompile=applyWorldSunFilter;
 const sun=view.sun.clone(),caster=proxy.clone();
 function render(){
  renderer.setRenderTarget(target);renderer.render(scene,camera);
  renderer.readRenderTargetPixels(target,0,0,width,height,pixels);
 }
 function groundValue(x){
  const point=new T.Vector3(x,0,0).project(camera);
  const i=4*(Math.floor((point.y*.5+.5)*height)*width+Math.floor((point.x*.5+.5)*width));
  return pixels[i];
 }
 function filterDifferences(){
  const original=pixels.slice();ground.material=filtered;render();ground.material=reference;
  return pixels.reduce((sum,v,i)=>sum+Number(v!==original[i]),0);
 }
 try{
  scene.background=new T.Color(0xff00ff);sky.position.set(0,0,0);camera.position.set(0,0,0);scene.add(sky);
  camera.aspect=width/height;camera.updateProjectionMatrix();
  for(const pitch of [-1.15,-.55,0,.65])for(const yaw of [0,.78]){
   camera.rotation.set(-pitch,yaw,0,'YXZ');render();
   let exposed=0;
   for(let i=0;i<pixels.length;i+=4)if(pixels[i]===255&&pixels[i+1]===0&&pixels[i+2]===255)exposed++;
   coverage.push({pitch,yaw,exposed});
  }
  ground.rotation.x=-Math.PI/2;ground.receiveShadow=true;
  caster.count=1;caster.visible=true;caster.setMatrixAt(0,new T.Matrix4().makeScale(1,2,1).setPosition(0,1,0));caster.instanceMatrix.needsUpdate=true;
  sun.target.position.set(0,0,0);sun.position.set(-60,80,0);sun.intensity=1;sun.castShadow=true;sun.shadow.intensity=1;sun.shadow.needsUpdate=true;renderer.shadowMap.needsUpdate=true;
  scene.add(sun,sun.target,ground,caster,new T.AmbientLight(0xffffff,.15));
  for(const eye of [[0,4,7],[5,3,5]]){
   camera.position.set(...eye);camera.lookAt(0,0,0);sky.position.copy(camera.position);render();
   const shaded=groundValue(1),lit=groundValue(-1.5);
   const differences=filterDifferences();
   ground.receiveShadow=false;render();const unshadowed=groundValue(1);ground.receiveShadow=true;
   groundProbes.push({eye,shaded,lit,unshadowed,filterDifferences:differences});
  }
  sun.position.y=-80;sun.shadow.needsUpdate=true;renderer.shadowMap.needsUpdate=true;render();
  return {coverage,groundProbes,backlitDifferences:filterDifferences()};
 }finally{
  renderer.setRenderTarget(previous);target.dispose();sun.shadow.dispose();caster.dispose();
  ground.geometry.dispose();reference.dispose();filtered.dispose();
 }
}
