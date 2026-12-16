/** Flood-fill the exterior before dilation, so enclosed holes and all existing pixels are untouched. */
export function nativeOuterOutline(pixels, width, height, scratch = {}) {
  const count = width * height;
  if (scratch.result?.length !== pixels.length) { scratch.result = new Uint8ClampedArray(pixels.length); scratch.exterior = new Uint8Array(count); scratch.queue = new Int32Array(count); }
  const { result, exterior, queue } = scratch; result.set(pixels);
  let minX=width,minY=height,maxX=-1,maxY=-1;
  for(let i=0;i<count;i++){exterior[i]=pixels[i*4+3]?2:0;if(exterior[i]){const x=i%width,y=Math.floor(i/width);minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y);}}
  scratch.bounds=outlinePreparedPixels(result,width,height,exterior,queue,{minX,minY,maxX,maxY});
  return result;
}

/** Flags freeze original opacity (2); exterior (1) can be painted in place without growing the outline. */
export function outlinePreparedPixels(pixels,width,height,exterior,queue,bounds){
  if(bounds.maxX<0)return null;
  const minX=Math.max(0,bounds.minX-1),minY=Math.max(0,bounds.minY-1),maxX=Math.min(width-1,bounds.maxX+1),maxY=Math.min(height-1,bounds.maxY+1);
  let head = 0, tail = 0;
  const visit = i => { if (!exterior[i]) { exterior[i] = 1; queue[tail++] = i; } };
  // Everything outside this one-pixel padded box is transparent and connected to the exterior.
  for (let x = minX; x <= maxX; x++) { visit(minY*width+x); visit(maxY*width+x); }
  for (let y = minY; y <= maxY; y++) { visit(y * width+minX); visit(y * width+maxX); }
  while (head < tail) {
    const i = queue[head++], x = i % width, y = Math.floor(i / width);
    if (x>minX) visit(i - 1); if (x < maxX) visit(i + 1); if (y>minY) visit(i - width); if (y < maxY) visit(i + width);
  }
  for (let y = minY; y <= maxY; y++) for (let x = minX; x <= maxX; x++) {
    const i = y * width + x;
    if (exterior[i]!==2) continue;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const nx = x + dx, ny = y + dy, neighbor = ny * width + nx;
      if (nx >= 0 && nx < width && ny >= 0 && ny < height && exterior[neighbor]===1) {
        const at = neighbor * 4; pixels[at] = pixels[at + 1] = pixels[at + 2] = 0; pixels[at + 3] = 255;
      }
    }
  }
  return {minX,minY,maxX,maxY};
}
