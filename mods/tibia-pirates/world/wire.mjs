import {compactWorldItems} from './web/item-instances.mjs';
import {snapshotMetadata,isSnapshotMetadata} from '../naval/src/snapshot-metadata.mjs';

const memo=new WeakMap(),privateFields=new Set(['self','loot','trades','chat']);
function json(value,time,shared){
 const object=value&&typeof value==='object',immutable=object&&isSnapshotMetadata(value),cache=object&&(immutable||shared&&Number.isFinite(time));
 if(cache){const old=memo.get(value);if(old&&(immutable||old.time===time))return old.json;}
 const result=JSON.stringify(value);if(cache)memo.set(value,{time,json:result});return result;
}
const replacement=(key,value)=>'['+JSON.stringify(key)+',{"v":'+value+'}]';
const shipEncodings=new WeakMap();
function encodeFields(value,time){
 const fields=new Map(),entries=[];
 for(const [key,v] of Object.entries(value?.toJSON?.()??value)){
  const encoded=json(v,time,true);
  if(encoded!==undefined){fields.set(key,encoded);entries.push(JSON.stringify(key)+':'+encoded);}
 }
 return {fields,json:'{'+entries.join(',')+'}'};
}
function object(value,before,time){
 let encoded=shipEncodings.get(value);
 if(!encoded){
  encoded=encodeFields(value,time);
  if(isSnapshotMetadata(value))shipEncodings.set(value,encoded);
 }
 if(!before)return encoded;
 const {fields}=encoded,patch=[];
 for(const [key,v] of fields)if(before?.get(key)!==v)patch.push(replacement(key,v));
 const removed=before?[...before.keys()].filter(k=>!fields.has(k)):[];
 return {...encoded,patch:'{"p":['+patch.join(',')+']'+(removed.length?',"d":'+JSON.stringify(removed):'')+'}',changed:patch.length>0||removed.length>0};
}

export const SNAPSHOT_SLOTS=4;
const keyframeInterval=30;
export function worldSnapshotStream(serial){
 // Seven is coprime to 30, so successive streams in a slot visit every refresh phase.
 const phase=(Math.floor(serial/SNAPSHOT_SLOTS)*7)%keyframeInterval;
 return {slot:serial%SNAPSHOT_SLOTS,encoder:new WorldEncoder({keyframePhase:phase})};
}

/** Field and ship deltas use the existing decoder without recursively normalizing every recipient. */
export class WorldEncoder{
 constructor({keyframeInterval:interval=keyframeInterval,keyframePhase=0}={}){this.sequence=0;this.keyframeInterval=interval;this.keyframePhase=keyframePhase;this.previous=null;this.ships=[];this.frame=null;}
 encode(state,round=this.sequence){
  const time=state.time,next=new Map(),patch=[],full=[];
  const sequence=this.sequence,period=Math.floor((round-this.keyframePhase)/this.keyframeInterval);
  const keyframe=!this.previous||period!==this.lastPeriod;this.lastPeriod=period;
  for(const [key,value]of Object.entries(state)){
   if(key==='ships'||key==='frame')continue;const source=key==='worldItems'?snapshotMetadata(value,0,compactWorldItems):value,encoded=json(source,time,!privateFields.has(key));if(encoded===undefined)continue;next.set(key,encoded);full.push(JSON.stringify(key)+':'+encoded);if(!keyframe&&this.previous?.get(key)!==encoded)patch.push(replacement(key,encoded));
  }
  if(state.frame!==undefined){const frame=object(state.frame,keyframe?null:this.frame?.fields,time);next.set('frame',frame.json);full.push('"frame":'+frame.json);if(!keyframe){if(!this.frame)patch.push(replacement('frame',frame.json));else if(frame.changed)patch.push('["frame",'+frame.patch+']');}this.frame=frame;}else this.frame=null;
  let shipLength=0,encodeShips;
  if(state.ships!==undefined){
   if(!Array.isArray(state.ships))throw Error('Invalid world ship snapshot.');
   const stable=!keyframe&&state.ships.length===this.ships.length&&state.ships.every((s,i)=>s.id===this.ships[i].id);
   const ships=state.ships.map((s,i)=>({id:s.id,...object(s,stable?this.ships[i].fields:null,time)}));
   let list;
   encodeShips=()=>list??='['+ships.map(s=>s.json).join(',')+']';
   // A delta needs the full packet's length for comparison, but rarely its large ship layouts.
   shipLength='"ships":[]'.length+Math.max(0,ships.length-1)+ships.reduce((sum,s)=>sum+s.json.length,0)+Number(full.length>0);
   next.set('ships',true);
   if(!keyframe&&!stable)patch.push(replacement('ships',encodeShips()));
   if(stable){const changes=ships.flatMap((s,i)=>s.changed?['['+i+','+s.patch+']']:[]);if(changes.length)patch.push('["ships",{"p":['+changes.join(',')+']}]');}
   this.ships=ships;
  }else this.ships=[];
  const previous=this.previous;this.previous=next;this.sequence++;
  const prefix='{"sequence":'+sequence+',"state":{';
  if(!keyframe){
   const removed=[...previous.keys()].filter(k=>!next.has(k));
   const delta='{"sequence":'+sequence+',"base":'+(sequence-1)+',"patch":{"p":['+patch.join(',')+']'+(removed.length?',"d":'+JSON.stringify(removed):'')+'}}';
   const fullLength=prefix.length+full.reduce((sum,s)=>sum+s.length,Math.max(0,full.length-1))+shipLength+2;
   if(delta.length<fullLength)return {event:'snapshot-delta',data:delta};
  }
  if(encodeShips)full.push('"ships":'+encodeShips());
  return {event:'snapshot-keyframe',data:prefix+full.join(',')+'}}'};
 }
}
