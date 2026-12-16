import {hydrateConstructionLayout} from './ship-construction.mjs';
import {isSnapshotMetadata,snapshotMetadata} from './snapshot-metadata.mjs';
export const hydrateSnapshot=state=>{
 if(!state||typeof state!=='object')return state;
 const result={...state};if(state.state)result.state=hydrateSnapshot(state.state);
 if(state.ships)result.ships=state.ships.map(ship=>{
  const value={...ship};hydrateConstructionLayout(value.layout);
  if(ship.componentHealth){const {keys,maxima,values}=ship.componentHealth;value.components=values.map(([tokens,max,hp,destroyed])=>({id:tokens.map(i=>keys[i]).join(':'),hp:hp??maxima[max],maxHp:maxima[max],destroyed:Boolean(destroyed)}));delete value.componentHealth;}
  return value;
 });return result;
};
/** Dictionary-code long structural identifiers while retaining the public snapshot shape. */
const shipContainers=new WeakSet();
export function compactShipSnapshot(ship){
 shipContainers.add(ship);
 Object.defineProperty(ship,'toJSON',{value(){
  const {components,repairHullSites,...value}=this;if(!components)return value;
  const compact=components=>{const keys=[],indices=new Map(),maxima=[];return {keys,maxima,values:components.map(c=>{
   const tokens=c.id.split(':').map(token=>{if(!indices.has(token)){indices.set(token,keys.length);keys.push(token);}return indices.get(token);});
   if(!maxima.includes(c.maxHp))maxima.push(c.maxHp);
   return [tokens,maxima.indexOf(c.maxHp),...(c.hp!==c.maxHp||c.destroyed?[c.hp,c.destroyed?1:0]:[])];
  })};};value.componentHealth=isSnapshotMetadata(components)?snapshotMetadata(components,0,compact):compact(components);return value;
 }});return ship;
}
export const SNAPSHOT_PROTOCOL = 'delta-v1';
const preparedSnapshots=new WeakSet();
const preparedDifferences=new WeakMap();
const staticJson=new WeakMap();

// Explicitly revisioned metadata can skip serialization and parsing on later broadcasts.
function prepareValue(value,key='',ancestors=new Set(),container=false){
 // Primitive values already are detached JSON values. Avoid a stringify/parse wrapper per field.
 if(value===null)return {json:'null',normalized:null};
 const type=typeof value;
 if(type==='string')return {json:JSON.stringify(value),normalized:value};
 if(type==='boolean')return {json:value?'true':'false',normalized:value};
 if(type==='number')return Number.isFinite(value)?{json:String(value),normalized:value===0?0:value}:{json:'null',normalized:null};
 if(type==='undefined'||type==='function'||type==='symbol')return {json:undefined};
 const immutable=isSnapshotMetadata(value),cached=immutable&&staticJson.get(value);if(cached)return cached;
 const source=value;
 const ships=value?.ships;
 container||=immutable||value&&typeof value==='object'&&(shipContainers.has(value)||Array.isArray(value)&&value.some(v=>v&&typeof v==='object'&&shipContainers.has(v))||Array.isArray(ships)&&ships.some(v=>shipContainers.has(v)));
 if(!container){
  const field=JSON.stringify({[key]:value}),normalized=JSON.parse(field);
  return Object.hasOwn(normalized,key)?{json:field.slice(JSON.stringify(key).length+2,-1),normalized:normalized[key]}:{json:undefined};
 }
 if(value&&typeof value.toJSON==='function')value=value.toJSON(key);
 if(value instanceof Number||value instanceof String||value instanceof Boolean||value&&typeof value==='object'&&Object.getPrototypeOf(value)===BigInt.prototype)value=value.valueOf();
 let result;
 if(!value||typeof value!=='object'){const json=JSON.stringify(value);result={json,normalized:json===undefined?undefined:JSON.parse(json)};}
 else{
  if(ancestors.has(value))throw new TypeError('Converting circular structure to JSON');ancestors.add(value);
  try{
   if(Array.isArray(value)){
    const fields=[],normalized=[];
    for(let i=0;i<value.length;i++){const part=prepareValue(value[i],String(i),ancestors);fields.push(part.json??'null');normalized.push(part.json===undefined?null:part.normalized);}
    result={json:'['+fields.join(',')+']',normalized};
   }else{
    const fields=[],entries=[];
    for(const name of Object.keys(value)){const part=prepareValue(value[name],name,ancestors);if(part.json!==undefined){fields.push(JSON.stringify(name)+':'+part.json);entries.push([name,part.normalized]);}}
    result={json:'{'+fields.join(',')+'}',normalized:Object.fromEntries(entries)};
   }
  }finally{ancestors.delete(value);}
 }
 if(immutable)staticJson.set(source,result);return result;
}

