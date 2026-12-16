import { shipClass } from './ship-classes.mjs';
import {MOTOR_THRUST} from './ship-propulsion.mjs';
import { canReachObject,interactionTarget } from './interaction.mjs';
import { heroById } from './heroes.mjs';

const radians = Math.PI / 180;
export const ROWING = Object.freeze({ restTilt: 24 * radians, cone: 14 * radians, frequency: .75, force: MOTOR_THRUST*Math.PI, averageForce:MOTOR_THRUST });

// A cone about the resting shaft gives BOTH tips true circular paths. The
// rowlock at (0,0,0) never translates; the handle follows the opposite circle.
export function oarPose(phase = 0, effort = 0) {
  const cone = ROWING.cone * effort, tilt = ROWING.restTilt;
  const x = Math.cos(cone) * Math.cos(tilt) + Math.sin(cone) * Math.sin(phase) * Math.sin(tilt);
  const y = Math.sin(cone) * Math.cos(phase);
  const z = -Math.cos(cone) * Math.sin(tilt) + Math.sin(cone) * Math.sin(phase) * Math.cos(tilt);
  return { yaw: Math.atan2(y, x), pitch: Math.atan2(-z, Math.hypot(x, y)) };
}
export function oarEndpoint(length, { yaw, pitch }) {
  if (length === 0) return { x: 0, y: 0, z: 0 };
  return { x: length * Math.cos(pitch) * Math.cos(yaw), y: length * Math.cos(pitch) * Math.sin(yaw), z: -length * Math.sin(pitch) };
}
export function oarModelAtPose(model, pose) {
  return { ...model, scene: { ...model.scene, parts: model.scene.parts.filter(p => p.group !== 'rowlock') },
    options: { ...model.options, ry: pose.pitch / radians, rz: pose.yaw / radians } };
}
export function oarLockModel(model) {
  return { ...model, scene: { ...model.scene, parts: model.scene.parts.filter(p => p.group === 'rowlock') }, options: { ...model.options, ry: 0, rz: 0 } };
}

// Mount in a clear gap on each straight rail. Saved/custom decks are inspected
// locally; no shipyard schema, unlock, or saved layout is changed.
export function oarStations(ship, objects, walkable) {
  const cls = shipClass(ship), size = cls.id === 'wooden-boat' ? 'small' : 'large';
  const decks = ship?.layout?.version === 2 ? ship.layout.structures.filter(p => p.kind === 'deck' && p.z < 1) : null;
  const stations = [];
  for (const side of [-1, 1]) {
    const candidates = decks ? decks.filter(p => !decks.some(q => q.x === p.x && side * q.y > side * p.y)).map(p => ({ x: p.x, y: p.y + side * .65 }))
      : [-1, 1, -.75, .75, -.5, .5, -1.5, 1.5].map(x => ({ x, y: side * (cls.beam / 2 + .15) }));
    const preferredX=Number.isFinite(ship?.layout?.oarX)?ship.layout.oarX:-1;
    candidates.sort((a, b) => Math.abs(a.x-preferredX) - Math.abs(b.x-preferredX));
    for (const pivot of candidates) {
      const handle = size === 'small' ? 28 / 32 : 38 / 32;
      const interactionPoint = { x: pivot.x, y: pivot.y - side * handle * Math.cos(ROWING.restTilt) };
      const stand = [0, .35, -.35, .5, -.5].map(dx => ({ x: interactionPoint.x + dx, y: interactionPoint.y - side * .45 })).find(p => walkable(p, objects, ship));
      if (!stand || !walkable(interactionPoint, objects, ship)) continue;
      const name = side < 0 ? 'port' : 'starboard';
      stations.push({ id: 'oar-' + name, kind: 'oar', model: 'oar-' + size, label: `${size === 'small' ? 'Small' : 'Large'} oar · ${name}`,
        x: pivot.x, y: pivot.y, z: .85, pivotZ: 1.35, rotation: side * 90, solid: .12, side: name, stand, interactionPoint });
      break;
    }
  }
  return stations;
}

/** E is a held action at the highlighted handle, rather than a latched station toggle. */
export function stepHeldOar(world,actor,ship,input,objects){
  const target=input.useHeld&&!input.leaveStation&&Math.hypot(input.moveX??0,input.moveY??0)<=.01?interactionTarget(actor,ship,world,objects,input.targetId):null;
  const held=target?.kind==='oar'&&!target.busy;
  if(actor.oarHeldId&&(!held||actor.oarHeldId!==target.id)){
    if(actor.stationId===actor.oarHeldId){actor.stationId=null;actor.walking=true;}actor.oarHeldId=null;
  }
  if(!held)return false;
  if(actor.stationId!==target.id&&!world.interact(actor.playerId,target.id))return false;
  actor.oarHeldId=target.id;actor.pendingInteraction=null;input.row=true;input.fire=false;return true;
}
const TAU=Math.PI*2;
// Integral of the drive half-cycle; exact averaging makes impulse independent of tick size.
function driveIntegral(phase){const cycles=Math.floor(phase/TAU),p=phase-cycles*TAU;return cycles*2+(p<=Math.PI/2?Math.sin(p):p<=Math.PI*1.5?1:2+Math.sin(p));}
export function stepOars(ship, objects, crew, time, dt, live = true) {
  const previous=new Map((ship.oars??[]).map(o=>[o.id,o])),phase=(ship.oars??[]).find(o=>o.active)?.phase??0,advance=Math.max(0,dt)*ROWING.frequency*TAU;
  const stroke=advance>0?Math.max(0,(driveIntegral(phase+advance)-driveIntegral(phase))/advance):Math.max(0,Math.cos(phase)),drivers=[];
  ship.oars=objects.filter(o=>o.kind==='oar').map(oar=>{
    const state=previous.get(oar.id)??{id:oar.id,phase:0,effort:0};
    const actor=crew.find(c=>c.team===ship.team&&c.stationId===oar.id&&!c.dead&&!c.bot&&!c.flight&&!c.restrained&&(!c.supportShipId||c.supportShipId===ship.id));
    state.active=Boolean(live&&ship.phase==='sailing'&&!ship.refit&&actor&&canReachObject(actor,oar,ship)&&time-actor.inputTime<.65&&(actor.input.row||actor.oarHeldId===oar.id&&actor.input.useHeld));
    state.effort+=((state.active?1:0)-state.effort)*Math.min(1,dt*10);
    state.force=state.active?ROWING.force*heroById(actor.heroId).rowForce*stroke:0;
    if(state.active){state.phase=phase+advance;drivers.push({state,oar});}
    return state;
  });
  // Paired rowers share a stroke and balance their combined power about the actual centre of mass.
  const port=drivers.find(d=>d.oar.side==='port'),starboard=drivers.find(d=>d.oar.side==='starboard');
  if(port&&starboard){const total=port.state.force+starboard.state.force,span=starboard.oar.y-port.oar.y;
    if(span>0){const share=Math.max(0,Math.min(1,(starboard.oar.y-(ship.centerOfMass?.y??0))/span));port.state.force=total*share;starboard.state.force=total-port.state.force;}
  }
}
