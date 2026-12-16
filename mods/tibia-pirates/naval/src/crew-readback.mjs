import {NativeAtlas} from './native-atlas.mjs';

/** Stable native color/depth tiles; a frame needs at most one CPU read and no GPU copies. */
export class CrewReadback extends NativeAtlas {
  constructor(renderer,size,{depthTexture=true,asynchronous=false}={}){super(size,{depthTexture});this.renderer=renderer;this.asynchronous=asynchronous;this.pending=[];this.tile=new Uint8Array(size*size*4);this.reads=0;this.bytesRead=0;}
  get busy(){return Boolean(this.pendingRead);}
  drain(){const consume=this.ready;this.ready=null;consume?.();}
  begin(ids){
    if(this.busy)throw Error('Crew readback is pending.');
    this.drain();
    this.pending.length=0;this.frameReads=this.frameBytes=0;this.forceSync=false;
    if(super.begin(ids))this.raw=new Uint8Array(this.target.width*this.target.height*4);
  }
  enqueue(region,complete,{strided=false}={}){
    this.pending.push({...region,complete,strided});
  }
  flush(){
    if(!this.pending.length)return;
    const minX=Math.min(...this.pending.map(r=>r.x)),minY=Math.min(...this.pending.map(r=>r.y));
    const width=Math.max(...this.pending.map(r=>r.x))+this.size-minX,height=Math.max(...this.pending.map(r=>r.y))+this.size-minY;
    const tiles=this.pending.splice(0),raw=this.raw;
    const consume=()=>{if(this.disposed)return;for(const {x,y,complete,strided}of tiles){
      if(strided){complete(raw,{offset:((y-minY)*width+x-minX)*4,stride:width*4});continue;}
      for(let row=0;row<this.size;row++){const start=((y-minY+row)*width+x-minX)*4;this.tile.set(this.raw.subarray(start,start+this.size*4),row*this.size*4);}
      complete(this.tile);
    }this.completed=true;};
    this.reads++;this.frameReads++;this.frameBytes=width*height*4;this.bytesRead+=this.frameBytes;
    if(this.asynchronous&&this.completed&&!this.forceSync&&typeof this.renderer.readRenderTargetPixelsAsync==='function'){
      this.pendingRead=this.renderer.readRenderTargetPixelsAsync(this.target,minX,minY,width,height,raw).then(()=>{if(!this.disposed)this.ready=consume;}).catch(error=>{this.error=error;}).finally(()=>{this.pendingRead=null;});
      // Three leaves the pack buffer bound while its fence waits; equipment reads share this context.
      const gl=this.renderer.getContext?.();if(gl?.PIXEL_PACK_BUFFER!==undefined)gl.bindBuffer(gl.PIXEL_PACK_BUFFER,null);
    }else{this.renderer.readRenderTargetPixels(this.target,minX,minY,width,height,raw);consume();}
  }
  dispose(){this.disposed=true;this.ready=null;super.dispose();this.pending.length=0;this.raw=this.tile=null;}
}
