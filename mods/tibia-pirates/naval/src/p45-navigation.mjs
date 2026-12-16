import {TUNING} from './naval-core.mjs';
import {MORTAR} from './weapon-profile.mjs';

const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
export const P45_LIMITS=Object.freeze({edge:26,fraction:.25,width:90,height:55,returnDelay:.25,returnRate:4});
export const weaponCameraRange=kind=>kind==='mortar'?MORTAR.range:kind==='cannon'?TUNING.cannonSpeed*2.65:kind==='harpoon'?TUNING.harpoonRange:0;
export const combatZoomFloor=(width,height,unit,stationScale=1)=>Math.max(width/(unit*P45_LIMITS.width*stationScale),height/(unit*P45_LIMITS.height*stationScale));

/** Offsets are world-aligned; input speeds and ordinary limits are logical screen pixels. */
export class P45Navigation{
 constructor(){this.offset={x:0,y:0};this.velocity={x:0,y:0};this.reset();}
 reset(){this.offset.x=this.offset.y=this.velocity.x=this.velocity.y=0;this.idle=0;this.pointer=null;this.dragged=false;}
 constrain({width,height,unit,zoom,weaponRange=0}){
  const u=unit*zoom,rx=weaponRange||width*P45_LIMITS.fraction/u,ry=weaponRange||height*P45_LIMITS.fraction/u;
  const n=Math.hypot(this.offset.x/rx,this.offset.y/ry);
  if(n>1+1e-12){this.offset.x/=n;this.offset.y/=n;}
 }
 drag(dx,dy,view){this.offset.x-=dx/(view.unit*view.zoom);this.offset.y+=dy/(view.unit*view.zoom);this.dragged=true;this.idle=0;this.velocity.x=this.velocity.y=0;this.constrain(view);}
 step(dt,view){
  const {width,height,unit,zoom,weaponRange=0,enabled=true,blocked=false,dragging=false}=view;
  dt=clamp(dt,0,.1);if(!width||!height||!(unit*zoom>0))return this.offset;
  const p=enabled&&!blocked&&!dragging?this.pointer:null;
  const edge=(v,size)=>v<0||v>size?0:v<P45_LIMITS.edge?-(1-v/P45_LIMITS.edge):v>size-P45_LIMITS.edge?1-(size-v)/P45_LIMITS.edge:0;
  let x=p?edge(p.x,width):0,y=p?-edge(p.y,height):0;
  const length=Math.hypot(x,y);if(length>1){x/=length;y/=length;}
  if(x||y){
   const speed=Math.min(width,height)*.65/(unit*zoom),blend=1-Math.exp(-dt*8);
   this.velocity.x+=(x*speed-this.velocity.x)*blend;this.velocity.y+=(y*speed-this.velocity.y)*blend;
   this.offset.x+=this.velocity.x*dt;this.offset.y+=this.velocity.y*dt;this.idle=0;
  }else{
   this.velocity.x=this.velocity.y=0;this.idle+=dt;
   if(!weaponRange&&!dragging&&!this.dragged&&this.idle>P45_LIMITS.returnDelay){
    const decay=Math.exp(-dt*P45_LIMITS.returnRate);this.offset.x*=decay;this.offset.y*=decay;
   }
  }
  this.dragged=false;this.constrain(view);return this.offset;
 }
}
