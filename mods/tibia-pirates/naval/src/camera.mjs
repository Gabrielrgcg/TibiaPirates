import {RENDER_DISTANCE} from './view-distance.mjs';
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
const mix=(a,b,t)=>a+(b-a)*t;
const modes=['third','p45','aligned'];
export const CAMERA_SETTINGS=Object.freeze({fov:70,near:.025,far:250,eye:.9,minArm:.75,maxArm:12});

/** Draw budgets follow the selected view; controls and authoritative state are independent. */
export function cameraRenderBudget(mode,waterSegments=80){
 const third=mode==='third',scale=third?84/520:1;
 return {far:third?45:250,radius:RENDER_DISTANCE.far,prefetchRadius:RENDER_DISTANCE.prefetch,fogNear:RENDER_DISTANCE.near,fogFar:RENDER_DISTANCE.far,skyScale:third?.4:1,waterSize:520*scale,waterSegments:Math.max(4,Math.floor(waterSegments*scale))};
}

/** Naval input is world-aligned; the existing server converts it to the rotating deck. */
export function cameraRelativeInput(yaw,forward,right){
 const n=Math.max(1,Math.hypot(forward,right));
 return {moveX:(-Math.sin(yaw)*forward+Math.cos(yaw)*right)/n,moveY:(Math.cos(yaw)*forward+Math.sin(yaw)*right)/n};
}
export function cameraBodyOpacity(arm){const t=clamp((arm-.9)/.9,0,1);return t*t*(3-2*t);}

