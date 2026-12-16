import assert from 'node:assert/strict';

/** Native raster proof plus a stationary P45/3D transition, with no repair input. */
export async function verifyActorTransition({browser,wait,pause}){
 const gpu=await browser.evaluate(`(async()=>{
  const T=await import('/pirates/modules/naval/vendor/three/three.module.min.js'),{bridgeP45Projection}=await import('/pirates/modules/fishing/src/camera-projection.mjs');
  const h=qa.renderer,painter=h.outfitPainter,renderer=h.perspective.renderer,r=painter.raster;
  const target=new T.WebGLRenderTarget(r.size,r.size,{minFilter:T.NearestFilter,magFilter:T.NearestFilter});target.texture.colorSpace=T.SRGBColorSpace;
  const foot={x:0,y:0,z:0},camera=new T.PerspectiveCamera(70,1440/900,.025,45);camera.position.set(2,4,6);camera.lookAt(0,0,0);camera.updateMatrixWorld(true);
  const view={camera,width:1440,height:900,host:{cardinalCamera:true,camera:{x:0,y:0,offsetY:0}}},images=[],ids=[];
  const panel=document.createElement('canvas');panel.width=r.size*4;panel.height=(r.size+24)*2;Object.assign(panel.style,{position:'fixed',left:'8px',top:'40px',zIndex:99999,imageRendering:'pixelated'});const ctx=panel.getContext('2d');ctx.fillStyle='#30343a';ctx.fillRect(0,0,panel.width,panel.height);
  try{
   for(const [i,mix]of [1,.9,.75,.5,.25,.1,.02,0].entries()){
    bridgeP45Projection(view,{u:80,playerWorld:foot},{p45Mix:mix});
    // Fresh actors prevent a good cached tile from hiding an incorrect new capture.
    const id='transition-probe-'+i;ids.push(id);
    const tile=painter.perspectiveTile({id,heroId:'corsair',facing:0,moving:false,itemSlot:1},0,camera,foot,1440,900,()=>({renderer,target}));if(!tile)throw Error('Missing transition capture '+mix);
    const entry=painter.entries.get(id),anchor=new T.Vector4(...entry.sourcePoint.toArray(),1).applyMatrix4(entry.captureProjectionInverse.clone().invert());anchor.divideScalar(anchor.w);const anchorError=Math.hypot(anchor.x-(2*r.x/r.size-1),anchor.y-(1-2*r.y/r.size));
    const rgba=new Uint8Array(r.size*r.size*4);renderer.readRenderTargetPixels(target,0,0,r.size,r.size,rgba);images.push({mix,rgba,anchorError});
    const tile=document.createElement('canvas');tile.width=tile.height=r.size;tile.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(rgba),r.size,r.size),0,0);const x=i%4*r.size,y=Math.floor(i/4)*(r.size+24);ctx.save();ctx.translate(x,y+r.size);ctx.scale(1,-1);ctx.drawImage(tile,0,0);ctx.restore();ctx.fillStyle='#fff';ctx.fillText('P45 mix '+mix,x+5,y+r.size+16);
   }
   document.body.append(panel);window.actorCapturePanel=panel;const reference=images.at(-1).rgba;
   return images.map(({mix,rgba,anchorError})=>{let differences=0,pixels=0,minX=r.size,minY=r.size,maxX=-1,maxY=-1;for(let i=0;i<rgba.length;i+=4){if(rgba[i]!==reference[i]||rgba[i+1]!==reference[i+1]||rgba[i+2]!==reference[i+2]||rgba[i+3]!==reference[i+3])differences++;if(rgba[i+3]){pixels++;const p=i/4,x=p%r.size,y=Math.floor(p/r.size);minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y);}}return {mix,differences,pixels,anchorError,bounds:[minX,minY,maxX,maxY]};});
  }finally{for(const id of ids)painter.release(id);target.dispose();}
 })()`);
 await browser.screenshot('actor-capture-stages');await browser.evaluate('actorCapturePanel.remove();true');
 for(const sample of gpu){assert(sample.pixels>100,'the native rig must actually render');assert(sample.anchorError<1e-7,'projection changes must keep the native foot anchor');}

 const start=await browser.evaluate(`(()=>{const h=qa.renderer;window.actorProbeSaved=h.cameraController.settings();h.cameraController.yaw=.33;h.cameraController.pitches.third=.8;h.cameraController.distance=4;return {...h.state.crew.find(a=>a.id===h.selected).worldPosition};})()`);
 await browser.evaluate("qa.renderer.setCameraMode('aligned');true");await wait('qa.renderer.cameraController.mode==="aligned"&&!qa.renderer.cameraController.transition');await pause(200);
 await browser.evaluate(`(()=>{const h=qa.renderer,p=h.outfitPainter,original=p.perspectiveTile;window.actorFrames=[];window.restoreActorCapture=()=>p.perspectiveTile=original;p.perspectiveTile=function(actor,now,camera,foot,width,height,surface){const tile=original.call(this,actor,now,camera,foot,width,height,surface);if(actor.id===h.selected&&tile){const point=new (h.perspective.eye.constructor)(foot.x,foot.z,-foot.y).project(camera);actorFrames.push({mix:h.cameraPose?.p45Mix??0,screenScale:tile.screenScale,anchor:[tile.screenFoot.x/tile.screenFoot.w,tile.screenFoot.y/tile.screenFoot.w],expectedAnchor:[point.x,point.y]});}return tile;};})();true`);
 let frames,end;
 try{
  await browser.evaluate("qa.renderer.setCameraMode('third');true");await wait('qa.renderer.perspectiveActive&&!qa.renderer.cameraLoading&&!qa.renderer.cameraController.transition');await pause(400);
  frames=await browser.evaluate('actorFrames');end=await browser.evaluate('({...qa.renderer.state.crew.find(a=>a.id===qa.renderer.selected).worldPosition})');await browser.screenshot('stationary-after-transition');
 }finally{await browser.evaluate('restoreActorCapture();const c=qa.renderer.cameraController;c.yaw=actorProbeSaved.yaw;c.distance=actorProbeSaved.distance;c.pitches.third=actorProbeSaved.pitches.third;true');}
 assert(frames.some(f=>f.mix>0&&f.mix<1),'capture intermediate transition frames');assert(frames.some(f=>f.mix===0),'capture settled stationary frames');
 for(const frame of frames){assert(frame.screenScale>0&&Number.isFinite(frame.screenScale));assert(frame.anchor.every((v,i)=>Math.abs(v-frame.expectedAnchor[i])<1e-7));}
 assert.deepEqual(end,start,'the actor must recover without movement input');
 return {gpu,frames,start,end};
}
