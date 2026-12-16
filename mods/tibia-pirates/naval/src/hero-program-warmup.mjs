import {preparePrograms} from './program-preparation.mjs';
/** Keep combat material references alive when the last visible actor dies or leaves. */
export class HeroProgramWarmup{
 constructor(library,scene){this.library=library;this.scene=scene;this.instances=new Map();this.prepared=new WeakSet();this.pending=new WeakMap();this.serial=Promise.resolve();}
 prepare(renderer,camera,target){
  if(this.disposed)return Promise.reject(Error('Hero program warmup has been disposed.'));
  if(this.prepared.has(renderer))return Promise.resolve();
  if(this.pending.has(renderer))return this.pending.get(renderer);
  const work=this.serial.then(async()=>{
   if(this.disposed)return;
   for(const id of this.library.assets.keys())if(!this.instances.has(id)){
    const instance=this.library.create(id);instance.update({heroId:id,itemSlot:1},0);this.instances.set(id,instance);
   }
   const roots=[...this.instances.values()].map(i=>i.root);this.scene.add(...roots);
   try{await preparePrograms(renderer,this.scene,camera,target??null,{draw:()=>!this.disposed});if(!this.disposed)this.prepared.add(renderer);}
   finally{for(const root of roots)root.removeFromParent();}
  }).finally(()=>this.pending.delete(renderer));
  this.serial=work.catch(()=>{});this.pending.set(renderer,work);return work;
 }
 dispose(){if(this.disposed)return;this.disposed=true;for(const instance of this.instances.values())instance.dispose();this.instances.clear();}
}
