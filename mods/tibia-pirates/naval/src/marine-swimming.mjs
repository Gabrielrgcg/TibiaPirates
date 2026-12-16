const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const angleDelta=a=>Math.atan2(Math.sin(a),Math.cos(a));

/** Persistent courses produce gliding runs with gentle weaving, rather than
 * adding a new turn to the current heading on every physics step. */
export function swimmingCourse(c,s,time,map,ship,hooked){
  const seed=c.swimSeed??0;
  if(c.courseHeading===undefined)c.courseHeading=c.heading;
  if(time>=(c.nextCourseAt??0)){
    c.courseIndex=(c.courseIndex??0)+1;
    c.courseHeading=angleDelta(c.courseHeading+Math.sin(seed*31+c.courseIndex*2.4)*.65);
    c.nextCourseAt=time+s.courseInterval;
  }
  const margin=Math.max(40,s.length*2);
  const nearEdge=c.x<margin||c.x>map.width-margin||c.y<margin||c.y>map.height-margin;
  if(nearEdge){
    c.courseHeading=Math.atan2(map.height/2-c.y,map.width/2-c.x);
    c.nextCourseAt=time+s.courseInterval;
  }
  let desired=hooked&&!nearEdge?Math.atan2(c.y-ship.y,c.x-ship.x):c.courseHeading;
  if(hooked&&!nearEdge&&['circle','coil'].includes(s.behavior))desired+=(seed>.5?1:-1)*1.1;
  return desired+Math.sin(time*s.weaveHz*Math.PI*2+seed*Math.PI*2)*s.weaveAngle;
}

/** Add finite swimming and hydrodynamic loads. Cable impulses remain part of
 * the same rigid body; neither heading nor velocity is assigned by steering. */
export function applySwimmingForces(c,s,desired,flow,ratio,hooked,burst,load,dt){
  const fatigue=.15+.85*ratio,turnLimit=s.maxTurnRate*(.45+.55*ratio);
  const error=angleDelta(desired-c.heading),desiredTurn=clamp(error*2,-turnLimit,turnLimit);
  const angularAcceleration=s.turnAcceleration*(.3+.7*ratio);
  load.torque+=c.inertia*clamp((desiredTurn-c.turnRate)*5,-angularAcceleration,angularAcceleration);
  const cos=Math.cos(c.heading),sin=Math.sin(c.heading),ux=c.vx-flow.x,uy=c.vy-flow.y;
  const forward=ux*cos+uy*sin,lateral=-ux*sin+uy*cos;
  const limit=s.maxSpeed*(.2+.8*ratio)*(hooked?1:s.cruiseFraction);
  // Slow down into tight turns. Lateral lift bends the swimming path along
  // with the nose; anisotropic drag damps sliding through the water.
  const turnThrottle=1-.4*Math.min(1,Math.abs(error)/(Math.PI/2));
  const steering=clamp(s.mass*Math.max(0,forward)*c.turnRate,-s.maxForce*fatigue*.45,s.maxForce*fatigue*.45);
  const forceBudget=Math.sqrt(Math.max(0,(s.maxForce*fatigue)**2-steering**2));
  const pulse=1+.12*Math.sin((c.swimPhase??0)*Math.PI*2);
  const thrust=Math.min(forceBudget*(burst?1:.5),Math.max(0,limit*turnThrottle-forward)*s.mass*3*pulse);
  const along=thrust-forward*s.mass*.18*s.resistance;
  const across=steering-lateral*s.mass*s.lateralResistance;
  load.x+=cos*along-sin*across;load.y+=sin*along+cos*across;
  c.swimPhase=(c.swimPhase??0)+dt*s.tailBeatHz*(.25+.75*clamp(Math.max(0,forward)/s.maxSpeed,0,1))*(burst?1.35:1);
}