/** Detach once per broadcast; explicitly shared envelope fields reuse that exact JSON snapshot. */
export function prepareSnapshot(value,shared=null){
  if(preparedSnapshots.has(value))return value;
  let json,normalized;
  if(!shared){({json,normalized}=prepareValue(value,'',new Set(),true));}
  else{
    const fields=[],entries=[];
    for(const [key,child]of Object.entries(value)){
      const cached=shared[key];
      const part=cached&&preparedSnapshots.has(cached)&&cached.source===child?cached:prepareField(key,child);
      if(part.json===undefined)continue;
      fields.push(JSON.stringify(key)+':'+part.json);entries.push([key,part.normalized]);
    }
    json='{'+fields.join(',')+'}';normalized=Object.fromEntries(entries);
  }
  const prepared=Object.freeze({source:value,json,normalized});preparedSnapshots.add(prepared);
  if(normalized&&typeof normalized==='object')preparedDifferences.set(normalized,new WeakMap());
  return prepared;
}
function prepareField(key,value){return prepareValue(value,key);}

function difference(before, after) {
  if (Object.is(before,after)) return undefined;
  if (!before || !after || typeof before!=='object' || typeof after!=='object'
      || Array.isArray(before)!==Array.isArray(after) || Array.isArray(after)&&before.length!==after.length) return {v:after};
  const cache=preparedDifferences.get(after);if(cache?.has(before))return cache.get(before);
  const p=[],d=[];
  for(const key of Object.keys(after)) {
    const change=Object.hasOwn(before,key)?difference(before[key],after[key]):{v:after[key]};
    if(change!==undefined)p.push([key,change]);
  }
  for(const key of Object.keys(before))if(!Object.hasOwn(after,key))d.push(key);
  const result=p.length||d.length?{p,...(d.length?{d}:{})}:undefined;cache?.set(before,result);return result;
}

function apply(before, patch) {
  if(Object.hasOwn(patch,'v'))return patch.v;
  const value=Array.isArray(before)?before.slice():{...before};
  for(const key of patch.d??[])delete value[key];
  for(const [key,change]of patch.p??[]) {
    if(['__proto__','constructor','prototype'].includes(key))throw Error('Invalid snapshot property.');
    value[key]=apply(before?.[key],change);
  }
  return value;
}

/** Each stream begins with a keyframe. JSON normalization detaches mutable simulation objects. */
export class SnapshotEncoder {
  constructor({keyframeInterval=30}={}) { this.sequence=0;this.keyframeInterval=keyframeInterval; }
  encode(value) {
    const {json,normalized}=preparedSnapshots.has(value)?value:prepareSnapshot(value),sequence=this.sequence++;
    const full=`{"sequence":${sequence},"state":${json}}`;
    let packet={event:'snapshot-keyframe',data:full};
    if(this.previous&&sequence%this.keyframeInterval!==0) {
      const patch=difference(this.previous,normalized)??{p:[]};
      const delta=JSON.stringify({sequence,base:sequence-1,patch});
      if(delta.length<full.length)packet={event:'snapshot-delta',data:delta};
    }
    this.previous=normalized;return packet;
  }
  keyframe() { return {event:'snapshot-keyframe',data:JSON.stringify({sequence:this.sequence-1,state:this.previous})}; }
}

export class SnapshotDecoder {
  receive(event, value) {
    if(event==='snapshot'){this.sequence=undefined;this.baseline=value;this.state=hydrateSnapshot(value);return this.state;}
    if(event==='snapshot-keyframe'){this.sequence=value.sequence;this.baseline=value.state;this.state=hydrateSnapshot(this.baseline);return this.state;}
    if(event!=='snapshot-delta')return undefined;
    if(!this.state||value.base!==this.sequence||value.sequence!==this.sequence+1)throw Error('Missing snapshot baseline.');
    this.baseline=apply(this.baseline,value.patch);this.state=hydrateSnapshot(this.baseline);this.sequence=value.sequence;return this.state;
  }
}

export function snapshotReceiver(onState) {
  const decoder=new SnapshotDecoder();
  return (event,data)=>{if(['snapshot','snapshot-keyframe','snapshot-delta'].includes(event)){
    const state=decoder.receive(event,JSON.parse(data));onState(state);
  }};
}
export const snapshotEvent = packet => `event: ${packet.event}\ndata: ${packet.data}\n\n`;
