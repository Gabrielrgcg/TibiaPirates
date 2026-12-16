import {nativeRasterJob} from './native-raster.mjs';
let atlas,current,timer;
const queue=[];
function pump(){
 timer=null;current??=queue.shift();if(!current)return;
 const {id,job}=current;
 try{
  if(current.cancelled){job.return();self.postMessage({id,cancelled:true});current=null;}
  else{const deadline=performance.now()+2;let step;do{step=job.next();}while(!step.done&&performance.now()<deadline);if(step.done){self.postMessage({id,layers:step.value},step.value.flatMap(l=>l.pixels?[l.pixels.buffer]:[]));current=null;}}
 }catch(error){self.postMessage({id,error:error.message});current=null;}
 if(current||queue.length)timer=setTimeout(pump,0);
}
self.onmessage=({data})=>{
 if(data.atlas){atlas=data.atlas;return;}
 if(data.cancel){if(current?.id===data.cancel)current.cancelled=true;else{const index=queue.findIndex(v=>v.id===data.cancel);if(index>=0){queue.splice(index,1)[0].job.return();self.postMessage({id:data.cancel,cancelled:true});}}return;}
 queue.push({id:data.id,job:nativeRasterJob(atlas,data.bytes,data.record,data.descriptor)});
 if(!timer&&!current)pump();
};
