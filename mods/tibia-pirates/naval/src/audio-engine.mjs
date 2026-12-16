import {attenuation,audioPoint,chooseVictim,clamp,loadSettings,occluded,audioAssetFile} from './audio-policy.mjs';

const MEMORY=32*1024*1024,SHARED=Symbol.for('tibiacamp.audio.v1');
const clock=()=>globalThis.performance?.now()??0;
export class PirateAudioEngine{
 constructor({storage,contextFactory,fetchImpl=globalThis.fetch}={}){
  if(storage===undefined){try{storage=globalThis.localStorage;}catch{storage=null;}}
  this.storage=storage;this.settings=loadSettings(storage);this.contextFactory=contextFactory??(()=>new AudioContext({latencyHint:'interactive'}));this.fetch=fetchImpl?.bind(globalThis);
  this.bank=new Map();this.cache=new Map();this.loading=new Map();this.cacheBytes=0;this.voices=new Set();this.pending=0;this.ownerVersions=new Map();this.last=new Map();this.listeners=new Set();this.counters={played:0,dropped:0,failures:0};
  this.listener={x:0,y:0,z:1};this.yaw=0;this.hidden=false;this.buses={};this.disposed=false;this.errors=new Set();
 }
 registerBank(base,catalog){for(const cue of Object.values(catalog))this.bank.set(cue.id,{...cue,urls:Array.from({length:cue.variants},(_,i)=>new URL(audioAssetFile(cue,i),base).href)});}
 registerExternal(urls,balance={}){for(const [id,url]of Object.entries(urls))this.bank.set(id,{id,urls:[url],volume:balance[id]??1,bus:'ui',radius:0,near:0,priority:75,cooldown:35,loop:false});}
 ensure(){
  if(this.context||this.disposed)return this.context;
  try{this.context=this.contextFactory();}catch{return null;}
  const c=this.context;this.offline=typeof c.startRendering==='function';this.master=c.createGain();this.compressor=c.createDynamicsCompressor();this.ceiling=c.createWaveShaper();
  // Sample-domain ceiling after compression: headroom without a custom worklet or external DSP dependency.
  this.ceiling.curve=Float32Array.from({length:4097},(_,i)=>.891*Math.tanh((i/2048-1)/.891));
  this.master.connect(this.compressor);this.compressor.connect(this.ceiling);this.ceiling.connect(c.destination);
  for(const name of ['effects','creatures','ambience','ui']){const bus=c.createGain();bus.connect(this.master);this.buses[name]=bus;}
  this.applySettings();return c;
 }
 async unlock(){const c=this.ensure();if(c&&!this.hidden&&c.state==='suspended')try{await c.resume();}catch{/* A subsequent real gesture can retry browser activation. */}}
 bind(document=globalThis.document){
  if(this.bound||!document)return;this.bound=true;
  const unlock=()=>void this.unlock(),visibility=()=>this.setHidden(document.hidden);
  for(const event of ['pointerdown','keydown'])document.documentElement.addEventListener(event,unlock,{capture:true,passive:true});
  document.addEventListener('visibilitychange',visibility);
  this.unbind=()=>{for(const event of ['pointerdown','keydown'])document.documentElement.removeEventListener(event,unlock,true);document.removeEventListener('visibilitychange',visibility);};
  this.hidden=document.hidden;
 }
 configure(patch){
  this.settings=loadSettings({getItem:()=>JSON.stringify({...this.settings,...patch})});
  try{this.storage?.setItem('tw.sound',JSON.stringify(this.settings));}catch{/* Session preferences remain usable when storage is blocked. */}
  this.applySettings();for(const fn of this.listeners)fn(this.settings);
 }
 onSettings(fn){this.listeners.add(fn);return ()=>this.listeners.delete(fn);}
 applySettings(){
  const c=this.context;if(!c)return;
  this.master.channelCount=this.settings.output==='mono'?1:2;this.master.channelCountMode='explicit';
  this.master.gain.setTargetAtTime(this.hidden||this.settings.muted?0:this.settings.volume,c.currentTime,.025);
  for(const [name,bus]of Object.entries(this.buses))bus.gain.setTargetAtTime(this.settings[name]*(name==='ambience'&&clock()<(this.duckUntil??0)?.32:1),c.currentTime,.06);
  this.compressor.threshold.value=this.settings.range==='reduced'?-26:-12;this.compressor.ratio.value=this.settings.range==='reduced'?8:4;this.compressor.knee.value=12;this.compressor.attack.value=.003;this.compressor.release.value=.2;
  for(const voice of this.voices)if(voice.panner)voice.panner.panningModel=this.settings.output==='headphones'?'HRTF':'equalpower';
 }
 setHidden(hidden){
  if(this.hidden===hidden)return;this.hidden=hidden;clearTimeout(this.suspendTimer);
  if(hidden){for(const v of [...this.voices])this.stop(v,.08);this.applySettings();this.suspendTimer=setTimeout(()=>{if(this.hidden)void this.context?.suspend().catch(()=>{});},120);}
  else{this.applySettings();void this.unlock();}
 }
 async buffer(url){
  const cached=this.cache.get(url);if(cached){this.cache.delete(url);this.cache.set(url,cached);return cached.buffer;}
  if(this.loading.has(url))return this.loading.get(url);
  if(this.loading.size>=8)return null;
  const promise=(async()=>{
   try{
    const response=await this.fetch(url,{credentials:'same-origin'});if(!response.ok)throw Error('HTTP '+response.status);
    const buffer=await this.context.decodeAudioData(await response.arrayBuffer()),bytes=buffer.length*buffer.numberOfChannels*4;
    if(bytes>MEMORY)return null;
    for(const [key,item]of this.cache){if(this.cacheBytes+bytes<=MEMORY)break;if([...this.voices].some(v=>v.source.buffer===item.buffer))continue;this.cache.delete(key);this.cacheBytes-=item.bytes;}
    if(this.cacheBytes+bytes>MEMORY)return null;
    this.cache.set(url,{buffer,bytes});this.cacheBytes+=bytes;return buffer;
   }catch(error){this.counters.failures++;if(!this.errors.has(url)){this.errors.add(url);globalThis.console?.warn('Audio cue unavailable:',url,error.message);}return null;}
   finally{this.loading.delete(url);}
  })();this.loading.set(url,promise);return promise;
 }
 async preload(ids){if(!this.ensure())return;for(const id of ids){const cue=this.bank.get(id);if(cue)await this.buffer(cue.urls[0]);}}
 async play(id,{owner='ui',position=null,sourceId=null,volume=1,rate=1,delay=0,variant,loop,priority}={}){
  const cue=this.bank.get(id),now=clock(),version=this.ownerVersions.get(owner)??0;
  if(!cue||this.hidden||this.settings.muted||!this.context||(!this.offline&&this.context.state!=='running')||this.pending>=32)return false;
  if(cue.radius&&!position)return false;
  const spatial=!!cue.radius;
  if(spatial&&attenuation(cue,Math.hypot(position.x-this.listener.x,position.y-this.listener.y,(position.z??0)-this.listener.z))===0)return false;
  const key=owner+':'+(cue.cooldownGroup??id)+':'+(sourceId??''),previous=this.last.get(key);
  if(now-(previous?.time??-Infinity)<cue.cooldown&&!(cue.cooldownPreempt&&previous.id!==id))return false;
  const reservation={time:now,id};this.last.set(key,reservation);if(this.last.size>512)this.last.delete(this.last.keys().next().value);
  const selected=variant??Math.floor(Math.random()*cue.urls.length),url=cue.urls[Math.abs(selected)%cue.urls.length];
  this.pending++;let buffer;try{buffer=await this.buffer(url);}finally{this.pending--;}
  if(!buffer||this.hidden||this.settings.muted||(!this.offline&&this.context.state!=='running')||(this.ownerVersions.get(owner)??0)!==version||clock()-now>400+delay)return false;
  if(cue.cooldownGroup&&this.last.get(key)!==reservation)return false;
  const c=this.context,voice={owner,id,cue,position:position?{...position}:null,sourceId,volume:clamp(volume,0,2),priority:priority??cue.priority,spatial,started:now,loop:loop??cue.loop};
  if(cue.exclusiveGroup&&sourceId)for(const prior of [...this.voices])if(prior.owner===owner&&prior.sourceId===sourceId&&prior.cue.exclusiveGroup===cue.exclusiveGroup)this.stop(prior,.04);
  const victim=chooseVictim([...this.voices],voice);if(victim===false){this.counters.dropped++;return false;}if(victim)this.stop(victim,0);
  voice.source=c.createBufferSource();voice.source.buffer=buffer;voice.source.loop=voice.loop;voice.source.playbackRate.value=clamp(rate,.5,2);
  voice.filter=c.createBiquadFilter();voice.filter.type='lowpass';voice.gain=c.createGain();voice.gain.gain.value=0;
  if(cue.loop){voice.highpass=c.createBiquadFilter();voice.highpass.type='highpass';voice.highpass.frequency.value=cue.highpassHz??180;voice.highpass.Q.value=Math.SQRT1_2;voice.source.connect(voice.highpass);voice.highpass.connect(voice.filter);}
  else voice.source.connect(voice.filter);
  let output=voice.filter;
  if(spatial){voice.panner=c.createPanner();voice.panner.panningModel=this.settings.output==='headphones'?'HRTF':'equalpower';voice.panner.rolloffFactor=0;output.connect(voice.panner);output=voice.panner;}
  output.connect(voice.gain);voice.gain.connect(this.buses[cue.bus]);
  voice.source.onended=()=>this.release(voice);this.voices.add(voice);this.updateVoice(voice);
  const distance=spatial?Math.hypot(position.x-this.listener.x,position.y-this.listener.y,(position.z??0)-this.listener.z):0;
  const propagation=cue.propagation&&distance>50?distance/343:0;
  voice.source.start(c.currentTime+Math.max(0,delay/1000-(clock()-now)/1000)+propagation);
  if(voice.priority>=95){this.duckUntil=clock()+750;this.applySettings();clearTimeout(this.duckTimer);this.duckTimer=setTimeout(()=>this.applySettings(),800);}
  this.counters.played++;return voice;
 }
 updateVoice(voice){
  if(!this.context||voice.stopping)return;
  const {cue}=voice,c=this.context,distance=voice.spatial?Math.hypot(voice.position.x-this.listener.x,voice.position.y-this.listener.y,(voice.position.z??0)-this.listener.z):0;
  let gain=attenuation(cue,distance)*voice.volume;
  if(voice.paused)gain=0;else if(voice.menu&&cue.bus!=='ui')gain*=.6;
  if(voice.spatial){
   if(!voice.blockAt||clock()-voice.blockAt>150){voice.blockAt=clock();voice.blocked=occluded(this.listener,voice.position,this.islands);}
   if(voice.blocked)gain*=.5;
   const p=audioPoint(this.settings.output==='mono'?this.listener:voice.position);
   for(const axis of ['X','Y','Z'])voice.panner['position'+axis].setTargetAtTime(p[axis.toLowerCase()],c.currentTime,.025);
  }
  voice.filter.frequency.setTargetAtTime(voice.blocked?1800:cue.underwater&&this.listener.z>=0?1800:Math.max(1000,18000*(1-(distance/(cue.radius||1))*.9)),c.currentTime,.05);
  voice.gain.gain.setTargetAtTime(gain,c.currentTime,voice.loop?.12:.012);
  if(voice.loop&&voice.spatial&&gain===0)this.stop(voice,.08);
 }
 update({position=this.listener,yaw=this.yaw,pitch=0,islands=[],sources=new Map(),paused=false,menu=false}={}){
  this.listener=position;this.yaw=yaw;this.islands=islands;
  const c=this.context;if(!c)return;
  const p=audioPoint(position),forward={x:-Math.sin(yaw)*Math.cos(pitch),y:-Math.sin(pitch),z:-Math.cos(yaw)*Math.cos(pitch)},up={x:-Math.sin(yaw)*Math.sin(pitch),y:Math.cos(pitch),z:-Math.cos(yaw)*Math.sin(pitch)};
  for(const axis of ['X','Y','Z']){const key=axis.toLowerCase();c.listener['position'+axis].setTargetAtTime(p[key],c.currentTime,.025);c.listener['forward'+axis].setTargetAtTime(forward[key],c.currentTime,.025);c.listener['up'+axis].setTargetAtTime(up[key],c.currentTime,.025);}
  for(const v of this.voices){if(v.sourceId&&v.loop&&sources.has(v.sourceId))v.position=sources.get(v.sourceId);v.paused=paused&&v.cue.bus!=='ui';v.menu=menu;this.updateVoice(v);}
 }
 stop(voice,fade=.05){
  if(!voice||voice.stopping)return;voice.stopping=true;this.voices.delete(voice);
  if(!this.context)return;
  voice.gain.gain.cancelScheduledValues(this.context.currentTime);voice.gain.gain.setTargetAtTime(0,this.context.currentTime,Math.max(.001,fade/3));
  try{voice.source.stop(this.context.currentTime+fade);}catch{/* Already-ended sources are released by onended. */}
 }
 release(voice){this.voices.delete(voice);voice.source.disconnect();voice.highpass?.disconnect();voice.filter.disconnect();voice.panner?.disconnect();voice.gain.disconnect();voice.source.buffer=null;}
 stopOwner(owner){this.ownerVersions.set(owner,(this.ownerVersions.get(owner)??0)+1);for(const v of [...this.voices])if(v.owner===owner)this.stop(v);}
 stats(){return {...this.counters,voices:this.voices.size,positional:[...this.voices].filter(v=>v.spatial).length,decodedBytes:this.cacheBytes,pending:this.pending,context:this.context?.state??'locked'};}
 dispose(){this.disposed=true;clearTimeout(this.suspendTimer);clearTimeout(this.duckTimer);this.unbind?.();for(const v of [...this.voices])this.stop(v,0);this.cache.clear();this.cacheBytes=0;void this.context?.close();}
}
export function getAudioEngine(){const engine=globalThis[SHARED]??=new PirateAudioEngine();engine.bind();return engine;}
