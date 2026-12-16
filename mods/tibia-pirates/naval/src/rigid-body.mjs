/** Planar rigid-body loads, independent of ships, AI and rendering. Velocities are at the centre of mass. */
export const createLoad = () => ({ x: 0, y: 0, torque: 0 });
export function worldCenterOfMass(body) {
  const p = body.centerOfMass ?? { x: 0, y: 0 }, c = Math.cos(body.heading), s = Math.sin(body.heading);
  return { x: body.x + p.x * c - p.y * s, y: body.y + p.x * s + p.y * c };
}
export function pointVelocity(body, point) {
  const center = worldCenterOfMass(body), omega = body.turnRate;
  return { x: body.vx - omega * (point.y - center.y), y: body.vy + omega * (point.x - center.x) };
}
export function addForceAtPoint(load, body, force, point = worldCenterOfMass(body)) {
  const center = worldCenterOfMass(body);
  load.x += force.x; load.y += force.y;
  load.torque += (point.x - center.x) * force.y - (point.y - center.y) * force.x;
  return load;
}
export function integrateLoad(body, load, dt) {
  body.vx += load.x / body.mass * dt; body.vy += load.y / body.mass * dt;
  body.turnRate += load.torque / body.inertia * dt;
}
