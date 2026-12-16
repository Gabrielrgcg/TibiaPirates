import {chainFrames,attachChainPart,poseSurfaceChain} from '../../naval/src/surface-chain.mjs';
const TAU=Math.PI*2,SEGMENTS=28,BONE_LENGTH=8;
export const TENTACLE_LENGTH=SEGMENTS*BONE_LENGTH;
export const tentacleRadius=u=>1.1+12.6*(1-u)**1.1;
const purple=0xff773e63,pink=0xff9482cc,underside=0xff8c577f,well=0xff513049;
export const TENTACLE_CLIPS=Object.freeze({
  idle:Object.freeze({duration:2.4,loop:true}),
  attack:Object.freeze({duration:1.8,impact:1.08,loop:false}),
});
export const TENTACLE_VARIANTS=Object.freeze([
  {id:'spiral',name:'Spiral crown',points:[[0,-7],[-8,34],[20,76],[6,118],[-25,153],[-8,181],[22,174],[17,151],[2,157]]},
  {id:'serpent',name:'Serpent rise',points:[[0,-7],[14,33],[25,70],[-12,100],[-26,135],[4,162],[32,180],[42,164],[28,157]]},
  {id:'hook',name:'Hooked lash',points:[[0,-7],[-13,32],[-17,70],[7,107],[27,146],[11,176],[-18,183],[-33,165],[-21,154]]},
].map(v=>Object.freeze({...v,points:Object.freeze(v.points.map(p=>Object.freeze(p)))})));
const windup=[[0,-7],[-6,34],[-18,75],[-38,113],[-55,150],[-58,178],[-35,193],[-10,180],[-21,161]];
const swing=[[0,-7],[14,26],[40,48],[75,66],[108,82],[140,95],[165,97],[183,87],[194,70]];
const impact=[[0,-7],[17,14],[46,19],[78,16],[108,12],[141,9],[171,5],[197,3],[222,2]];
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const add=(a,b)=>({x:a.x+b.x,y:a.y+b.y,z:a.z+b.z});
const sub=(a,b)=>({x:a.x-b.x,y:a.y-b.y,z:a.z-b.z});
const mul=(p,s)=>({x:p.x*s,y:p.y*s,z:p.z*s});
const unit=p=>mul(p,1/Math.hypot(p.x,p.y,p.z));
const smooth=t=>t*t*(3-2*t);
const variantFor=id=>{const v=TENTACLE_VARIANTS.find(v=>v.id===id);if(!v)throw Error('Unknown tentacle variant: '+id);return v;};
function controlPoints(variant,clip,time){
  const config=TENTACLE_CLIPS[clip];if(!config)throw Error('Unknown tentacle animation: '+clip);
  if(!Number.isFinite(time))throw Error('Tentacle time must be finite.');
  if(clip==='idle')return variant.points;
  const t=clamp(time/config.duration,0,1);
  const keys=[[0,variant.points],[.36,windup],[.48,swing],[.6,impact],[.69,impact],[1,variant.points]];
  const next=keys.findIndex(([at])=>at>=t);
  if(next===0)return keys[0][1];
  const [ta,a]=keys[next-1],[tb,b]=keys[next],f=smooth((t-ta)/(tb-ta));
  return a.map((p,i)=>p.map((value,j)=>value+(b[i][j]-value)*f));
}
function spline(points,u){
  const i=Math.min(points.length-2,Math.floor(u*(points.length-1))),t=u*(points.length-1)-i;
  const a=points[Math.max(0,i-1)],b=points[i],c=points[i+1],d=points[Math.min(points.length-1,i+2)];
  return b.map((v,j)=>.5*((2*v)+(-a[j]+c[j])*t+(2*a[j]-5*v+4*c[j]-d[j])*t*t+(-a[j]+3*v-3*c[j]+d[j])*t*t*t));
}
/** Arc-length chain: the planted root and bone lengths do not change as the arm curls. */
export function tentacleSkeleton(variantId,clip='idle',time=0,{rattle=1}={}){
  if(!Number.isFinite(rattle)||rattle<0||rattle>2)throw Error('Rattle must be between 0 and 2.');
  const v=variantFor(variantId),points=controlPoints(v,clip,time),dense=[],distances=[0];
  const phase=((time%TENTACLE_CLIPS.idle.duration)+TENTACLE_CLIPS.idle.duration)%TENTACLE_CLIPS.idle.duration/TENTACLE_CLIPS.idle.duration*TAU;
  for(let i=0;i<=256;i++){
    const u=i/256,[x,z]=spline(points,u),weight=u*u;
    const y=clip==='idle'?rattle*5*weight*(Math.sin(phase*2-u*7)-Math.sin(-u*7)):0;
    const sway=clip==='idle'?rattle*4*weight*(Math.sin(phase-u*5)-Math.sin(-u*5)):0;
    const p={x:x+sway,y,z};dense.push(p);
    if(i)distances.push(distances.at(-1)+Math.hypot(...Object.values(sub(p,dense[i-1]))));
  }
  const samples=[dense[0]];let cursor=1;
  for(let i=1;i<=SEGMENTS;i++){
    const distance=distances.at(-1)*i/SEGMENTS;
    while(cursor<256&&distances[cursor]<distance)cursor++;
    const f=(distance-distances[cursor-1])/(distances[cursor]-distances[cursor-1]);
    samples.push(add(dense[cursor-1],mul(sub(dense[cursor],dense[cursor-1]),f)));
  }
  const result=[{...samples[0]}];
  for(let i=1;i<samples.length;i++)result.push(add(result.at(-1),mul(unit(sub(samples[i],samples[i-1])),BONE_LENGTH)));
  return result;
}
/** Original native Surface Creator primitives, grouped by articulated arm segment. */
export function createTentacleModel(variantId='spiral'){
  const variant=variantFor(variantId),bind=tentacleSkeleton(variantId),bones=chainFrames(bind),parts=[],groups=[];
  const part=(name,bone,position,size,color)=>{
    const frame=bones[bone],p=attachChainPart(frame,position);
    parts.push({id:`tentacle:${parts.length+1}`,name,group:`bone:${bone}`,kind:'Sphere',operation:'Add',visible:true,locked:false,
      ...p,sx:size.x,sy:size.y,sz:size.z,color});
  };
  for(let i=0;i<SEGMENTS;i++){
    const u=(i+.5)/SEGMENTS,radius=tentacleRadius(u);
    groups.push({id:`bone:${i}`,name:`${i<5?'Root':i>21?'Curl':'Arm'} / segment ${String(i+1).padStart(2,'0')}`});
    part('Muscle '+(i+1),i,{x:0,y:0,z:0},{x:radius*2,y:radius*1.85,z:BONE_LENGTH+radius*1.5},purple);
    part('Inner ribbon '+(i+1),i,{x:radius*.83,y:0,z:0},{x:radius*.46,y:radius*1.32,z:BONE_LENGTH+radius*.65},underside);
    if(i%2===0&&i<26)for(const side of [-1,1]){
      const cup=Math.max(1.05,radius*.31),x=radius*.96;
      part(`Sucker rim ${i+1}/${side}`,i,{x,y:side*radius*.39,z:0},{x:cup*.8,y:cup*1.9,z:cup*1.9},pink);
      part(`Sucker well ${i+1}/${side}`,i,{x:x+cup*.35,y:side*radius*.39,z:0},{x:Math.max(.26,cup*.22),y:cup*1.15,z:cup*1.15},well);
    }
  }
  return {width:384,height:384,options:{camera:'Tibia oblique',axis:'Z',x:192,y:192,rx:0,ry:0,rz:0,scale:.77,shade:35,lightBands:8,outline:true,
    frameCount:8,newFps:12,angle:0,sweep:360,loop:true,startFrame:1,animation:'Rotation',resultName:'Kraken tentacle / '+variant.name},
    scene:{version:2,parts,groups,mirrors:[]},rig:{version:1,variant:variantId,segments:SEGMENTS,boneLength:BONE_LENGTH,bind}};
}
/** Poses an edited source model without changing its bind recipe or losing its part IDs. */
export function poseTentacle(model,{clip='idle',time=0,rattle=1}={}){
  if(model.rig?.version!==1||model.rig.segments!==SEGMENTS)throw Error('Missing tentacle rig.');
  return poseSurfaceChain(model,tentacleSkeleton(model.rig.variant,clip,time,{rattle}));
}
