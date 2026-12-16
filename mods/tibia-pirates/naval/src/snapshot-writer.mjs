import {SnapshotEncoder,prepareSnapshot,snapshotEvent} from './snapshot-codec.mjs';

/** A slow recipient retains one latest snapshot, never a queue of obsolete deltas. */
export class SnapshotWriter {
  constructor(stream,{delta=false,maxBuffer=512*1024}={}) {
    this.stream=stream;this.maxBuffer=maxBuffer;this.encoder=delta?new SnapshotEncoder():null;
    this.drain=()=>{
      this.blocked=false;
      if(this.pending){const value=this.pending;this.pending=null;this.send(value,true);}
    };
    this.close=()=>{this.closed=true;this.pending=null;this.encoder=null;stream.off('drain',this.drain);stream.off('close',this.close);};
    stream.on('drain',this.drain);stream.once('close',this.close);
  }
  send(value,keyframe=false) {
    if(this.closed||this.stream.destroyed)return;
    if(this.stream.writableLength>this.maxBuffer){this.stream.destroy();return;}
    if(this.blocked){this.pending=value;return;}
    const prepared=prepareSnapshot(value);
    let packet;
    if(this.encoder){const next=this.encoder.encode(prepared);packet=snapshotEvent(keyframe?this.encoder.keyframe():next);}
    else packet=`event: snapshot\ndata: ${prepared.json}\n\n`;
    this.blocked=!this.stream.write(packet);
    if(this.stream.writableLength>this.maxBuffer)this.stream.destroy();
  }
}
