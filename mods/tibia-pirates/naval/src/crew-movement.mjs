// Shared by authoritative walking and visual prediction. No client position is sent to the server.
import {slideOnShip} from './ship-barriers.mjs';
import { heroById } from './heroes.mjs';
import {constructionStep} from './ship-construction.mjs';
export const walkingSpeed = (run, heroId) => (run ? 4.2 : 2.65) * heroById(heroId).speed;
export function locomotionFacing(actor,point,direction,input,time){
 const aiming=input.fire||time<(actor.handheld?.firedAt??-10)+.2;
 const aim=actor.gesture?.direction??(aiming&&Number.isFinite(input.aimX)&&Number.isFinite(input.aimY)?{x:input.aimX-point.x,y:input.aimY-point.y}:time<(actor.actionFacing?.until??-10)?actor.actionFacing:null);
 const facing=aim??direction;return Math.hypot(facing.x,facing.y)>.001?Math.atan2(facing.y,facing.x):actor.facing;
}

export function moveOnDeck(local, objects, dx, dy, dt, run = false, heroId,ship) {
  const length = Math.hypot(dx, dy), scale = walkingSpeed(run, heroId) * dt / Math.max(1, length);
  dx *= scale; dy *= scale;
  const before = local, result = slideOnShip(local, { x: dx, y: dy }, objects,ship); local = constructionStep(before,result.local,ship);
  return { local, blockedIds: result.blockedIds, moving: Math.hypot(local.x - before.x, local.y - before.y) > 1e-5, running: run,
    facing: length > .001 ? Math.atan2(dy, dx) : null };
}
