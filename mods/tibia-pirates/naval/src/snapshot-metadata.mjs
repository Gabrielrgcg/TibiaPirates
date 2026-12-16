const metadata=new WeakMap();
const immutable=new WeakSet();
export const isSnapshotMetadata=value=>value!==null&&typeof value==='object'&&immutable.has(value);
function freeze(value){if(value&&typeof value==='object'&&!Object.isFrozen(value)){for(const child of Object.values(value))freeze(child);Object.freeze(value);}return value;}
/** Only revisioned or immutable server metadata belongs here; live simulation objects do not. */
export function snapshotMetadata(source,revision=0,copy=structuredClone){
 if(!source||typeof source!=='object')return source;
 let cached=metadata.get(source);
 if(!cached||cached.revision!==revision){cached={revision,value:freeze(copy(source))};immutable.add(cached.value);metadata.set(source,cached);}
 return cached.value;
}
