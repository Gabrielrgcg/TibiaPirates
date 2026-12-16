import {beginRagdoll} from './crew-aftermath.mjs';

export const KNOCKBACK=Object.freeze({strongImpulse:22,maxSpeed:30});
export const KNOCKDOWN=Object.freeze({threshold:8,recoverSpeed:2,minimumSeconds:.6,recoverLift:.2});

export function startKnockdown(world,actor,refresh=false){
  if(actor.dead||actor.flight||actor.water||actor.krakenMotion||Math.hypot(actor.knockback.x,actor.knockback.y)<=KNOCKDOWN.threshold+1e-8)return;
  if(actor.knockdown&&!refresh)return;
  actor.knockdown={since:world.time,minUntil:world.time+KNOCKDOWN.minimumSeconds};
  beginRagdoll(world,actor);world.releaseActor(actor);
  const ship=world.ships.find(s=>s.team===actor.team);
  if(ship?.refit?.owner===actor.id)world.closeRefit(ship);
}

export function recoverKnockdown(world,actor){
  if(!actor.knockdown||actor.dead||actor.flight||actor.water||actor.krakenMotion||actor.restrained)return;
  if(world.time>=actor.knockdown.minUntil&&Math.hypot(actor.knockback.x,actor.knockback.y)<KNOCKDOWN.recoverSpeed&&actor.lift<KNOCKDOWN.recoverLift){
    actor.knockdown=null;actor.ragdoll=null;
  }
}
