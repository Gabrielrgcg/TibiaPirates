/** Slice tall sprites at a physical plane; keep the authored contour instead of outlining the cut. */
export function clipSurfaceHeight(raster,compiled,minHeight,contour=null){
 if(minHeight==null)return {pixels:raster.pixels,contour};
 const pixels=raster.pixels.slice(),{camera,model:{options:o}}=compiled;
 for(let i=0;i<pixels.length/4;i++)if(pixels[i*4+3]){
  const x=i%raster.width,y=Math.floor(i/raster.width),z=camera.du[2]*(x+.5-o.x)/o.scale+camera.dv[2]*(y+.5-o.y)/o.scale+camera.w[2]*raster.depths[i];
  if(z<minHeight)pixels[i*4+3]=0;
 }
 const points=[];if(contour)for(let i=0;i<contour.length;i+=3)if(contour[i+2]>=minHeight)points.push(contour[i],contour[i+1],contour[i+2]);
 return {pixels,contour:contour?new Float32Array(points):null};
}
