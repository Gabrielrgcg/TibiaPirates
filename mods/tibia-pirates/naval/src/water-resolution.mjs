const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));

export function waterTargetSize(view){
 const scale=Math.min(1/Math.max(1,view.waterPixelSize??1),1600/view.width,1000/view.height)*clamp(view.waterResolutionScale??1,.5,1);
 return {width:Math.max(1,Math.ceil(view.width*scale)),height:Math.max(1,Math.ceil(view.height*scale))};
}

/** Water has its own budget; camera, sprites and the scene's pixel ratio are untouched. */
export class WaterResolution{
 constructor(){this.reset();}
 reset(){this.scale=1;this.pressure=0;this.frameMs=this.workMs=undefined;}
 observe(milliseconds,dt,{active=true,workMilliseconds=milliseconds}={}){
  if(!Number.isFinite(milliseconds)||!Number.isFinite(dt)||dt<=0||dt>.25)return;
  const elapsed=Math.min(dt,.1);
  const blend=1-Math.exp(-elapsed/.5);
  this.frameMs=this.frameMs===undefined?milliseconds:this.frameMs+(milliseconds-this.frameMs)*blend;
  this.workMs=this.workMs===undefined?workMilliseconds:this.workMs+(workMilliseconds-this.workMs)*blend;
  if(active&&this.frameMs>18.5)this.pressure=Math.max(0,this.pressure)+elapsed;
  else if(!active||this.frameMs<17.5&&this.workMs<12)this.pressure=Math.min(0,this.pressure)-elapsed;
  else this.pressure=0;
  if(this.pressure>2&&milliseconds>18.5){this.scale=Math.max(.5,this.scale-.125);this.pressure=0;}
  else if(this.pressure< -8){this.scale=Math.min(1,this.scale+.125);this.pressure=0;}
 }
}
