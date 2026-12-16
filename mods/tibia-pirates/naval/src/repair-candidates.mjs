const indexes=new WeakMap(),observed=new WeakMap();
function notify(component){const state=observed.get(component);for(const reference of state.owners){const owner=reference.deref();if(owner)owner.changed(component);else state.owners.delete(reference);}}
const fields=['hp','maxHp'].map(name=>{
 const storage=Symbol(name);
 return {name,storage,get(){return this[storage];},set(next){const before=this[storage];this[storage]=next;if(next!==before)notify(this);}};
});

function observe(component){
 let state=observed.get(component);if(state)return state;
 state={owners:new Set(),observable:true,descriptors:new Map()};observed.set(component,state);
 for(const field of fields){
  const descriptor=Object.getOwnPropertyDescriptor(component,field.name);
  if(!descriptor?.configurable||!descriptor.writable||!('value'in descriptor)){state.observable=false;continue;}
  state.descriptors.set(field,descriptor);
  Object.defineProperty(component,field.storage,{value:descriptor.value,writable:true,configurable:true});
  Object.defineProperty(component,field.name,{enumerable:descriptor.enumerable,configurable:true,get:field.get,set:field.set});
 }
 return state;
}
function release(component,reference){
 const state=observed.get(component);if(!state)return;state.owners.delete(reference);
 for(const owner of state.owners)if(!owner.deref())state.owners.delete(owner);
 if(state.owners.size)return;
 let restored=true;
 for(const [field,descriptor]of state.descriptors){
  if(!Object.getOwnPropertyDescriptor(component,field.name)?.configurable){restored=false;continue;}
  Object.defineProperty(component,field.name,{...descriptor,value:component[field.name]});delete component[field.storage];
 }
 if(restored)observed.delete(component);
}
class CandidateIndex{
 constructor(components){
  this.components=components;this.length=components.length;this.order=new Map();this.damaged=new Set();this.fallback=[];this.sorted=[];this.dirty=false;this.limit=Math.floor(this.length/8);
  components.forEach((component,i)=>{this.order.set(component,i);this.changed(component);});
  this.linear=this.damaged.size>this.limit;if(this.linear){this.order.clear();this.damaged.clear();return;}
  this.reference=new WeakRef(this);
  for(const component of components){const state=observe(component);state.owners.add(this.reference);if(!state.observable)this.fallback.push(component);}
 }
 changed(component){
  const damaged=!(component.hp>=component.maxHp),had=this.damaged.has(component);
  if(damaged===had)return;
  if(damaged)this.damaged.add(component);else this.damaged.delete(component);this.dirty=true;
 }
 values(){
  if(this.linear)return this.components;
  for(const component of this.fallback)this.changed(component);
  // Dense damage makes tracking costlier than a scan. Stay linear until this
  // component array is replaced, so repair progress cannot cause strategy churn.
  if(this.damaged.size>this.limit){for(const component of this.components)release(component,this.reference);this.linear=true;this.order.clear();this.damaged.clear();this.sorted=[];this.fallback=[];return this.components;}
  if(this.dirty){this.sorted=[...this.damaged].sort((a,b)=>this.order.get(a)-this.order.get(b));this.dirty=false;}
  return this.sorted;
 }
}
const empty=[];
/** Health writes update membership; parent support, holes and progress remain live. */
export function repairCandidates(components=empty){
 let index=indexes.get(components);
 if(!index||index.length!==components.length){index=new CandidateIndex(components);indexes.set(components,index);}
 return index.values();
}
