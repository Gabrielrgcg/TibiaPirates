export const WORLD_CHANNELS=Object.freeze(['world','trade','help']);

/** Session-only chat is routed before snapshot sharing; private messages never enter public events. */
export class WorldChat{
 constructor(world){this.world=world;this.members=new Map();this.messages=new Map();this.rates=new Map();this.serial=0;}
 channels(id){let set=this.members.get(id);if(!set){set=new Set();this.members.set(id,set);}return set;}
 join(id,channel,joined=true){if(!WORLD_CHANNELS.includes(channel)||typeof joined!=='boolean')throw Error('Choose a valid channel.');const set=this.channels(id);joined?set.add(channel):set.delete(channel);return {ok:true,channels:[...set]};}
 forget(id){this.members.delete(id);this.messages.delete(id);this.rates.delete(id);}
 send(actor,{text,channel,recipient}){
  const w=this.world;if(typeof text!=='string'||!text.trim()||text.length>220||/[\u0000-\u001f\u007f]/.test(text))throw Error('Use a short single-line message.');
  if(channel!==undefined&&recipient!==undefined)throw Error('Choose one chat route.');
  let targets,route='local',to;
  if(recipient!==undefined){if(typeof recipient!=='string'||recipient.length>29)throw Error('Character is offline or unavailable.');const target=w.crew.find(a=>a.connected!==false&&a.name.toLowerCase()===recipient.trim().toLowerCase());if(!target)throw Error('Character is offline or unavailable.');to=target.name;route='private';targets=[...new Set([actor.id,target.id])];}
  else if(channel!==undefined&&channel!=='local'){if(!WORLD_CHANNELS.includes(channel))throw Error('Choose a valid channel.');if(!this.channels(actor.id).has(channel))throw Error('Join this channel before speaking.');route=channel;targets=w.crew.filter(a=>a.connected!==false&&this.channels(a.id).has(channel)).map(a=>a.id);}
  else{const p=w.point(actor);targets=w.crew.filter(a=>{const q=w.point(a);return a.connected!==false&&Math.hypot(p.x-q.x,p.y-q.y)<=48&&Math.abs(p.z-q.z)<1.1;}).map(a=>a.id);}
  const rate=this.rates.get(actor.id);if(rate&&w.time-rate.at<10&&rate.count>=6)throw Error('You are speaking too quickly.');this.rates.set(actor.id,rate&&w.time-rate.at<10?{at:rate.at,count:rate.count+1}:{at:w.time,count:1});
  const message={id:++this.serial,actor:actor.id,name:actor.name,text:text.trim(),channel:route,...(to?{recipient:to}:{}),time:w.epoch()};
  for(const id of targets){const list=this.messages.get(id)??[];list.push(message);if(list.length>30)list.shift();this.messages.set(id,list);}return {ok:true};
 }
 snapshot(id){return {version:1,channels:[...this.channels(id)],available:WORLD_CHANNELS,messages:this.messages.get(id)??[]};}
}
