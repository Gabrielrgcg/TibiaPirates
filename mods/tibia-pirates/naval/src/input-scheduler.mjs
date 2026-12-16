/** Single-flight HTTP controls: latest held intent, latched caller-owned presses, no render dependency. */
export function createInputScheduler({send,onError=()=>{},now=()=>performance.now(),rate=30}={}) {
  let disposed=false,pending=false,dirty=false,urgentTimer,last=-Infinity;
  const minimum=1000/60;
  function dispatch() {
    if(disposed||pending)return;
    dirty=false;pending=true;last=now();
    let work;
    try{work=send();}catch(error){work=Promise.reject(error);}
    Promise.resolve(work).catch(error=>{if(!disposed)onError(error);}).finally(()=>{
      pending=false;if(dirty&&!disposed)request();
    });
  }
  function request() {
    if(disposed)return;
    dirty=true;if(pending)return;
    const remaining=minimum-(now()-last);
    if(remaining>0){urgentTimer??=setTimeout(()=>{urgentTimer=undefined;dispatch();},remaining);}
    else{clearTimeout(urgentTimer);urgentTimer=undefined;dispatch();}
  }
  const heartbeat=setInterval(()=>{if(!disposed&&!pending&&now()-last>=minimum)dispatch();},1000/rate);
  return {request,dispose(){disposed=true;dirty=false;clearInterval(heartbeat);clearTimeout(urgentTimer);}};
}
