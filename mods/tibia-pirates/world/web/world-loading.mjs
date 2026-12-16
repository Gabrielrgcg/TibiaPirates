/** Unlock movement after the selected 3D camera presents the local scene and collision is ready. */
export async function prepareWorldEntry(renderer,{frame,onProgress=()=>{},nextFrame=()=>new Promise(requestAnimationFrame),now=()=>performance.now(),timeoutMs=90000}={}){
 const started=now();
 renderer.entryLoading=true;
 try{
  while(true){
   await nextFrame();
   frame(now());
   const land=renderer.landStatus(),error=renderer.cameraError??land?.landError;
   if(error)throw Error(error);
   const ready=renderer.perspective?.firstWorldShown&&!renderer.perspectivePreparing;
   if(ready&&!land?.landLoading)return true;
   const stage=ready?'Loading nearby collision':'Preparing 3D view';
   if(now()-started>timeoutMs)throw Error(stage+' timed out.');
   onProgress(stage+'…');
  }
 }finally{renderer.entryLoading=false;}
}
