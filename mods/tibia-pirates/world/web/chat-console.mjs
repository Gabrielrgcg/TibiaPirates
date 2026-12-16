const option=(text,value)=>new Option(text,value);
const channels=['world','trade','help'];
export class WorldChatConsole{
 constructor(root,command,canvas){
  Object.assign(this,{root,command,canvas,notices:[],route:'local',routeRevision:0,last:null});const form=root.querySelector('.world-chat');this.form=form;this.input=form.querySelector('#world-chat-input');this.input.dataset.chatText='';
  this.routes=document.createElement('select');this.routes.setAttribute('aria-label','Chat channel');for(const name of ['local',...channels,'private'])this.routes.add(option(name[0].toUpperCase()+name.slice(1),name));for(const o of this.routes.options)o.disabled=o.value!=='local';
  this.recipient=document.createElement('input');this.recipient.maxLength=29;this.recipient.placeholder='Character name';this.recipient.setAttribute('aria-label','Private message recipient');this.recipient.hidden=true;form.prepend(this.routes,this.recipient);
  this.routes.onchange=()=>void this.selectRoute(this.routes.value);
  this.recipient.oninput=()=>{this.routeRevision++;this.render();};form.onsubmit=e=>{e.preventDefault();void this.send();};
  this.leave=document.createElement('button');this.leave.type='button';this.leave.textContent='Leave channel';this.leave.hidden=true;this.leave.onclick=()=>void this.leaveChannel();form.append(this.leave);
 }
 notice(text){this.notices.push(String(text));if(this.notices.length>60)this.notices.shift();this.render();}
 activate(route){this.route=this.routes.value=route;this.recipient.hidden=route!=='private';this.render();}
 async selectRoute(route){
  const revision=++this.routeRevision;this.pendingRoute=false;
  if(route!=='local'&&!this.supported){this.routes.value=this.route;this.notice('Re-enter the world after the server update to use routed chat.');return;}
  if(!channels.includes(route)){this.activate(route);return;}
  this.pendingRoute=true;
  const result=await this.command({action:'chat-join',channel:route},{keep:true});
  if(this.disposed||revision!==this.routeRevision)return;
  this.pendingRoute=false;if(result)this.activate(route);else this.routes.value=this.route;
 }
 async leaveChannel(){
  const route=this.route;if(!channels.includes(route)||this.pendingRoute)return;
  const revision=++this.routeRevision;this.pendingRoute=true;
  const result=await this.command({action:'chat-join',channel:route,joined:false},{keep:true});
  if(this.disposed||revision!==this.routeRevision)return;
  this.pendingRoute=false;if(result)this.activate('local');
 }
 receive(chat){
  const supported=chat?.version===1;
  if(!supported){this.supported=false;this.routeRevision++;this.pendingRoute=false;this.chat=null;this.last=null;for(const o of this.routes.options)o.disabled=o.value!=='local';this.render();return;}
  this.supported=true;for(const o of this.routes.options)o.disabled=false;const key=JSON.stringify(chat);if(key===this.last)return;this.last=key;this.chat=chat;this.render();
 }
 message(name){if(!this.supported){this.notice('Private chat is not available on this server yet.');return;}this.routeRevision++;this.pendingRoute=false;this.root.querySelector('.world-log').hidden=false;this.root.querySelector('.world-quests').hidden=true;this.recipient.value=name;this.activate('private');this.input.focus();}
 async send(){
  if(this.disposed||this.sending)return;
  if(this.pendingRoute){this.notice('Wait for the channel change before sending.');return;}
  if(this.route!=='local'&&!this.supported){this.notice('Routed chat is not available on this server yet.');return;}
  const draft=this.input.value,text=draft.trim(),revision=this.routeRevision;if(!text)return;
  const data={action:'chat',text,...(this.route==='private'?{recipient:this.recipient.value}:this.route!=='local'?{channel:this.route}:{})};
  this.sending=true;try{if(await this.command(data,{keep:true})&&!this.disposed&&this.input.value===draft&&revision===this.routeRevision){this.input.value='';this.canvas.focus();}}finally{this.sending=false;}
 }
 render(){const log=this.root.querySelector('.world-log');const text=this.recipient.value.trim().toLowerCase(),messages=(this.chat?.messages??[]).filter(m=>m.channel===this.route&&(this.route!=='private'||!text||[m.name,m.recipient].some(n=>n?.toLowerCase()===text)));const lines=[...this.notices,...messages.map(m=>(m.channel==='private'?'['+m.name+' → '+m.recipient+'] ':m.name+': ')+m.text)];log.replaceChildren(...lines.map(t=>{const n=document.createElement('div');n.textContent=t;return n;}));log.scrollTop=log.scrollHeight;this.leave.hidden=!channels.includes(this.route);this.input.placeholder=this.route==='private'?'Send a private message…':this.route==='local'?'Say something nearby…':'Speak in '+this.route+'…';}
 dispose(){this.disposed=true;this.routeRevision++;this.form.onsubmit=null;this.routes.onchange=this.recipient.oninput=this.leave.onclick=null;}
}
