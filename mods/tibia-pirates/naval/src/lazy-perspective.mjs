/** A single optional GPU context. Cancelled shader preparation settles before re-entry. */
export class LazyPerspective{
 constructor({create,onReady=()=>{},onRelease=()=>{},onFailure=()=>{}}){Object.assign(this,{create,onReady,onRelease,onFailure});this.value=null;this.job=null;this.generation=0;this.standby=false;this.creations=0;this.reuses=0;}
 get loading(){return Boolean(this.job&&!this.job.cancelled);}
 ensure(){
  if(this.value){this.reuses++;return Promise.resolve(this.value);}
  if(this.job){const job=this.job,generation=this.generation;return job.cancelled?job.promise.then(()=>generation===this.generation?this.ensure():null):job.promise;}
  if(this.retiring){const generation=this.generation;return this.retiring.then(()=>generation===this.generation?this.ensure():null);}
  const job={generation:this.generation,cancelled:false};this.job=job;
  const current=()=>this.job===job&&!job.cancelled&&job.generation===this.generation;
  job.promise=(async()=>{
   let view;
   try{
    view=await this.create(current);job.view=view;if(!view)return null;this.creations++;
    if(!current())return null;
    await view.ready;if(!current())return null;
    await view.warmup();if(!current())return null;
    this.value=view;this.onReady(view);return view;
   }catch(error){if(current())this.onFailure(error);return null;}
   finally{try{if(view&&this.value!==view&&!job.disposed)await view.dispose();}finally{if(this.job===job)this.job=null;}}
  })();
  return job.promise;
 }
 release(){this.standby=false;this.generation++;if(this.job)this.job.cancelled=true;const view=this.value;if(view&&this.job?.view===view)this.job.disposed=true;this.value=null;this.onRelease();const disposal=view?.dispose();if(disposal?.then){const retiring=this.retiring=Promise.resolve(disposal).then(()=>{if(this.retiring===retiring)this.retiring=null;},error=>{if(this.retiring===retiring)this.retiring=null;this.onFailure(error);});}}
}