/** Pure presentation state; times are monotonic browser seconds, never simulation ticks. */
export class CameraController{
 constructor({modelsOnly=false}={}){this.modelsOnly=modelsOnly;this.mode=this.preferred=modelsOnly?'aligned':'p45';this.yaw=0;this.pitches={third:.8};this.distance=4;this.chart=false;this.p45Distance=24;this.pose={arm:24,pitch:.8,yaw:Math.PI/4,opacity:0};}
 settings(){return {mode:this.preferred,yaw:this.yaw,pitches:{...this.pitches},distance:this.distance};}
 configure({sensitivity=1,invertY=false,cinematic=true}={}){this.sensitivity=sensitivity;this.invertY=invertY;this.cinematic=cinematic;}
 target(mode){return {arm:mode==='third'?this.distance:this.p45Distance,pitch:this.pitches.third,yaw:mode!=='third'?(this.cardinal?0:Math.PI/4):this.yaw,p45Mix:this.cardinal&&mode!=='third'?1:0,opacity:mode==='p45'?0:1};}
 transitionTo(mode,now,duration){const from=this.sample(now);this.mode=mode;this.transition={from,to:this.target(mode),at:now,duration};}
 select(mode,now){
  if(!modes.includes(mode))throw Error('Unknown camera mode.');
  if(this.ragdoll)return;
  if(this.modelsOnly&&mode==='p45')mode='aligned';
  if(!this.modelsOnly&&mode==='aligned'&&this.alignedDestination==null)this.alignedDestination=this.mode==='third'?'p45':'third';
  if(!this.modelsOnly&&mode==='third'&&this.mode!=='third'){
   const pose=this.sample(now);this.yaw=pose.yaw;this.pitches.third=pose.pitch;this.distance=this.entryDistance=pose.arm;
  }
  const duration=this.cardinal?(this.mode==='third'&&mode==='p45'?.5:.2):.35;
  this.saved=null;this.preferred=mode;this.chart=false;this.transitionTo(mode,now,duration);
 }
 nextMode(mode=this.mode){if(this.modelsOnly)return mode==='third'?'aligned':'third';if(!this.cardinal)return mode==='p45'?'third':'p45';if(mode==='aligned')return this.alignedDestination??'third';this.alignedDestination=mode==='third'?'p45':'third';return 'aligned';}
 cycle(now){if(!this.ragdoll)this.select(this.nextMode(),now);}
 resumePerspective(now){if(!this.modelsOnly&&this.mode!=='p45')this.transition={from:this.target('p45'),to:this.target(this.mode),at:now,duration:this.cardinal?.5:.35};}
 setChart(on,now){
  if(this.ragdoll)return;
  if(this.modelsOnly){this.chart=on;return;}
  if(on){this.chartReturn=this.saved?.mode??this.mode;this.saved=null;this.chart=true;this.transitionTo('p45',now,.2);}
  else{this.chart=false;this.transitionTo(this.chartReturn??this.preferred,now,.2);}
 }
 look(dx,dy){
  if(this.mode!=='third'||this.chart)return;
  if(this.ragdollReturn)this.shipAimSuppressed=this.handled;
  const speed=.004*(this.sensitivity??1),yaw=-dx*speed;this.yaw+=yaw;this.pitches[this.mode]=clamp(this.pitches[this.mode]+dy*speed*(this.invertY?-1:1),-1.48,1.48);
  if(this.transition){this.transition.from.yaw+=yaw;this.transition.to=this.target(this.mode);}
 }
 zoom(delta){if(this.mode!=='third'||this.chart)return;this.distance=clamp(this.distance+delta*.004,CAMERA_SETTINGS.minArm,Math.max(CAMERA_SETTINGS.maxArm,this.entryDistance??0));if(this.transition)this.transition.to=this.target(this.mode);}
 trackShip(motion,eye,ship,elapsed){
  if(this.cinematic===false||!this.ragdollReturn||this.mode!=='third'||this.chart||motion?.kind!=='thrown'||motion.mode==='drop'||motion.collisions>0||motion.bounces>0||this.shipAimSuppressed===this.handled||!ship)return false;
  const dx=ship.x-eye.x,dy=ship.y-eye.y,distance=Math.hypot(dx,dy),pitch=clamp(Math.atan2(eye.z-ship.z,distance),-1.48,1.48);
  const yaw=distance>.01?Math.atan2(-dx,dy):this.yaw,blend=1-Math.exp(-clamp(elapsed,0,.05)*12);
  this.yaw+=Math.atan2(Math.sin(yaw-this.yaw),Math.cos(yaw-this.yaw))*blend;
  this.pitches.third=mix(this.pitches.third,pitch,blend);if(this.transition)this.transition.to=this.target(this.mode);
  return true;
 }
 restore(now){
  if(!this.saved)return;
  const saved=this.saved;this.saved=null;this.preferred=saved.mode;this.yaw=saved.yaw;this.pitches={...saved.pitches};this.distance=saved.distance;
  this.transitionTo(saved.mode,now,.6);
 }
 observe({id,actor,time},now){
  if(this.voyage!==id||time<this.worldTime-1e-7||!actor||actor.disconnected){if(this.ragdollReturn)this.saved=this.ragdollReturn;this.ragdollReturn=null;this.ragdoll=false;this.grabbedUntilRespawn=false;this.restore(now);this.handled=null;this.voyage=id;if(!actor||actor.disconnected)return;}
  this.worldTime=time;
  const m=actor?.krakenMotion,overboard=actor.water&&!actor.water.swimming&&!(actor.water.floor>7);
  if(this.ragdoll&&((actor.respawnSerial??0)!==this.lockedLife||!this.grabbedUntilRespawn&&!overboard)){
   this.ragdoll=false;this.saved=this.ragdollReturn;this.ragdollReturn=null;this.grabbedUntilRespawn=false;this.restore(now);this.handled=null;
  }
  if(m||actor.krakenGrab||overboard){
   if(!this.ragdoll){this.restore(now);this.ragdollReturn=this.settings();this.lockedLife=actor.respawnSerial??0;this.ragdoll=true;this.chart=false;this.transitionTo('third',now,m?.kind==='carried'?.6:.2);}
   if(m||actor.krakenGrab)this.grabbedUntilRespawn=true;
   if(m?.id!==this.handled){this.handled=m?.id;this.shipAimSuppressed=null;}
  }
 }
 sample(now){
  this.lastSample=now;
  const t=this.transition;
  if(!t){this.pose=this.target(this.mode);return {...this.pose,mode:this.mode};}
  const linear=clamp((now-t.at)/t.duration,0,1),ease=linear*linear*(3-2*linear);
  const angle=Math.atan2(Math.sin(t.to.yaw-t.from.yaw),Math.cos(t.to.yaw-t.from.yaw));
  this.pose={arm:mix(t.from.arm,t.to.arm,ease),pitch:mix(t.from.pitch,t.to.pitch,ease),yaw:t.from.yaw+angle*ease,
   p45Mix:this.cardinal?mix(t.from.p45Mix??0,t.to.p45Mix,this.mode==='aligned'?ease:t.to.opacity===0?clamp(linear/.6,0,1):clamp((linear-.4)/.6,0,1)):0,
   opacity:this.cardinal?mix(t.from.opacity,t.to.opacity,this.mode==='aligned'?ease:t.to.opacity===0?clamp((linear-.6)/.4,0,1):clamp(linear/.4,0,1)):t.to.opacity===0?Math.min(t.from.opacity,(1-linear)*t.duration/.15):Math.max(t.from.opacity,Math.min(1,linear*t.duration/.15))};
  if(linear===1)this.transition=null;
  return {...this.pose,mode:this.mode};
 }
}

export function cardinalHeading(yaw){const degrees=(((-yaw*180/Math.PI)%360)+360)%360;return {degrees,label:['N','NE','E','SE','S','SW','W','NW'][Math.round(degrees/45)%8]};}

export function cameraPreferences(text){
 try{const p=JSON.parse(text);return p?.version===1&&[p.yaw,p.pitch,p.distance].every(Number.isFinite)&&p.pitch>=-1.48&&p.pitch<=1.48&&p.distance>=.75&&p.distance<=12?p:null;}catch{return null;}
}
