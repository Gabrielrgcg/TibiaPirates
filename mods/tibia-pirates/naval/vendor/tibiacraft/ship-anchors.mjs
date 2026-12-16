// Imported TibiaCraft working-tree source SHA-256 72a892b405db615edeae709a5c10967b170954ecac1d45d9acc54f563afedcea; only the ship adapter import is changed.
import { localToWorld, shipPartDefinition, shipPartHeading, shipVelocity, shipStats,                                                } from './anchor-ship-adapter.mjs';



export const ANCHOR_RETRIEVAL_SECONDS = 15;
export const ANCHOR_EYE_HEIGHT = 1.44;
export const ANCHOR_CABLES = {
  rope: { stiffness: 420, damping: 95, breakingForce: 700 },
  chain: { stiffness: 900, damping: 150, breakingForce: 1800 },
}         ;







export const isAnchor = (part                         ) => part?.kind === 'ship_anchor_rope' || part?.kind === 'ship_anchor_chain';
export function anchorMount(ship           , part          )       {
  const center = localToWorld(ship, { x: part.coord.x + .5, y: part.coord.y + .5, z: part.coord.z + .95 });
  const a = shipPartHeading(ship, part);
  const local = a-ship.heading;
  let reach = .53;
  // Hull skirts occupy a cell outside the deck. Lead the rode through the
  // outboard hawse, and hang the anchor beyond that hull rather than inside it.
  for (let d=.6;d<=2;d+=.1) {
    const x=part.coord.x+.5+Math.sin(local)*d,y=part.coord.y+.5-Math.cos(local)*d;
    if (ship.parts.some(p=>shipPartDefinition(p.kind)?.exterior && x>=p.coord.x && x<=p.coord.x+1 && y>=p.coord.y && y<=p.coord.y+1)) reach=d+.15;
  }
  return { x: center.x + Math.sin(a) * reach, y: center.y - Math.cos(a) * reach, z: center.z };
}
export function normalizeAnchors(value         )                {
  if (!Array.isArray(value)) return [];
  const result                = [];
  const point = (p      ) => p && ['x','y','z'].every(k => Number.isFinite(p[k              ]) && Math.abs(p[k              ]) < 1e6);
  for (const a of value.slice(0, 128)                 ) {
    if (!a || ![a.shipId,a.partId].every(v => typeof v === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(v))
      || !['falling','holding','raising','broken'].includes(a.phase) || !point(a.position) || !point(a.velocity)
      || !Number.isFinite(a.length) || a.length < 0 || a.length > 40 || !Number.isFinite(a.retrieval) || a.retrieval < 0 || a.retrieval > 15
      || a.ground && (!point(a.ground) || !Object.values(a.ground).every(Number.isSafeInteger))
      || a.phase === 'holding' && !a.ground || result.some(b => b.shipId === a.shipId && b.partId === a.partId)) continue;
    result.push({ shipId:a.shipId, partId:a.partId, phase:a.phase, position:{...a.position},
      velocity:{x:Math.max(-32,Math.min(32,a.velocity.x)),y:Math.max(-32,Math.min(32,a.velocity.y)),z:Math.max(-16,Math.min(16,a.velocity.z))},
      material:a.material === 'chain' ? 'chain' : 'rope', length:a.length, tension:0, force:0, retrieval:a.retrieval,
      ...(a.ground ? {ground:{...a.ground}} : {}) });
  }
  return result;
}

/** Seabed reaction reaches the ship through a tension-only elastic/damped rode.
 * Game vertical levels are half a horizontal tile, as in the harpoon solver.
 * Anchor mass stays constant; the dramatic braking comes from cable force. */
