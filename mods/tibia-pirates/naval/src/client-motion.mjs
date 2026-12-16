import {actorFloor} from './actor-floors.mjs';
import { clamp, deckHeight, shipObjects,localToWorld,worldToLocal } from './naval-core.mjs';
import {BodyIndex,BodyMover} from './body-collision.mjs';
import {LAND_BODY} from './land-world.mjs';
import {GRAVITY} from './ballistics.mjs';
import { deckContains } from './deck-geometry.mjs';
import { deckGoal, planDeckPath } from './navigation.mjs';
import { moveOnDeck, walkingSpeed,locomotionFacing } from './crew-movement.mjs';
import {slideOnShip} from './ship-barriers.mjs';
import {heroSpeed,hasBuff} from './hero-buffs.mjs';

export const stationZoom = (zoom, kind, reloading = false) => zoom / (kind === 'helm' ? 1.5 : kind === 'lookout' ? 2.5 : 1)
  * (reloading && ['cannon', 'harpoon'].includes(kind) ? 1.22 : 1);
// Render scale is reciprocal to zoom-out: 0.6× is closer and 1.2× is wider than the 1× default.
export const CAMERA = Object.freeze({ zoom: 1, minimum: 1 / 1.2, maximum: 1 / .6, followRate: 18, zoomRate: 16 });
export const scrollZoom = (zoom, deltaY) => clamp(zoom * Math.exp(-deltaY * .001), CAMERA.minimum, CAMERA.maximum);

/** A monotonic render clock with a small delay that grows when packet arrival becomes uneven. */
export class SnapshotBuffer {
  constructor() { this.reset(); }
  reset() { this.snapshots = []; this.intervals = []; this.time = null; this.lastFrame = null; this.jitter = 0; this.delay = 1 / 30; }
  push(state, received) {
    const previous = this.snapshots.at(-1);
    if (previous && state.time < previous.state.time) this.reset(); // A new watch.
    else if (previous && state.time > previous.state.time) {
      const interval=state.time-previous.state.time;
      this.intervals.push(interval);if(this.intervals.length>12)this.intervals.shift();
      const sorted=[...this.intervals].sort((a,b)=>a-b),cadence=clamp(sorted[Math.floor(sorted.length/2)],1/30,.15);
      const variation = Math.abs((received - previous.received) / 1000 - interval);
      this.jitter += (variation - this.jitter) * .15;
      this.delay = clamp(cadence + this.jitter * 2, cadence, .15);
    }
    // Replace same-tick updates (e.g. fittings), retaining the original arrival clock.
    if (this.snapshots.at(-1)?.state.time === state.time) this.snapshots.at(-1).state = state;
    else this.snapshots.push({ state, received });
    if (this.snapshots.length > 32) this.snapshots.shift();
  }
  sample(now) {
    const latest = this.snapshots.at(-1); if (!latest) return null;
    if (this.time === null) { this.time = latest.state.time - this.delay; this.lastFrame = now; }
    const elapsed = (now - this.lastFrame) / 1000;
    if (elapsed > .25 || latest.state.time - this.time > .5) this.time = Math.max(this.time, latest.state.time - this.delay);
    const dt = elapsed > .25 ? 0 : clamp(elapsed, 0, .1); this.lastFrame = now;
    const target = latest.state.time + Math.min(.1, Math.max(0, (now - latest.received) / 1000)) - this.delay;
    this.time = Math.min(latest.state.time, this.time + dt * clamp(1 + (target - this.time - dt) * 4, .9, 1.15));
    while (this.snapshots.length > 2 && this.snapshots[1].state.time <= this.time) this.snapshots.shift();
    const before = this.snapshots[0].state, state = this.snapshots[1]?.state ?? before;
    const alpha = state.time > before.time ? clamp((this.time - before.time) / (state.time - before.time), 0, 1) : 1;
    return { before, state, alpha, time: before.time + (state.time - before.time) * alpha };
  }
}

