import {LEVIATHAN,followHeadPath} from './leviathan.mjs';
/** Development-only staging of the actual controller, damage and shared path skin. */
export function setupLeviathanReview(world,stage){
 if(!['swimming','diving','warning','airborne','landing','impact'].includes(stage)||world.phase!=='live')throw Error('Choose a Leviathan review stage during a live local voyage.');
 const c=world.creatures.find(c=>c.serpentine),ship=world.ships[0];if(!c)throw Error('This local fixture has no path-following Leviathan.');
 world.cables=world.cables.filter(t=>t.targetId!==c.id);world.orders={};
 Object.assign(ship,{hp:ship.maxHp,vx:0,vy:0,turnRate:0,heading:0,throttle:0});
 for(const a of world.crew){world.respawnActor(a);a.input={};}
 Object.assign(c,{x:ship.x+22,y:ship.y,heading:Math.PI,courseHeading:Math.PI,nextCourseAt:world.time+120,vx:0,vy:0,z:-4,vz:0,turnRate:0,hp:c.maxHp,stamina:c.maxStamina,state:'roaming',claimedBy:null,lastBreachImpact:null});
 world.leviathans.delete(c.id);world.leviathans.add(c,world.time);
 if(stage==='swimming'||stage==='diving'){
  const state=world.leviathans.get(c.id);for(let i=1;i<=240;i++){world.time+=1/30;const t=i/240;c.x=ship.x+22-Math.sin(t*2)*10;c.y=ship.y+(1-Math.cos(t*2))*10;c.z=stage==='diving'?-4-t*10:-3-Math.sin(t*5)*1.5;followHeadPath(c,state.trail);}state.nextLeapAt=world.time+5;return;
 }
 const start=world.time;world.leviathans.begin(c,ship,start,()=>0);
 const duration=stage==='warning'?1:stage==='airborne'?LEVIATHAN.warning+LEVIATHAN.flight*.55:stage==='landing'?LEVIATHAN.warning+LEVIATHAN.flight-.15:LEVIATHAN.warning+LEVIATHAN.flight+.08;
 for(let i=1;i<=Math.ceil(duration*30);i++){world.time=start+Math.min(duration,i/30);world.stepLeviathans(1/30);}
}
