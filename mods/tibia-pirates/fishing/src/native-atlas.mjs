const integer=(n,min,max)=>Number.isInteger(n)&&n>=min&&n<=max;
const BYTES_PER_DRAW=6,MAX_BYTES=2*1048576;

/** Each original sprite is stored once; chunk-local commands keep the original painter order. */
export function packNativeSprites(sprites,maxSprites=2048){
 if(!integer(maxSprites,1,16384)||!sprites.size||sprites.size>maxSprites)throw Error('Native atlas exceeds its sprite budget.');
 const columns=Math.min(32,sprites.size),width=columns*32,height=Math.ceil(sprites.size/columns)*32,pixels=new Uint8ClampedArray(width*height*4),indices=new Map();
 for(const [id,sprite]of sprites){
  if(sprite.length!==4096)throw Error('Invalid native atlas sprite.');
  for(let i=3;i<sprite.length;i+=4)if(sprite[i]!==0&&sprite[i]!==255)throw Error('Native atlas requires binary alpha.');
  const index=indices.size;indices.set(id,index);const x=index%columns*32,y=Math.floor(index/columns)*32;
  for(let row=0;row<32;row++)pixels.set(sprite.subarray(row*128,(row+1)*128),((y+row)*width+x)*4);
 }
 return {pixels,indices,width,height};
}
export function buildNativeAtlas(groups,sprites){
 const {pixels,indices,width,height}=packNativeSprites(sprites);
 let count=0;const ranges=[];for(const group of groups.values()){ranges.push([count,group.commands.length]);count+=group.commands.length;}
 if(count*BYTES_PER_DRAW>MAX_BYTES)throw Error('Native atlas exceeds its command budget.');
 const commands=new Uint8Array(count*BYTES_PER_DRAW),view=new DataView(commands.buffer);let offset=0;
 for(const group of groups.values())for(const cmd of group.commands){
  const x=cmd.x-group.x,y=cmd.y-group.y,index=indices.get(cmd.sprite);
  if(!integer(x,-31,255)||!integer(y,-31,255)||index===undefined)throw Error('Invalid native atlas draw.');
  view.setInt16(offset,x,true);view.setInt16(offset+2,y,true);view.setUint16(offset+4,index,true);offset+=BYTES_PER_DRAW;
 }
 return {pixels,commands,descriptor:{filename:'atlas.png',commands:'commands.bin',width,height,sprites:sprites.size,commandBytes:commands.length,ranges}};
}

export function validateNativeAtlas(a,chunks){
 if(!a||a.filename!=='atlas.png'||a.commands!=='commands.bin'||!integer(a.width,32,2048)||!integer(a.height,32,2048)||a.width%32||a.height%32||a.width*a.height*4>8*1048576||!integer(a.sprites,1,a.width*a.height/1024)||!integer(a.commandBytes,0,MAX_BYTES)||a.commandBytes%BYTES_PER_DRAW||!/^[a-f0-9]{64}$/.test(a.revision??'')||!Array.isArray(a.ranges)||a.ranges.length!==chunks)throw Error('Invalid native atlas manifest.');
 let end=0;for(const range of a.ranges){if(!Array.isArray(range)||range.length!==2||range[0]!==end||!integer(range[1],0,MAX_BYTES/BYTES_PER_DRAW))throw Error('Invalid native atlas range.');end+=range[1];}
 if(end*BYTES_PER_DRAW!==a.commandBytes)throw Error('Invalid native atlas command length.');return a;
}

export function validateAtlasCommands(bytes,a){
 if(bytes.byteLength!==a.commandBytes)throw Error('Invalid native atlas command length.');
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 for(let i=0;i<bytes.byteLength;i+=BYTES_PER_DRAW)if(!integer(view.getInt16(i,true),-31,255)||!integer(view.getInt16(i+2,true),-31,255)||view.getUint16(i+4,true)>=a.sprites)throw Error('Invalid native atlas draw.');
 return view;
}

/** Sample the composed native surface at pixel centres; binary alpha makes sampling commute with painting. */
export function sampleNativeAtlasChunk(pixels,width,bytes,range,side,options={}){
 const job=sampleNativeAtlasChunkJob(pixels,width,bytes,range,side,options);let step;do{step=job.next();}while(!step.done);return step.value;
}
export function* sampleNativeAtlasChunkJob(pixels,width,bytes,[start,count],side,{floors,minFloor=0,maxFloor=15,doorOverrides,animationOverrides,positionOverrides,skipCommands,indices,region={x:0,y:0,width:side,height:side}}={}){
 const view=bytes instanceof DataView?bytes:new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),out=new Uint8ClampedArray(region.width*region.height*4),scale=side/256,columns=width/32;
 for(let n=0,end=indices?.length??count;n<end;n++){const i=(indices?indices[n]:start+n)*BYTES_PER_DRAW;
  if(skipCommands?.has(i/BYTES_PER_DRAW))continue;
  if(floors&&(floors[i/BYTES_PER_DRAW]<minFloor||floors[i/BYTES_PER_DRAW]>maxFloor))continue;
  const shift=positionOverrides?.get(i/BYTES_PER_DRAW)??0,originalX=view.getInt16(i,true),originalY=view.getInt16(i+2,true),x=originalX+shift,y=originalY+shift,sprite=doorOverrides?.get(i/BYTES_PER_DRAW)??animationOverrides?.get(i/BYTES_PER_DRAW)??view.getUint16(i+4,true),sx=sprite%columns*32,sy=Math.floor(sprite/columns)*32;
  const left=Math.max(region.x,Math.ceil((Math.max(0,originalX)+shift)*scale-.5)),top=Math.max(region.y,Math.ceil((Math.max(0,originalY)+shift)*scale-.5)),right=Math.min(region.x+region.width,Math.ceil((Math.min(256,originalX+32)+shift)*scale-.5)),bottom=Math.min(region.y+region.height,Math.ceil((Math.min(256,originalY+32)+shift)*scale-.5));
  for(let py=top;py<bottom;py++)for(let px=left;px<right;px++){
   const from=((sy+Math.floor((py+.5)/scale)-y)*width+sx+Math.floor((px+.5)/scale)-x)*4;if(!pixels[from+3])continue;
   const to=((py-region.y)*region.width+px-region.x)*4;out[to]=pixels[from];out[to+1]=pixels[from+1];out[to+2]=pixels[from+2];out[to+3]=pixels[from+3];
  }
  yield;
 }
 return out;
}
