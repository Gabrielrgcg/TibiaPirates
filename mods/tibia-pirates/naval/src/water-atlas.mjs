/** Visible output window on the existing atlas sample grid; leave packing, quad and UVs unchanged. */
export function waterAtlasWindow(body,resolution,viewport){
 const {surface}=body.frame,source=surface.heights.bounds;
 const width=Math.max(4,Math.ceil(source.width*Math.min(1,body.scale)*resolution)),height=Math.max(4,Math.ceil(source.height*Math.min(1,body.scale)*resolution));
 let left=0,top=0,right=width,bottom=height;
 if(viewport){
  const x=body.x+(source.left-surface.x)*body.scale,y=body.y+(source.top-surface.y)*body.scale;
  const stepX=source.width*body.scale/width,stepY=source.height*body.scale/height;
  // Retain an external border for destination coverage and nearest-neighbor edge sampling.
  left=Math.max(0,Math.floor((-2-x)/stepX));top=Math.max(0,Math.floor((-2-y)/stepY));
  right=Math.min(width,Math.ceil((viewport.width+2-x)/stepX));bottom=Math.min(height,Math.ceil((viewport.height+2-y)/stepY));
  if(right<=left||bottom<=top)return null;
 }
 return {left,top,width:right-left,height:bottom-top,fullWidth:width,fullHeight:height};
}
