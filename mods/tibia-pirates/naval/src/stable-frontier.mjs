/** Decreasing a score retains discovery order, matching a linear scan of an open Set. */
export class StableFrontier{
 data=[];orders=new Map();serial=0;
 push(key,score,cost){
  if(!this.orders.has(key))this.orders.set(key,this.serial++);
  const value={key,score,cost,order:this.orders.get(key)},a=this.data;a.push(value);let i=a.length-1;
  while(i){const p=(i-1)>>1;if(!this.before(value,a[p]))break;a[i]=a[p];i=p;}a[i]=value;
 }
 before(a,b){return a.score<b.score||a.score===b.score&&a.order<b.order;}
 pop(){
  const a=this.data,first=a[0],last=a.pop();if(a.length){let i=0;while(i*2+1<a.length){let c=i*2+1;if(c+1<a.length&&this.before(a[c+1],a[c]))c++;if(!this.before(a[c],last))break;a[i]=a[c];i=c;}a[i]=last;}return first;
 }
}