export function interpolateProjectiles(before, state, alpha) {
  const old = new Map(before.projectiles.map(shell => [shell.id, shell]));
  const time = before.time + (state.time - before.time) * alpha;
  const result = state.projectiles.filter(shell => state.time - shell.age <= time + 1e-7).map(shell => {
    const previous = old.get(shell.id);
    // A freshly fired shell can be reconstructed back to its actual muzzle, never before birth.
    const seconds = Math.min(shell.age, Math.max(0, state.time - before.time) * (1 - alpha));
    const elapsed=Math.max(0,time-before.time);
    return { ...shell, z: previous ? previous.z+previous.vz*elapsed-GRAVITY*elapsed*elapsed/2 : shell.z - shell.vz * seconds - GRAVITY*seconds*seconds/2,
      vz: previous ? previous.vz-GRAVITY*elapsed : shell.vz+GRAVITY*seconds,
      x: previous ? previous.x + (shell.x - previous.x) * alpha : shell.x - shell.vx * seconds,
      y: previous ? previous.y + (shell.y - previous.y) * alpha : shell.y - shell.vy * seconds,
      age: previous ? previous.age + (shell.age - previous.age) * alpha : shell.age - seconds };
  });
  if (alpha < 1) for (const shell of before.projectiles) if (!state.projectiles.some(next => next.id === shell.id)) {
    const seconds = Math.min(state.time - before.time, shell.ttl - shell.age) * alpha;
    if (seconds >= shell.ttl - shell.age) continue;
    result.push({ ...shell, x: shell.x + shell.vx * seconds, y: shell.y + shell.vy * seconds, z:shell.z+shell.vz*seconds-GRAVITY*seconds*seconds/2,vz:shell.vz-GRAVITY*seconds,age: shell.age + seconds });
  }
  return result;
}

const controls = input => ({ moveX: clamp(input.moveX || 0, -1, 1), moveY: clamp(input.moveY || 0, -1, 1), run: Boolean(input.run),fire:Boolean(input.fire),aimX:Number.isFinite(input.aimX)?input.aimX:null,aimY:Number.isFinite(input.aimY)?input.aimY:null });
const copyActor = actor => ({ ...actor, local: { ...actor.local },worldPosition:actor.worldPosition?{...actor.worldPosition}:null, destination: actor.destination ? { ...actor.destination } : null, path: [] });

