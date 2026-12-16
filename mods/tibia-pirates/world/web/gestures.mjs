/** One gesture owns the press until every button is released. Coordinates are CSS pixels. */
export class PointerGesture{
 constructor(){this.cancel();}
 get active(){return this.buttons.size>0;}
 get both(){return this.chord&&this.mode==='third'&&this.canOrbit&&this.buttons.has(0)&&this.buttons.has(2);}
 down({button,x,y,mode,hit=null,shiftKey=false,ctrlKey=false,altKey=false,camera=true}){
  if(![0,2].includes(button))return null;
  if(!this.active){Object.assign(this,{start:{x,y},last:{x,y},mode,hit,button,shiftKey,ctrlKey,altKey,drag:null,chord:false,canOrbit:camera});}
  this.buttons.add(button);if(this.buttons.has(0)&&this.buttons.has(2)){this.chord=true;this.drag=null;return {kind:mode==='p45'?'look':this.canOrbit?'both':'consumed',hit:this.hit};}return null;
 }
 move({x,y}){
  if(!this.active)return {kind:'idle'};const dx=x-this.last.x,dy=y-this.last.y;this.last={x,y};
  if(this.chord)return {kind:this.both?'camera':'consumed',dx,dy,turnCharacter:true};
  if(!this.drag&&Math.hypot(x-this.start.x,y-this.start.y)>=5)this.drag=this.button===0&&this.hit?.movable?'item-drag':this.mode==='third'&&this.canOrbit?'camera':'consumed';
  return {kind:this.drag??'pending',dx,dy,hit:this.hit,turnCharacter:this.button===2};
 }
 syncButtons(buttons,{x,y}){
  if(!this.active)return [];const actions=[];
  for(const [button,mask]of [[0,1],[2,2]])if(buttons&mask&&!this.buttons.has(button)){const result=this.down({button,x,y,mode:this.mode,hit:this.hit});if(result)actions.push(result);}
  if(this.chord&&buttons)for(const [button,mask]of [[0,1],[2,2]])if(!(buttons&mask)&&this.buttons.has(button))actions.push(this.up({button,x,y}));return actions;
 }
 up({button,x,y}){
  if(!this.buttons.has(button))return {kind:'end'};this.buttons.delete(button);
  const kind=this.chord?'end':this.drag==='item-drag'?'drop':this.drag?'end':'click';
  const result={kind,hit:this.hit,button,x,y,shiftKey:this.shiftKey,ctrlKey:this.ctrlKey,altKey:this.altKey};if(!this.active)this.cancel();return result;
 }
 cancel(){this.buttons=new Set();this.drag=null;this.chord=false;this.hit=null;}
}
