/** Offline deterministic union-volume quadrature. Overlapping solids count once. */
function primitives(model){
  return model.scene.parts.map(p=>{
    if(p.operation&&p.operation!=='Add')throw Error('Ice buoyancy requires additive solids.');
    const r=Math.PI/180,cx=Math.cos(p.rx*r),sx=Math.sin(p.rx*r),cy=Math.cos(p.ry*r),sy=Math.sin(p.ry*r),cz=Math.cos(p.rz*r),sz=Math.sin(p.rz*r);
    const axes=[[cy*cz,cy*sz,-sy],[sx*sy*cz-cx*sz,sx*sy*sz+cx*cz,sx*cy],[cx*sy*cz+sx*sz,cx*sy*sz-sx*cz,cx*cy]],half=[p.sx/2,p.sy/2,p.sz/2],center=[p.x,p.y,p.z];
    const extent=[0,1,2].map(j=>p.kind==='Sphere'?Math.hypot(...axes.map((a,i)=>a[j]*half[i])):p.kind==='Cylinder'?Math.hypot(axes[0][j]*half[0],axes[1][j]*half[1])+Math.abs(axes[2][j]*half[2]):axes.reduce((n,a,i)=>n+Math.abs(a[j])*half[i],0));
    return {kind:p.kind,axes,half,center,min:center.map((v,i)=>v-extent[i]),max:center.map((v,i)=>v+extent[i])};
  });
}
export function sampleIceVolume(model,{resolution=64,waterline,submergedFraction=.9}={}){
  const solids=primitives(model),min=[0,1,2].map(i=>Math.min(...solids.map(p=>p.min[i]))),max=[0,1,2].map(i=>Math.max(...solids.map(p=>p.max[i])));
  const n=resolution,nz=resolution*2,step=[(max[0]-min[0])/n,(max[1]-min[1])/n,(max[2]-min[2])/nz],layers=new Uint32Array(nz);
  for(let k=0;k<nz;k++){
    const z=min[2]+(k+.5)*step[2];
    for(let j=0;j<n;j++)for(let i=0;i<n;i++){
      const x=min[0]+(i+.5)*step[0],y=min[1]+(j+.5)*step[1];
      for(const p of solids){
        if(x<p.min[0]||x>p.max[0]||y<p.min[1]||y>p.max[1]||z<p.min[2]||z>p.max[2])continue;
        const dx=x-p.center[0],dy=y-p.center[1],dz=z-p.center[2];
        const a=(dx*p.axes[0][0]+dy*p.axes[0][1]+dz*p.axes[0][2])/p.half[0],b=(dx*p.axes[1][0]+dy*p.axes[1][1]+dz*p.axes[1][2])/p.half[1],c=(dx*p.axes[2][0]+dy*p.axes[2][1]+dz*p.axes[2][2])/p.half[2];
        const inside=p.kind==='Cube'?Math.abs(a)<=1&&Math.abs(b)<=1&&Math.abs(c)<=1:p.kind==='Sphere'?a*a+b*b+c*c<=1:a*a+b*b<=1&&Math.abs(c)<=1;
        if(inside){layers[k]++;break;}
      }
    }
  }
  const total=layers.reduce((a,b)=>a+b,0);if(!total)throw Error('Ice model has no sampled volume.');
  if(waterline===undefined){
    const target=total*submergedFraction;let accumulated=0;
    for(let k=0;k<nz;k++){if(accumulated+layers[k]>=target){waterline=min[2]+(k+(target-accumulated)/layers[k])*step[2];break;}accumulated+=layers[k];}
  }
  const below=layers.reduce((sum,count,k)=>sum+count*Math.max(0,Math.min(1,(waterline-min[2])/step[2]-k)),0);
  return {volumeM3:total*step[0]*step[1]*step[2]/32**3,waterlineZ:waterline,aboveFraction:1-below/total,
    horizontalSizeM:Math.max(max[0]-min[0],max[1]-min[1])/32,heightM:(max[2]-min[2])/32,bounds:{min,max}};
}
