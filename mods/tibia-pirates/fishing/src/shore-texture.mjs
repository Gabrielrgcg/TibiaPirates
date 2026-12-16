/** Reproject the native bank face; its painted water belongs to the flat water surface. */
export function shoreFacePixels(source,size=32,ground=null){
 const terrain=(i)=>source[i+3]>0&&!(source[i+2]>source[i]+24&&source[i+2]>source[i+1]+24&&source[i+2]>source[i+1]*1.2);
 let left=size,top=size,right=-1,bottom=-1;
 for(let y=0;y<size;y++)for(let x=0;x<size;x++)if(terrain((y*size+x)*4)){left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);}
 if(right<left)throw Error('Native shoreline contains no terrain face.');
 const pixels=new Uint8Array(size*size*4),queue=[],width=right-left+1,height=bottom-top+1;
 const wrap=(n,length)=>(n%length+length)%length;
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){
  const sx=left+wrap(x-left,width),sy=top+wrap(y-top,height),from=(sy*size+sx)*4,to=(y*size+x)*4;
  if(terrain(to))pixels.set(source.subarray(to,to+4),to);
  else if(ground?.[to+3])pixels.set(ground.subarray(to,to+4),to);
  else if(terrain(from))pixels.set(source.subarray(from,from+4),to);
  if(pixels[to+3])queue.push(y*size+x);
 }
 for(let i=0;i<queue.length;i++){const n=queue[i];for(const next of[n%size?n-1:-1,n%size<size-1?n+1:-1,n>=size?n-size:-1,n<size*(size-1)?n+size:-1])if(next>=0&&!pixels[next*4+3]){pixels.set(pixels.subarray(n*4,n*4+4),next*4);queue.push(next);}}
 return pixels;
}
