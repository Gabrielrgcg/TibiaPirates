import * as THREE from '../vendor/three/three.module.min.js';
import {shipClass} from './ship-classes.mjs';
import {localToWorld} from './naval-core.mjs';

const clamp=n=>Math.max(0,Math.min(1,n));
const mix=(a,b,t)=>a+(b-a)*t;
const blend=(a,b,t)=>({x:mix(a.x,b.x,t),y:mix(a.y,b.y,t),z:mix(a.z,b.z,t)});
const point=p=>new THREE.Vector3(p.x,p.z,-p.y);
const naval=p=>({x:p.x,y:-p.z,z:p.y});
const rotation=(position,target)=>new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(point(position),point(target),new THREE.Vector3(0,1,0)));

export function bossDefeatShot(ship,fov,aspect){
 const cls=shipClass(ship),target={x:ship.x,y:ship.y,z:2.5+(ship.heave??0)},angle=ship.heading+Math.PI*.35;
 const half=Math.min(fov*Math.PI/360,Math.atan(Math.tan(fov*Math.PI/360)*aspect));
 const radius=Math.hypot(cls.length/2,cls.beam/2,3)+3.5,distance=Math.max(12,radius/Math.sin(half)*1.1),pitch=.55;
 const position={x:target.x+Math.cos(angle)*distance*Math.cos(pitch),y:target.y+Math.sin(angle)*distance*Math.cos(pitch),z:target.z+distance*Math.sin(pitch)};
 return {position,target,fov,rotation:rotation(position,target)};
}
export function interpolateDefeatShot(from,to,progress){
 const t=clamp(progress),ease=t*t*(3-2*t);
 return {position:blend(from.position,to.position,ease),target:blend(from.target,to.target,ease),fov:mix(from.fov,to.fov,ease),rotation:from.rotation.clone().slerp(to.rotation,ease)};
}

/** Readiness is sent only after the real renderer has drawn the completed camera pose. */
export class BossDefeatDirector{
 update(handle,state,now){
  const r=handle.renderer,scene=state.campaign?.defeatCutscene;
  if(state.campaign?.phase!=='boss-defeat'){this.stop(r);return false;}
  const perspective=Boolean(r.perspective&&!r.cameraFailed);
  if(this.entry?.perspective!==perspective)this.entry=null;
  if(this.entry?.id!==scene.id){
   const boss=state.ships.find(s=>s.team==='coral'),own=state.ships.find(s=>s.team===handle.session.team),actor=state.crew.find(a=>a.id===handle.session.seatId);
   const player={...localToWorld(own,actor.local),z:(actor.z??.85)+.9};
   const fov=r.perspectiveActive?r.perspective.camera.fov:r.presentation.value.fov;
   let from;
   if(r.perspectiveActive){const camera=r.perspective.camera;from={position:naval(camera.position),target:player,fov,rotation:camera.quaternion.clone()};}
   else{
    const arm=r.cameraController?.p45Distance??24,pitch=.8,yaw=Math.PI/4;
    const target={x:r.camera.x,y:r.camera.y,z:player.z},position={x:target.x+Math.sin(yaw)*Math.cos(pitch)*arm,y:target.y-Math.cos(yaw)*Math.cos(pitch)*arm,z:target.z+Math.sin(pitch)*arm};
    from={position,target,fov,rotation:rotation(position,target)};
   }
   const cls=shipClass(boss),zoom=Math.max(.1,Math.min(r.zoomLimits.maximum,r.width/(cls.length*r.unit*1.4),r.height/(cls.beam*r.unit*2)));
   this.entry={id:scene.id,perspective,started:now,from,to:bossDefeatShot(boss,Math.min(fov,55),r.width/r.height),zoom,fromZoom:r.camera.zoom,fromPan:{x:r.camera.x,y:r.camera.y},savedZoom:r.zoom};
  }
  const e=this.entry,progress=clamp((now-e.started)/(scene.travelSeconds*1000)),pose=interpolateDefeatShot(e.from,e.to,progress);
  r.overview=false;r.refitting=false;r.pan={x:0,y:0};
  let ready=false;
  if(e.perspective){
   r.cinematicView={...pose,sceneId:e.id,opacity:clamp((now-e.started)/350)};
   const camera=r.perspective.camera;
   ready=progress===1&&r.perspective.lastCinematicSceneId===e.id&&camera.position.distanceTo(point(e.to.position))<.02&&Math.abs(camera.quaternion.dot(e.to.rotation))>.99999&&Math.abs(camera.fov-e.to.fov)<.01;
  }else{
   r.cinematicView=null;
   const t=progress*progress*(3-2*progress);r.cinematicTarget={x:mix(e.fromPan.x,e.to.target.x,t),y:mix(e.fromPan.y,e.to.target.y,t)};r.cinematicZoom=mix(e.fromZoom,e.zoom,t);
   ready=progress===1&&Math.hypot(r.camera.x-e.to.target.x,r.camera.y-e.to.target.y)<.25&&Math.abs(r.camera.zoom-e.zoom)<.025;
  }
  return ready&&scene.stage==='framing'&&scene.elapsed>=scene.travelSeconds-1e-7&&!globalThis.document?.hidden&&!globalThis.document?.querySelector('dialog[open]');
 }
 stop(renderer){
  if(!this.entry)return;renderer.cinematicView=null;renderer.cinematicTarget=null;renderer.cinematicZoom=null;renderer.followPlayer();renderer.zoom=this.entry.savedZoom;this.entry=null;
 }
}
