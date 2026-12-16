const add=(a,b)=>({x:a.x+b.x,y:a.y+b.y,z:a.z+b.z}),sub=(a,b)=>({x:a.x-b.x,y:a.y-b.y,z:a.z-b.z});
const mul=(p,s)=>({x:p.x*s,y:p.y*s,z:p.z*s}),dot=(a,b)=>a.x*b.x+a.y*b.y+a.z*b.z;
const cross=(a,b)=>({x:a.y*b.z-a.z*b.y,y:a.z*b.x-a.x*b.z,z:a.x*b.y-a.y*b.x});
const unit=p=>mul(p,1/Math.hypot(p.x,p.y,p.z));
const fromLocal=(axes,p)=>add(add(mul(axes[0],p.x),mul(axes[1],p.y)),mul(axes[2],p.z));
export function chainFrames(points,up={x:0,y:1,z:0}){let previousX;return points.slice(1).map((p,i)=>{
 const delta=sub(p,points[i]);
 if(!Object.values(delta).every(Number.isFinite)||Math.hypot(delta.x,delta.y,delta.z)<1e-10)throw Error('Chain bones must have finite, nonzero length.');
 const z=unit(delta),reference=cross(up,z);
 const fallback=Math.abs(z.x)<.9?{x:1,y:0,z:0}:{x:0,y:1,z:0};
 const transported=previousX?sub(previousX,mul(z,dot(previousX,z))):cross(fallback,z);
 const pole=Math.hypot(transported.x,transported.y,transported.z)>1e-8?transported:cross(fallback,z);
 const x=unit(Math.hypot(reference.x,reference.y,reference.z)>1e-8?reference:pole),y=cross(z,x);previousX=x;
 return {center:mul(add(p,points[i]),.5),axes:[x,y,z]};
});}
function matrix(rx,ry,rz){
 const a=rx*Math.PI/180,b=ry*Math.PI/180,c=rz*Math.PI/180,cx=Math.cos(a),sx=Math.sin(a),cy=Math.cos(b),sy=Math.sin(b),cz=Math.cos(c),sz=Math.sin(c);
 return [{x:cz*cy,y:sz*cy,z:-sy},{x:cz*sy*sx-sz*cx,y:sz*sy*sx+cz*cx,z:cy*sx},{x:cz*sy*cx+sz*sx,y:sz*sy*cx-cz*sx,z:cy*cx}];
}
function euler(r){
 const ry=Math.asin(Math.max(-1,Math.min(1,-r[0].z))),cos=Math.cos(ry);
 return {rx:(Math.abs(cos)>1e-8?Math.atan2(r[1].z,r[2].z):0)*180/Math.PI,ry:ry*180/Math.PI,
  rz:(Math.abs(cos)>1e-8?Math.atan2(r[0].y,r[0].x):Math.atan2(-r[1].x,r[1].y))*180/Math.PI};
}
export function attachChainPart(frame,position){return {...add(frame.center,fromLocal(frame.axes,position)),...euler(frame.axes)};}
/** Native Surface primitives bound to bone:N groups; both clients and raster workers use this deformation. */
export function poseSurfaceChain(model,points){
 if(model.rig?.version!==1||!Array.isArray(points)||points.length!==model.rig.bind?.length)throw Error('Invalid Surface chain pose.');
 const bind=chainFrames(model.rig.bind,model.rig.up),posed=chainFrames(points,model.rig.up);
 return {...model,scene:{...model.scene,parts:model.scene.parts.map(part=>{
  const index=Number(/^bone:(\d+)$/.exec(part.group)?.[1]);
  if(!Number.isInteger(index)||index<0||index>=bind.length)throw Error('Surface part has no bone: '+part.id);
  const a=bind[index],b=posed[index],local=sub(part,a.center);
  const rotate=p=>fromLocal(b.axes,{x:dot(p,a.axes[0]),y:dot(p,a.axes[1]),z:dot(p,a.axes[2])});
  return {...part,...add(b.center,rotate(local)),...euler(matrix(part.rx,part.ry,part.rz).map(rotate))};
 })}};
}
