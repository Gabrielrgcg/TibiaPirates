/** Find one connected above-ground landmass without loading OTBM tile objects at runtime. */
export function connectedLand(mask,width,height,seed){
 if(!(mask instanceof Uint8Array)||mask.length!==width*height||!Number.isInteger(seed)||seed<0||seed>=mask.length||!mask[seed])throw Error('Invalid mainland seed/grid.');
 const included=new Uint8Array(mask.length),queue=new Uint32Array(mask.length);let end=1;queue[0]=seed;included[seed]=1;let minX=width,minY=height,maxX=0,maxY=0;
 for(let i=0;i<end;i++){const index=queue[i],x=index%width,y=Math.floor(index/width);minX=Math.min(minX,x);minY=Math.min(minY,y);maxX=Math.max(maxX,x);maxY=Math.max(maxY,y);
  for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){if(!dx&&!dy||x+dx<0||x+dx>=width||y+dy<0||y+dy>=height)continue;const next=index+dy*width+dx;if(mask[next]&&!included[next]){included[next]=1;queue[end++]=next;}}
 }return {included,count:end,bounds:{minX,minY,maxX,maxY}};
}

export function connectedLandmasses(mask,width,height,seeds){
 if(!Array.isArray(seeds)||!seeds.length)throw Error('Choose at least one landmass seed.');
 const included=new Uint8Array(mask.length),bounds={minX:width,minY:height,maxX:0,maxY:0};let count=0;
 for(const seed of seeds){if(included[seed])continue;const part=connectedLand(mask,width,height,seed);for(let i=0;i<included.length;i++)if(part.included[i])included[i]=1;
  count+=part.count;bounds.minX=Math.min(bounds.minX,part.bounds.minX);bounds.minY=Math.min(bounds.minY,part.bounds.minY);bounds.maxX=Math.max(bounds.maxX,part.bounds.maxX);bounds.maxY=Math.max(bounds.maxY,part.bounds.maxY);
 }return {included,count,bounds};
}

/** Select open cave components seeded beneath the chosen islands, retaining their solid border. */
export function selectUnderground(surface,present,open,width,height){
 const size=width*height;if(surface.length!==size||present.length!==size||open.length!==size)throw Error('Invalid cave selection grid.');
 const selected=new Uint16Array(size),queue=new Uint32Array(size);
 for(let floor=8;floor<=15;floor++){
  const bit=1<<floor;let count=0;
  for(let i=0;i<size;i++)if(surface[i]&&(open[i]&bit)){selected[i]|=bit;queue[count++]=i;}
  for(let i=0;i<count;i++){
   const index=queue[i],x=index%width,y=Math.floor(index/width);
   for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
    if(!dx&&!dy||x+dx<0||x+dx>=width||y+dy<0||y+dy>=height)continue;const next=index+dy*width+dx;
    if((open[next]&bit)&&!(selected[next]&bit)){selected[next]|=bit;queue[count++]=next;}
   }
  }
  // Solid-earth fill is opaque; retain its cave-facing border rather than flooding through it.
  for(let i=0;i<count;i++){const index=queue[i],x=index%width,y=Math.floor(index/width);for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++)if(x+dx>=0&&x+dx<width&&y+dy>=0&&y+dy<height){const next=index+dy*width+dx;if(present[next]&bit)selected[next]|=bit;}}
 }
 for(let i=0;i<size;i++){
  const ceilings=((selected[i]&open[i]&0xff00)>>>1)&present[i];selected[i]|=ceilings;
  if((selected[i]&0xff00)&&(open[i]&(1<<7)))selected[i]|=1<<7;
 }
 return selected;
}

/** Retain coastal decorations without letting cave coverage turn sea into boat-blocking land. */
export function includeCoastalWater(selected,surface,open,width,height,radius=16){
 if([selected,surface,open].some(a=>a.length!==width*height)||!Number.isInteger(radius)||radius<0||radius>32)throw Error('Invalid coastal selection.');
 const near=new Uint8Array(surface.length);
 for(let y=0;y<height;y++){let sum=0;for(let x=0;x<Math.min(width,radius);x++)sum+=surface[y*width+x];for(let x=0;x<width;x++){if(x+radius<width)sum+=surface[y*width+x+radius];if(x-radius-1>=0)sum-=surface[y*width+x-radius-1];near[y*width+x]=sum>0?1:0;}}
 for(let x=0;x<width;x++){let sum=0;for(let y=0;y<Math.min(height,radius);y++)sum+=near[y*width+x];for(let y=0;y<height;y++){if(y+radius<height)sum+=near[(y+radius)*width+x];if(y-radius-1>=0)sum-=near[(y-radius-1)*width+x];const i=y*width+x;if(sum&&(open[i]&(1<<7)))selected[i]|=1<<7;}}
 return selected;
}
