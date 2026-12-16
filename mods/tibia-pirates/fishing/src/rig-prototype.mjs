import {solveChain,localPoint,RIG_REACH} from './chain-solver.mjs';
export {solveChain,localPoint,RIG_SEGMENTS,RIG_BONE_LENGTH,RIG_REACH} from './chain-solver.mjs';
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
export class RigPrototype{
  constructor(){this.reset();}
  reset(){
    this.time=0;this.body={x:-90,y:0,z:10,heading:0};
    this.ship={x:75,y:0,z:0,heading:0};this.player={x:0,y:0,z:20};this.shipGrip={x:-25,y:0,z:16};
    this.freeTarget={x:85,y:30,z:40};this.mode='free';this.message='Drag the body or the gold tip. Attach to a target to test its link.';
    this.looseness=1;this.automatic=false;this.revision=0;this.arms=[];this.setArmCount(1);this.step(0);
  }
  setArmCount(count){if(![1,8].includes(count))throw Error('Choose one or eight arms.');this.arms=Array.from({length:count},(_,id)=>({id,points:null}));}
  rootFor(id){return localPoint(this.body,id===0?{x:24,y:0,z:0}:{x:Math.cos(id*Math.PI/4)*24,y:Math.sin(id*Math.PI/4)*24,z:0});}
  attachmentTarget(mode){return localPoint(this.ship,mode==='player'?this.player:this.shipGrip);}
  attach(mode){
    if(!['ship','player'].includes(mode))throw Error('Unknown attachment.');
    if(distance(this.rootFor(0),this.attachmentTarget(mode))>RIG_REACH){this.message='Cannot attach: target is beyond arm reach.';return false;}
    this.mode=mode;this.message=mode==='ship'?'Attached to the hull. Move or rotate the ship.':'Attached to the deck player. Move the player or ship.';return true;
  }
  release(reason='Released. The tip is free to move.'){
    if(this.arms[0]?.points)this.freeTarget={...this.arms[0].points.at(-1)};
    this.mode='free';this.message=reason;
  }
  step(dt){
    if(!Number.isFinite(dt)||dt<0||dt>.1)throw Error('Invalid rig timestep.');
    this.time+=dt;this.revision++;
    if(this.automatic){
      this.body.x=-90+Math.sin(this.time*.6)*18;this.body.y=Math.sin(this.time*.45)*18;this.body.heading=Math.sin(this.time*.3)*.2;
      this.ship.x=75+Math.sin(this.time*.55)*16;this.ship.y=Math.sin(this.time*.7)*20;this.ship.heading=Math.sin(this.time*.4)*.55;
      this.player.x=Math.sin(this.time*1.1)*20;this.player.y=Math.cos(this.time*.9)*7;
      if(this.mode==='free')this.freeTarget={x:85+Math.sin(this.time*.7)*20,y:30+Math.sin(this.time)*25,z:40+Math.cos(this.time*.8)*15};
    }
    if(this.mode!=='free'&&distance(this.rootFor(0),this.attachmentTarget(this.mode))>RIG_REACH)this.release('Released: target moved beyond arm reach.');
    for(const arm of this.arms){
      arm.root=this.rootFor(arm.id);
      arm.target=arm.id===0?(this.mode==='free'?{...this.freeTarget}:this.attachmentTarget(this.mode)):{x:this.body.x+Math.cos(arm.id*Math.PI/4+Math.sin(this.time*.7+arm.id)*.25)*155,y:this.body.y+Math.sin(arm.id*Math.PI/4+Math.sin(this.time*.6+arm.id)*.25)*155,z:35+Math.sin(this.time+arm.id)*20};
      Object.assign(arm,solveChain({root:arm.root,target:arm.target,previous:arm.points,phase:Math.sin(this.time*1.3-arm.id)*.65*this.looseness,relaxation:1-Math.exp(-dt*6)}));
    }
  }
}
