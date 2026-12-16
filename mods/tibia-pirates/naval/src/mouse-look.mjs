/** Shared third-person capture. UI/chart/pause restore the cursor; only gestures request capture. */
export function mountMouseLook({root,renderer,canvas,enabled,releaseControls=()=>{}}){
 const reticle=document.createElement('span');reticle.className='pirates-reticle';reticle.setAttribute('aria-hidden','true');reticle.style.cssText='position:absolute;left:50%;top:50%;width:10px;height:10px;transform:translate(-50%,-50%);border:1px solid #fff9;border-radius:50%;box-shadow:0 0 2px #000;pointer-events:none;z-index:5';root.append(reticle);
 const removers=[],on=(node,event,fn)=>{node.addEventListener(event,fn);removers.push(()=>node.removeEventListener(event,fn));};
 const active=()=>enabled()&&!renderer.cameraLoading&&!renderer.cameraFailed&&renderer.cameraController?.mode==='third'&&!renderer.overview&&!document.querySelector('dialog[open]')&&!root.querySelector('details[open]');
 const release=()=>{if(document.pointerLockElement===canvas)document.exitPointerLock();};
 function update(){const on=active();reticle.hidden=!on;canvas.style.cursor=on?'none':'';if(!on)release();}
 function capture(){if(active()&&document.pointerLockElement!==canvas){const request=canvas.requestPointerLock?.();request?.catch?.(()=>{});}}
 on(document,'mousemove',event=>{if(!renderer.gestureDrawing&&document.pointerLockElement===canvas&&active())renderer.cameraLook(event.movementX,event.movementY);});
 on(canvas,'pointermove',event=>{if(!renderer.gestureDrawing&&document.pointerLockElement!==canvas&&active()&&event.pointerType!=='touch')renderer.cameraLook(event.movementX,event.movementY);});
 on(canvas,'pointerdown',()=>capture());
 let locked=document.pointerLockElement===canvas;on(document,'pointerlockchange',()=>{const next=document.pointerLockElement===canvas;if(locked&&!next)releaseControls();locked=next;});
 on(window,'blur',release);on(document,'visibilitychange',()=>{if(document.hidden)release();});
 on(root,'click',()=>{if(document.querySelector('dialog[open]')||root.querySelector('details[open]'))release();});
 update();return {get active(){return active();},point(x,y){return active()?{x:renderer.width/2,y:renderer.height/2}:{x,y};},capture,update,release,dispose(){release();removers.forEach(fn=>fn());reticle.remove();canvas.style.cursor='';}};
}