/** Replays local input after the server's consumed command time, then eases small corrections. */
export class LocalWalker {
  constructor() { this.history = []; this.commands = new Map(); this.input = controls({}); this.error = { x: 0, y: 0 }; }
  collideBody(actor,start,end){
    if(!this.bodyMover)return end;
    const body={id:actor.id,floor:actorFloor(actor,start),point:start,radius:LAND_BODY.radius,height:LAND_BODY.height};
    return this.bodyMover.move(body,start,end,{validated:true});
  }
  setInput(input, now) {
    if(input.cancelWalk||input.fire||input.jump||input.jumpTap)this.cancelRoute();
    this.advance(now);
    const next = controls(input), target = input.cancelWalk||input.fire||input.jump||input.jumpTap?null:input.walkTarget;
    if (next.moveX === this.input.moveX && next.moveY === this.input.moveY && next.run === this.input.run && next.fire===this.input.fire&&next.aimX===this.input.aimX&&next.aimY===this.input.aimY && !target) return;
    this.input = next; this.history.push({ at: now, input: next, target });
    if (target && this.actor && this.ship) { this.routeCancelled = false; this.cancelSequence = null; this.destination(this.actor, target); }
    while (this.history.length > 1 && this.history[1].at < now - 2000) this.history.shift();
  }
  sent(sequence, now, input = {}) {
    this.commands.set(sequence, now);
    if (input.cancelWalk) this.cancelSequence = sequence;
    const target = this.history.findLast(event => event.target && event.sequence === undefined);
    if (target && ((input.landTarget?.surfaceId===target.target.surfaceId&&input.landTarget?.x===target.target.x&&input.landTarget?.y===target.target.y)||(input.walkToX === target.target.x && input.walkToY === target.target.y))) target.sequence = sequence;
    if (this.commands.size > 128) this.commands.delete(this.commands.keys().next().value);
  }
  cancelRoute() {
    this.land?.cancelRoute('prediction');this.landPlan=null;
    if(this.actor){this.actor.landRouteJob=null;this.actor.landRouting=false;}
    if (this.actor) { this.actor.destination = this.actor.landDestination = null; this.actor.path = this.actor.landPath = []; this.actor.moving = false; }
    this.history = this.history.filter(event => !event.target);
    this.routeCancelled = true; this.cancelSequence = null;
  }
  destination(actor, target) {
    if(target.space==='land'&&this.land&&actor.terrainSupport){
      let plan=this.landPlan;if(!plan||plan.revision!==this.land.navigationRevision||plan.goal.x!==target.x||plan.goal.y!==target.y||plan.goal.z!==target.z){this.land.cancelRoute('prediction');plan=this.landPlan={goal:target,revision:this.land.navigationRevision,path:[],job:this.land.requestRoute('prediction',actor.worldPosition,target)};}
      actor.landDestination=target;actor.landPath=plan.path;actor.landRouteJob=plan.job;return;
    }
    const objects = this.objects ?? shipObjects(this.ship);
    actor.destination = deckGoal({...target,...(this.ship.layout?.construction&&target.z===undefined?{z:actor.local.z??.85}:{})}, objects, this.ship);
    actor.path = actor.destination ? planDeckPath(actor.local, actor.destination, objects, this.ship) : [];
    if (!actor.path.length) actor.destination = null;
  }
  movable(actor = this.actor, input = this.input) {
    if (!actor || actor.flight||actor.terrainSupport&&!this.land||actor.restrained||actor.supportShipId&&actor.supportShipId!==this.ship?.id||actor.dead || actor.knockdown || actor.water || actor.krakenGrab || actor.krakenMotion || this.phase !== 'live' || !actor.terrainSupport&&(this.ship?.phase !== 'sailing' || this.ship.refit) || (actor.acknowledgedInput?.elapsed ?? 0) > .65
      || Math.hypot(actor.knockback?.x ?? 0, actor.knockback?.y ?? 0) > .02) return false;
    if(actor.lookout)return false;
    return !actor.stationId || Math.hypot(input.moveX,input.moveY)>.01;
  }
  step(actor, input, seconds) {
    if (seconds <= 0 || !this.movable(actor, input)) return;
    actor.stationId = null;
    if(actor.terrainSupport){
      const factor=heroSpeed(actor,this.worldTime??0)*(hasBuff(actor,'slow',this.worldTime??0)?.6:1);
      let x=input.moveX,y=input.moveY,speed=walkingSpeed(input.run,actor.heroId)*factor;
      if(Math.hypot(x,y)>.01){this.land.cancelRoute('prediction');this.landPlan=null;actor.landRouteJob=null;actor.landPath=[];actor.landDestination=null;}
      else if(actor.landDestination){if(actor.landRouteJob?.done){actor.landPath=actor.landRouteJob.path;actor.landRouteJob=null;if(this.landPlan){this.landPlan.path=actor.landPath;this.landPlan.job=null;}}while(actor.landPath?.length&&Math.hypot(actor.landPath[0].x-actor.worldPosition.x,actor.landPath[0].y-actor.worldPosition.y)<.08)actor.landPath.shift();const goal=actor.landPath?.[0];if(goal){const dx=goal.x-actor.worldPosition.x,dy=goal.y-actor.worldPosition.y,n=Math.hypot(dx,dy);x=dx/Math.max(n,.001);y=dy/Math.max(n,.001);speed=Math.min(speed,n/Math.max(seconds,.001));}}
      const result=this.land.move({...actor.worldPosition,...(actor.groundSurface?.floor===undefined?{}:{floor:actor.groundSurface.floor})},{x,y},seconds,speed,{climbFrom:actor.terrainSupport});
      const clipped=this.collideBody(actor,actor.worldPosition,result.point);
      if(clipped!==result.point){const support=this.land.support(clipped);result.point={...clipped,z:support?.z??clipped.z};const distance=Math.hypot(clipped.x-actor.worldPosition.x,clipped.y-actor.worldPosition.y);result.moving=distance>LAND_BODY.skin*2;result.speed=distance/seconds;}
      if(result.support){actor.terrainSupport=result.support.id;actor.groundSurface={id:result.support.id,floor:result.support.floor};}
      actor.worldPosition={x:result.point.x,y:result.point.y,z:result.point.z};actor.moving=result.moving;actor.running=result.moving&&input.run;actor.moveSpeed=result.speed;actor.landLoading=result.loading;
      actor.facing=locomotionFacing(actor,actor.worldPosition,{x,y},input,this.worldTime??0);
      return;
    }
    for (let remaining = seconds; remaining > 1e-7; remaining -= 1 / 120) {
      const dt = Math.min(remaining, 1 / 120);
      if (!deckContains(actor.local, this.ship)) break; // Death and overboard transitions belong to the server.
      const cos = Math.cos(this.ship.heading), sin = Math.sin(this.ship.heading);
      let dx = input.moveX * cos + input.moveY * sin, dy = -input.moveX * sin + input.moveY * cos;
      if (Math.hypot(dx, dy) > .01) { actor.destination = null; actor.path = []; }
      else if (actor.destination) {
        while (actor.path.length && Math.hypot(actor.path[0].x - actor.local.x, actor.path[0].y - actor.local.y) < .08) actor.path.shift();
        const goal = actor.path[0];
        if (!goal) { actor.destination = null; actor.moving = false; break; }
        dx = goal.x - actor.local.x; dy = goal.y - actor.local.y;
        const distance = Math.hypot(dx, dy), scale = Math.min(1, distance / (walkingSpeed(input.run, actor.heroId) * dt)) / distance;
        dx *= scale; dy *= scale;
      }
      const factor=heroSpeed(actor,this.worldTime??0)*(hasBuff(actor,'slow',this.worldTime??0)?.6:1);
      const result = moveOnDeck(actor.local, this.objects, dx, dy, dt*factor, input.run, actor.heroId,this.ship);
      if(this.bodyMover){const from={...localToWorld(this.ship,actor.local),z:deckHeight(actor.local,this.ship)+(this.ship.heave??0)},to={...localToWorld(this.ship,result.local),z:deckHeight(result.local,this.ship)+(this.ship.heave??0)},p=this.collideBody(actor,from,to);result.local={...result.local,...worldToLocal(this.ship,p),z:p.z-(this.ship.heave??0)};result.moving=Math.hypot(p.x-from.x,p.y-from.y)>LAND_BODY.skin*2;}
      Object.assign(actor, result); actor.facing = result.facing === null ? this.facing ?? 0 : result.facing + this.ship.heading;
      this.facing = actor.facing; actor.z = deckHeight(actor.local, this.ship) + (actor.lift ?? 0);
    }
  }
  advance(now) {
    if (this.now === undefined) { this.now = now; return; }
    now = Math.max(this.now, now); // rAF timestamps can precede an input event handled in the same frame.
    const dt = clamp((Math.min(now, (this.received ?? now) + 250) - this.now) / 1000, 0, .1);
    if(this.land&&this.routeNow!==now){this.routeNow=now;this.land.advanceRoutes(8);}
    if (this.actor) this.step(this.actor, this.input, dt);
    if(this.actor?.terrainSupport&&now>(this.received??now)+650)this.actor.moving=this.actor.running=false;
    const decay = Math.exp(-dt * 18); this.error.x *= decay; this.error.y *= decay; this.now = now;
  }
  update(state, selected, now) {
    this.worldTime=state.time;
    this.advance(now);
    const authority = state.crew.find(actor => actor.id === selected), ship = state.ships.find(ship => ship.team === authority?.team);
    if(state.mode==='pirates-world'){
      this.bodyIndex??=new BodyIndex();this.bodyIndex.clear();
      this.bodyMover??=new BodyMover(this.bodyIndex,{push:false,constrain:(_b,from,to)=>{
        const dx=to.x-from.x,dy=to.y-from.y,distance=Math.hypot(dx,dy);if(distance<1e-9)return to;
        if(this.actor?.terrainSupport)return this.land.move(from,{x:dx/distance,y:dy/distance},1,distance).point;
        const local=worldToLocal(this.ship,from),end=worldToLocal(this.ship,to),r=moveOnDeck({...local,z:from.z-(this.ship.heave??0)},this.objects,(end.x-local.x)/distance,(end.y-local.y)/distance,distance/walkingSpeed(false,this.actor?.heroId),false,this.actor?.heroId,this.ship);return {...localToWorld(this.ship,r.local),z:deckHeight(r.local,this.ship)+(this.ship.heave??0)};
      }});
      for(const c of state.crew)if(c.id!==selected&&!c.dead&&!c.water&&!(c.hp<=0)){
        const s=state.ships.find(s=>s.id===c.supportShipId)??state.ships.find(s=>s.team===c.team),local=c.supportLocal??c.local;
        const point=c.flight??c.worldPosition??(s?{...localToWorld(s,local),z:deckHeight(local,s)+(s.heave??0)}:null);
        if(point)this.bodyIndex.set({id:c.id,floor:actorFloor(c,point),point,radius:LAND_BODY.radius,height:LAND_BODY.height,fixed:true});
      }
    }else{this.bodyIndex=this.bodyMover=null;}
    if (!authority || !ship) { this.actor = null; return; }
    const old = this.actor, oldShip = this.ship, oldTime = this.serverTime;
    const oldPoint=old?.terrainSupport?old.worldPosition:old?.local,authorityPoint=authority.terrainSupport?authority.worldPosition:authority.local;
    const displayed = oldPoint ? { x: oldPoint.x + this.error.x, y: oldPoint.y + this.error.y } : authorityPoint;
    const continuous = old?.id === authority.id && old.team === authority.team && old.heroId === authority.heroId && old.deathTime === authority.deathTime
      && old.dead === authority.dead && Boolean(old.terrainSupport)===Boolean(authority.terrainSupport)&&old.groundSurface?.floor===authority.groundSurface?.floor&&old.hp === authority.hp && oldShip?.hardwareRevision === ship.hardwareRevision && state.time >= (oldTime ?? 0)
      && Math.hypot(ship.x - (oldShip?.x ?? ship.x), ship.y - (oldShip?.y ?? ship.y)) < 10;
    if (!this.objects || oldShip?.id !== ship.id || oldShip?.hardwareRevision !== ship.hardwareRevision) this.objects = shipObjects(ship);
    this.ship = ship; this.phase = state.phase; this.received = now; this.serverTime = state.time;
    if(!continuous){this.land?.cancelRoute('prediction');this.landPlan=null;}
    this.actor = copyActor(authority); this.facing = authority.facing;
    if (!continuous) { this.history = [{ at: now, input: this.input }]; this.commands.clear(); }
    const ack = authority.acknowledgedInput, sentAt = this.commands.get(ack?.sequence);
    if (this.cancelSequence !== null && this.cancelSequence !== undefined && (ack?.sequence ?? 0) >= this.cancelSequence) { this.routeCancelled = false; this.cancelSequence = null; }
    if (authority.destination && !this.routeCancelled) this.destination(this.actor, authority.destination);
    else this.actor.destination = null;
    if(authority.landDestination&&!this.routeCancelled&&this.land)this.destination(this.actor,{...authority.landDestination,space:'land'});
    else{this.actor.landDestination=null;this.land?.cancelRoute('prediction');this.landPlan=null;}
    // Older hosts remain playable; their prediction is deliberately limited to one tick.
    let from = clamp(sentAt === undefined ? now - 1000 / 30 : sentAt + ack.elapsed * 1000, now - 250, now);
    const pendingTarget = this.history.findLast(event => event.target && (event.sequence ?? Infinity) > (ack?.sequence ?? 0));
    if (pendingTarget) {
      from = Math.max(now - 250, Math.min(from, pendingTarget.at));
      this.destination(this.actor, pendingTarget.target);
    }
    let at = from, input = this.history.findLast(event => event.at <= from)?.input ?? controls({});
    if (this.movable()) {
      for (const event of this.history) if (event.at > from && event.at <= now) {
        this.step(this.actor, input, (event.at - at) / 1000); at = event.at; input = event.input;
        if (event.target) this.destination(this.actor, event.target);
      }
      this.step(this.actor, input, (now - at) / 1000);
    }
    const point=this.actor.terrainSupport?this.actor.worldPosition:this.actor.local;
    const distance = Math.hypot(displayed.x - point.x, displayed.y - point.y);
    this.error = continuous && this.movable() && distance < .75 ? { x: displayed.x - point.x, y: displayed.y - point.y } : { x: 0, y: 0 };
    for (const sequence of this.commands.keys()) if (sequence < (ack?.sequence ?? 0)) this.commands.delete(sequence);
  }
  sample(now) {
    this.advance(now); if (!this.actor) return null;
    if(this.actor.terrainSupport){
      if(!this.land)return this.actor;
      const distance=Math.hypot(this.error.x,this.error.y),worldPosition=distance?this.land.move({...this.actor.worldPosition,...(this.actor.groundSurface?.floor===undefined?{}:{floor:this.actor.groundSurface.floor})},{x:this.error.x/distance,y:this.error.y/distance},1,distance).point:{...this.actor.worldPosition};
      return {...this.actor,worldPosition};
    }
    // Reconciliation must never visually drag the feet through a physical fitting.
    const local = slideOnShip(this.actor.local, this.error, this.objects,this.ship).local;
    return { ...this.actor, local };
  }
}

export class HudSchedule {
  constructor() { this.next = 0; this.key = null; this.dirty = true; }
  invalidate(key) { if (key !== this.key) { this.key = key; this.dirty = true; } }
  consume(now) { if (!this.dirty && now < this.next) return false; this.dirty = false; this.next = now + 100; return true; }
}