export class ShipAnchorSystem {
           states               ;
           forces = new Map              ();
           torques = new Map                ();
           world            ;
           ships            ;
  constructor(world            , ships            , saved          ) { this.world=world;this.ships=ships;this.states = normalizeAnchors(saved); }
  get(ref           ) { return this.states.find(a => a.shipId === ref.shipId && a.partId === ref.partId); }
  activate(ref           )          {
    const ship = this.ships.get(ref.shipId), part = ship?.parts.find(p => p.id === ref.partId);
    if (!ship || !isAnchor(part) || ship.phase !== 'sailing') return false;
    const state = this.get(ref);
    if (state) {
      if (state.phase === 'raising' || state.phase === 'broken') return false;
      state.phase = 'raising'; state.retrieval = 0; state.ground = undefined; return true;
    }
    if (this.states.length>=128) return false;
    const mount = anchorMount(ship, part ), v = shipVelocity(ship);
    this.states.push({ ...ref, phase:'falling', material:part .kind.endsWith('chain') ? 'chain' : 'rope',
      position:{...mount,z:mount.z-ANCHOR_EYE_HEIGHT}, velocity:{...v,z:0}, length:1, tension:0, force:0, retrieval:0 });
    return true;
  }
  cut(ref           )          { const a=this.get(ref); if (!a || a.phase === 'broken') return false; a.phase='broken';a.tension=a.force=0;return true; }
  replace(ref           )          { const a=this.get(ref);if (a?.phase !== 'broken') return false;this.states.splice(this.states.indexOf(a),1);return true; }
  step(dt        )       {
    this.forces.clear();this.torques.clear();
    if (!Number.isFinite(dt) || dt<=0) return;
    dt=Math.min(dt,.25);
    for (let i=this.states.length-1;i>=0;i--) {
      const a=this.states[i] ,ship=this.ships.get(a.shipId),part=ship?.parts.find(p=>p.id===a.partId);
      if (!ship || !isAnchor(part) || ship.phase !== 'sailing') { this.states.splice(i,1);continue; }
      if (a.phase === 'broken') continue;
      const mount=anchorMount(ship,part ), velocity=shipVelocity(ship);
      if (a.phase === 'raising') {
        const remaining=ANCHOR_RETRIEVAL_SECONDS-a.retrieval;
        a.retrieval=Math.min(15,a.retrieval+dt);
        if (a.retrieval>=15-1e-8) {this.states.splice(i,1);continue;}
        const f=Math.min(1,dt/Math.max(dt,remaining));
        a.position.x+=(mount.x-a.position.x)*f;a.position.y+=(mount.y-a.position.y)*f;a.position.z+=(mount.z-ANCHOR_EYE_HEIGHT-a.position.z)*f;
        a.length=Math.hypot(mount.x-a.position.x,mount.y-a.position.y,(mount.z-a.position.z-ANCHOR_EYE_HEIGHT)*.5)+.1;
        a.tension=a.force=0;continue;
      }
      if (a.ground && this.world.hasBlockData(a.ground) && !this.world.isSolid(a.ground)) {a.ground=undefined;a.phase='falling';}
      if (a.phase === 'falling') {
        const steps=Math.max(1,Math.ceil(dt/.016));
        for (let j=0;j<steps;j++) {
          const h=dt/steps;a.velocity.z=Math.max(-8,a.velocity.z-12*h);
          const next={x:a.position.x+a.velocity.x*h,y:a.position.y+a.velocity.y*h,z:a.position.z+a.velocity.z*h};
          const block={x:Math.floor(next.x),y:Math.floor(next.y),z:Math.floor(next.z)};
          // Unloaded seabed is never treated as a valid attachment.
          if (!this.world.hasBlockData(block)) {
            void this.world.ensureChunk({x:Math.floor(block.x/16),y:Math.floor(block.y/16),z:Math.floor(block.z/16)}).catch(()=>undefined);
            a.velocity={x:0,y:0,z:0};break;
          }
          if (this.world.isSolid(block)) {
            a.position.z=block.z+1.08;a.ground=block;a.phase='holding';a.velocity={x:0,y:0,z:0};
            a.length=Math.min(40,Math.hypot(mount.x-a.position.x,mount.y-a.position.y,(mount.z-a.position.z-ANCHOR_EYE_HEIGHT)*.5)+.025);break;
          }
          a.position=next;a.velocity.x*=Math.exp(-h*2);a.velocity.y*=Math.exp(-h*2);
        }
      }
      const dx=a.position.x-mount.x,dy=a.position.y-mount.y,dz=(a.position.z+ANCHOR_EYE_HEIGHT-mount.z)*.5;
      const distance=Math.hypot(dx,dy,dz),length=Math.max(.001,distance);
      if (a.phase === 'falling') a.length=Math.min(40,Math.max(a.length,distance+.05));
      const stretch=Math.max(0,distance-a.length),cfg=ANCHOR_CABLES[a.material];
      const radial=((a.velocity.x-velocity.x)*dx+(a.velocity.y-velocity.y)*dy+a.velocity.z*.5*dz)/length;
      const mass=Math.max(.1,shipStats(ship).mass);
      const demand=stretch>0 ? Math.max(0,cfg.stiffness*stretch+cfg.damping*radial) : 0;
      if (demand>=cfg.breakingForce) {a.phase='broken';a.tension=1;a.force=0;continue;}
      a.force=demand/(1+cfg.damping*dt/mass+cfg.stiffness*dt*dt/mass);a.tension=demand/cfg.breakingForce;
      const fx=dx/length*a.force,fy=dy/length*a.force;
      const f=this.forces.get(ship.id)??{x:0,y:0};f.x+=fx;f.y+=fy;this.forces.set(ship.id,f);
      const center=localToWorld(ship,{x:ship.pivot?.x??8,y:ship.pivot?.y??8,z:0});
      this.torques.set(ship.id,(this.torques.get(ship.id)??0)+(mount.x-center.x)*fy-(mount.y-center.y)*fx);
      if (a.phase === 'falling') {a.velocity.x-=fx/25*dt;a.velocity.y-=fy/25*dt;a.velocity.z-=dz/length*a.force/25*dt*2;}
    }
  }
}
