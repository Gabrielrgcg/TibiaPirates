/** A shared cooperative deadline. Jobs yield between bounded units of CPU work. */
export class PreparationBudget{
 constructor(milliseconds,now=()=>performance.now()){this.now=now;this.started=now();this.deadline=this.started+milliseconds;this.steps=0;}
 get available(){return this.now()<this.deadline;}
 advance(job){while(this.available){const result=job.next();this.steps++;if(result.done)return result;}return {done:false};}
 get milliseconds(){return this.now()-this.started;}
}
