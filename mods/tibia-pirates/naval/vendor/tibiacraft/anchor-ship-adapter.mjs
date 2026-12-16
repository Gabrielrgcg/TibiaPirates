/** Minimal ShipState facade used by the unchanged TibiaCraft anchor solver. */
export const localToWorld = (ship, p) => ({ x: ship.position.x + p.x * Math.cos(ship.heading) - p.y * Math.sin(ship.heading), y: ship.position.y + p.x * Math.sin(ship.heading) + p.y * Math.cos(ship.heading), z: ship.position.z + p.z });
export const shipPartHeading = (ship, part) => ship.heading + (part.rotation ?? 0) * Math.PI / 180;
export const shipPartDefinition = kind => ({ exterior: kind.startsWith('ship_caravel_') });
export const shipVelocity = ship => ({ x: ship.vx, y: ship.vy });
export const shipStats = ship => ({ mass: ship.mass });
