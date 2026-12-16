import { sinkingPose } from './sinking.mjs';

export function sinkingVisual(ship) {
  return sinkingPose(ship);
}

export function waterPose(actor, now) {
  const phase = [...actor.id].reduce((value, letter) => value + letter.charCodeAt(0), 0);
  return { z: (actor.water?.swimming ? -.85 : .08) + Math.sin(now / 620 + phase) * .08, roll: Math.sin(now / 900 + phase) * .065 };
}
