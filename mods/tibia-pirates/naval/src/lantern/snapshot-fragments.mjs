const encoder=new TextEncoder(),MAX_FRAME=256*1024,CHUNK=8000;
/** A large ship layout may span events; individual world messages remain below 24 KiB. */
export function fragmentSnapshot(packet,id){
 const ascii=!/[^\x00-\x7f]/.test(packet),all=ascii?null:encoder.encode(packet),length=ascii?packet.length:all.length;if(length<24*1024)return [packet];
 const line=packet.indexOf('\n'),source=packet.slice(7,line),start=line+7;
 if(!packet.startsWith('event: ')||!['snapshot','snapshot-keyframe','snapshot-delta'].includes(source)||packet.slice(line+1,start)!=='data: '||!packet.endsWith('\n\n')||length-start-2>MAX_FRAME)throw Error('World snapshot exceeds its bounded frame size.');
 const chunks=[];
 if(ascii){const text=packet.slice(start,-2);for(let at=0;at<text.length;at+=CHUNK)chunks.push(text.slice(at,at+CHUNK));}
 else{const bytes=all.subarray(start,all.length-2),decoder=new TextDecoder();for(let at=0;at<bytes.length;at+=CHUNK)chunks.push(decoder.decode(bytes.subarray(at,at+CHUNK),{stream:at+CHUNK<bytes.length}));}
 return chunks.map((text,index)=>'event: snapshot-fragment\ndata: '+JSON.stringify({id,index,total:chunks.length,source,text})+'\n\n');
}
export class SnapshotFragments{
 constructor(deliver){this.deliver=deliver;this.reset();}
 reset(){this.frame=null;}
 receive(name,data){
  if(name!=='snapshot-fragment'){this.reset();this.deliver(name,data);return;}
  const p=JSON.parse(data);
  if(!Number.isSafeInteger(p.id)||!Number.isInteger(p.index)||!Number.isInteger(p.total)||p.total<1||p.total>33||p.index<0||p.index>=p.total||!['snapshot','snapshot-keyframe','snapshot-delta'].includes(p.source)||typeof p.text!=='string'||encoder.encode(p.text).length>CHUNK+4)throw Error('Invalid snapshot fragment.');
  if(p.index===0)this.frame={id:p.id,total:p.total,source:p.source,next:0,chunks:[],bytes:0};
  const f=this.frame;if(!f||f.id!==p.id||f.total!==p.total||f.source!==p.source||f.next!==p.index){this.reset();throw Error('Invalid snapshot fragment order.');}
  f.chunks.push(p.text);f.next++;f.bytes+=encoder.encode(p.text).length;if(f.bytes>MAX_FRAME){this.reset();throw Error('World snapshot exceeds its bounded frame size.');}
  if(f.next===f.total){this.reset();this.deliver(f.source,f.chunks.join(''));return true;}
  return false;
 }
}
