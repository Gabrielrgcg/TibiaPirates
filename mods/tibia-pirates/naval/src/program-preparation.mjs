/** Yield past a browser paint between GPU preparation phases. */
export const yieldPresentation=()=>new Promise(resolve=>typeof requestAnimationFrame==='function'?requestAnimationFrame(()=>setTimeout(resolve,0)):setTimeout(resolve,0));
/** Render-target color space participates in Three's program key. Restore caller state. */
export async function preparePrograms(renderer,scene,camera,target,{draw=()=>false}={}){
 if(typeof requestAnimationFrame==='function')await yieldPresentation();
 const previous=renderer.getRenderTarget();
 try{renderer.setRenderTarget(target);await renderer.compileAsync(scene,camera);if(typeof requestAnimationFrame==='function')await yieldPresentation();if(draw())renderer.render(scene,camera);}
 finally{renderer.setRenderTarget(previous);}
}
