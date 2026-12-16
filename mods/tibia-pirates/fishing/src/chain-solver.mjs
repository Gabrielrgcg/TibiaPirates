const add=(a,b)=>({x:a.x+b.x,y:a.y+b.y,z:a.z+b.z});
const sub=(a,b)=>({x:a.x-b.x,y:a.y-b.y,z:a.z-b.z});
const mul=(p,s)=>({x:p.x*s,y:p.y*s,z:p.z*s});
const dot=(a,b)=>a.x*b.x+a.y*b.y+a.z*b.z;
const cross=(a,b)=>({x:a.y*b.z-a.z*b.y,y:a.z*b.x-a.x*b.z,z:a.x*b.y-a.y*b.x});
const length=p=>Math.hypot(p.x,p.y,p.z);
const unit=(p,fallback={x:1,y:0,z:0})=>length(p)>1e-10?mul(p,1/length(p)):mul(fallback,1/length(fallback));
const distance=(a,b)=>length(sub(a,b));
const mix=(a,b,t)=>add(mul(a,1-t),mul(b,t));
const finite=p=>p&&['x','y','z'].every(k=>Number.isFinite(p[k]));
export const RIG_SEGMENTS=28,RIG_BONE_LENGTH=8,RIG_REACH=RIG_SEGMENTS*RIG_BONE_LENGTH;

/** Circular seed has exact discrete bone lengths, including a closed root/tip loop. */
function preferredArc(root,target,count,boneLength,phase){
  const delta=sub(target,root),d=length(delta),axis=unit(delta);
  const reference=Math.abs(axis.z)<.9?{x:0,y:0,z:1}:{x:0,y:1,z:0};
  const up=unit(sub(reference,mul(axis,dot(axis,reference)))),side=cross(axis,up);
  const normal=add(mul(up,Math.cos(phase)),mul(side,Math.sin(phase)));
  let low=0,high=2*Math.PI/count;
  for(let i=0;i<48;i++){
    const a=(low+high)/2,chord=boneLength*Math.sin(count*a/2)/Math.sin(a/2);
    if(chord>d)low=a;else high=a;
  }
  const angle=(low+high)/2,radius=boneLength/(2*Math.sin(angle/2)),half=count*angle/2;
  return Array.from({length:count+1},(_,i)=>{
    const t=-half+i*angle;
    return add(root,add(mul(axis,radius*(Math.sin(t)+Math.sin(half))),mul(normal,radius*(Math.cos(t)-Math.cos(half)))));
  });
}
function limitDirection(direction,previous,maxBend){
  const cosine=Math.max(-1,Math.min(1,dot(direction,previous)));
  if(cosine>=Math.cos(maxBend))return direction;
  const tangent=unit(sub(direction,mul(previous,cosine)),unit(cross(previous,{x:0,y:0,z:1}),{x:0,y:1,z:0}));
  return add(mul(previous,Math.cos(maxBend)),mul(tangent,Math.sin(maxBend)));
}
/** Bounded FABRIK. A feasible curved seed recovers singular or nonconverging poses. */
export function solveChain({root,target,previous=null,phase=0,relaxation=.12,segments=RIG_SEGMENTS,boneLength=RIG_BONE_LENGTH,maxIterations=128}){
  if(!finite(root)||!finite(target)||!Number.isFinite(phase)||!Number.isFinite(relaxation)||relaxation<0||relaxation>1||!Number.isInteger(segments)||segments<8||!Number.isFinite(boneLength)||boneLength<=0||!Number.isInteger(maxIterations)||maxIterations<1||maxIterations>128)throw Error('Invalid chain inputs.');
  const reach=segments*boneLength,d=distance(root,target);
  if(d>=reach-1e-8){
    const direction=unit(sub(target,root)),points=Array.from({length:segments+1},(_,i)=>add(root,mul(direction,i*boneLength)));
    return {points,error:distance(points.at(-1),target),reachable:d<=reach+1e-8,iterations:0,recovered:false};
  }
  const preferred=preferredArc(root,target,segments,boneLength,phase);
  const points=previous?.length===segments+1&&previous.every(finite)?previous.map((p,i)=>mix(p,preferred[i],relaxation)):preferred.map(p=>({...p}));
  let iterations=0;
  for(;iterations<maxIterations;iterations++){
    points[segments]={...target};
    for(let i=segments-1;i>=0;i--)points[i]=add(points[i+1],mul(unit(sub(points[i],points[i+1]),sub(preferred[i],preferred[i+1])),boneLength));
    points[0]={...root};let lastDirection=null;
    for(let i=1;i<=segments;i++){
      let direction=unit(sub(points[i],points[i-1]));
      if(lastDirection)direction=limitDirection(direction,lastDirection,.9);
      points[i]=add(points[i-1],mul(direction,boneLength));lastDirection=direction;
    }
    if(distance(points.at(-1),target)<.02){iterations++;break;}
  }
  const recovered=distance(points.at(-1),target)>=.02;
  const result=recovered?preferred:points;
  result[0]={...root};
  return {points:result,error:distance(result.at(-1),target),reachable:true,iterations,recovered};
}

export function localPoint(transform,point){
  const c=Math.cos(transform.heading),s=Math.sin(transform.heading);
  return {x:transform.x+point.x*c-point.y*s,y:transform.y+point.x*s+point.y*c,z:transform.z+point.z};
}
