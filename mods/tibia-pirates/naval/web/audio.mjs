import {CUES} from '../src/audio-catalog.mjs';
import {getAudioEngine,PirateAudioEngine} from '../src/audio-engine.mjs';
import {mountAudioSettings,bindAudioControls} from '../src/audio-controls.mjs';
import {attenuation} from '../src/audio-policy.mjs';
import {mountGameAudio} from '../src/audio-session.mjs';
import {mountCameraSettings} from '../src/camera-settings-ui.mjs';
const engine=getAudioEngine(),base=new URL('../assets/audio/',import.meta.url);engine.registerBank(base,CUES);
const q=id=>document.getElementById(id),canvas=q('field'),ctx=canvas.getContext('2d'),settings=mountAudioSettings(document.body,engine),releaseControls=bindAudioControls(document.body,engine);
let point={x:6,y:0,z:1},yaw=0,drag=false,raf,chosen='weapon.cannon',disposed=false;
function list(){const search=q('search').value.toLowerCase();q('cue').replaceChildren(...Object.values(CUES).filter(c=>(c.id+' '+c.description).toLowerCase().includes(search)).map(c=>{const option=document.createElement('option');option.value=c.id;option.textContent=c.id.replaceAll('.',' / ');return option;}));if([...q('cue').options].some(o=>o.value===chosen))q('cue').value=chosen;else chosen=q('cue').value;reflect();}
function reflect(){if(!chosen)return;const cue=CUES[chosen];q('description').textContent=cue.description;q('range-label').textContent=Math.round(Math.hypot(point.x,point.y))+' m';q('yaw-label').textContent=Math.round(yaw*180/Math.PI)+'°';q('z-label').textContent=point.z+' m';q('distance').textContent=cue.radius?cue.radius+' m radius':'Centered UI';q('bank').textContent=Object.keys(CUES).length+' cues · '+[...new Map(Object.values(CUES).map(cue=>[cue.asset??cue.id,cue])).values()].reduce((sum,cue)=>sum+cue.variants,0)+' takes';}
async function audition(id=chosen,position=point,options={}){await engine.unlock();return engine.play(id,{owner:'lab',position:CUES[id].radius?position:null,variant:Number(q('variant').value),...options});}
q('unlock').onclick=async()=>{await engine.unlock();q('unlock').textContent='Audio enabled';};q('play').onclick=()=>audition();q('settings').onclick=()=>settings.show();q('search').oninput=list;
q('cue').onchange=()=>{engine.stopOwner('lab');chosen=q('cue').value;reflect();};q('range').oninput=()=>{const angle=Math.atan2(point.y,point.x);point.x=Number(q('range').value)*Math.cos(angle);point.y=Number(q('range').value)*Math.sin(angle);reflect();};q('yaw').oninput=()=>{yaw=Number(q('yaw').value)*Math.PI/180;reflect();};q('z').oninput=()=>{point.z=Number(q('z').value);reflect();};q('stop').onclick=()=>engine.stopOwner('lab');
for(const button of document.querySelectorAll('[data-preset]'))button.onclick=async()=>{
 engine.stopOwner('lab');await engine.unlock();
 if(button.dataset.preset==='volley')for(let i=0;i<12;i++)void audition('weapon.cannon',{x:Math.cos(i)*[6,80,180][i%3],y:Math.sin(i)*[6,80,180][i%3],z:2},{sourceId:'gun-'+i,delay:i*90,variant:i%3});
 if(button.dataset.preset==='whales')for(const [i,id]of ['call.humpback','call.sperm','call.blue','call.orca'].entries())void audition(id,{x:Math.cos(i*2)*40,y:Math.sin(i*2)*40,z:-3},{delay:i*700});
 if(button.dataset.preset==='storm'){void audition('ambient.ocean',null);void audition('ambient.wind',null);void audition('ambient.rain',null);void audition('weather.thunder',{x:-150,y:80,z:40});}
};
function move(e){const r=canvas.getBoundingClientRect(),scale=canvas.width/1100;point.x=((e.clientX-r.left)/r.width*canvas.width-canvas.width/2)/scale;point.y=-( (e.clientY-r.top)/r.height*canvas.height-canvas.height/2)/scale;q('range').value=Math.hypot(point.x,point.y);reflect();}
canvas.onpointerdown=e=>{drag=true;canvas.setPointerCapture(e.pointerId);move(e);};canvas.onpointermove=e=>{if(drag)move(e);};canvas.onpointerup=()=>{drag=false;};
canvas.onkeydown=e=>{const delta={ArrowLeft:[-5,0],ArrowRight:[5,0],ArrowUp:[0,5],ArrowDown:[0,-5]}[e.key];if(delta){e.preventDefault();point.x+=delta[0];point.y+=delta[1];reflect();}};
function frame(){if(disposed)return;engine.update({position:{x:0,y:0,z:1},yaw});
 for(const voice of engine.voices)if(voice.owner==='lab'&&voice.id===chosen&&voice.loop){voice.position={...point};}
 const w=canvas.width,h=canvas.height,scale=w/1100;ctx.clearRect(0,0,w,h);ctx.save();ctx.translate(w/2,h/2);
 ctx.strokeStyle='#24434d';ctx.lineWidth=1;for(let r=50;r<=500;r+=50){ctx.beginPath();ctx.arc(0,0,r*scale,0,Math.PI*2);ctx.stroke();}
 for(let a=0;a<8;a++){ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(Math.cos(a*Math.PI/4)*w,Math.sin(a*Math.PI/4)*w);ctx.stroke();}
 const cue=CUES[chosen];if(cue?.radius){ctx.fillStyle='#e5b66a09';ctx.strokeStyle='#d7af6866';ctx.setLineDash([5,6]);ctx.beginPath();ctx.arc(point.x*scale,-point.y*scale,cue.radius*scale,0,Math.PI*2);ctx.fill();ctx.stroke();ctx.setLineDash([]);}
 ctx.save();ctx.rotate(-yaw);ctx.fillStyle='#82c6c3';ctx.beginPath();ctx.moveTo(0,-15);ctx.lineTo(9,10);ctx.lineTo(0,6);ctx.lineTo(-9,10);ctx.closePath();ctx.fill();ctx.restore();ctx.strokeStyle='#d5b97c';ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(point.x*scale,-point.y*scale);ctx.stroke();ctx.fillStyle='#e5b66a';ctx.beginPath();ctx.arc(point.x*scale,-point.y*scale,7,0,Math.PI*2);ctx.fill();ctx.restore();
 q('stats').textContent=engine.stats().context+' · '+engine.stats().voices+'/32 voices · '+(engine.stats().decodedBytes/1048576).toFixed(1)+' MiB decoded'+(cue?' · gain '+attenuation(cue,Math.hypot(point.x,point.y,point.z-1)).toFixed(3):'');raf=requestAnimationFrame(frame);
}
// Explicit local review API: exercises the same mixer and assets using an offline browser audio graph.
async function offlineReview(){
 const c=new OfflineAudioContext(2,22050*5,22050),mixer=new PirateAudioEngine({storage:null,contextFactory:()=>c});mixer.registerBank(base,CUES);mixer.ensure();mixer.configure({volume:1,effects:1});mixer.update({position:{x:0,y:0,z:1},yaw:0});
 await mixer.preload(['weapon.cannon']);const plays=[];
 for(let i=0;i<32;i++)plays.push(await mixer.play('weapon.cannon',{owner:'offline',position:{x:6,y:0,z:1},sourceId:'gun'+i,variant:0}));
 const rendered=await c.startRendering();let peak=0,left=0,right=0;for(let i=0;i<rendered.length;i++){left+=rendered.getChannelData(0)[i]**2;right+=rendered.getChannelData(1)[i]**2;peak=Math.max(peak,Math.abs(rendered.getChannelData(0)[i]),Math.abs(rendered.getChannelData(1)[i]));}
 return {peak,left,right,accepted:plays.filter(Boolean).length,dropped:mixer.stats().dropped,voices:mixer.stats().voices,decodedBytes:mixer.stats().decodedBytes};
}
async function lifecycleReview(){
 const root=document.createElement('section');document.body.append(root);
 const session=mountGameAudio({root,base,actorId:()=> 'sailor'});
 const state={phase:'harbor',time:0,duration:600,map:{islands:[]},ships:[{id:'boat',team:'azure',x:0,y:0,heading:0,phase:'sailing',vx:5,vy:0,wind:{x:12,y:0},sails:[{deployment:1}]}],crew:[{id:'sailor',team:'azure',local:{x:0,y:0},z:1}],audio:{epoch:'review',sequence:0,events:[]}};
 const pause=()=>new Promise(r=>setTimeout(r,180));
 try{
  await engine.preload(['ambient.port','ambient.ocean','ambient.wind','ambient.wake','ambient.slow-wake','ambient.sail','ui.disconnect']);session.receive(state);session.connection(true);session.frame(performance.now());await pause();
  const port=[...engine.voices].some(v=>v.id==='ambient.port');
  session.receive({...state,phase:'live',time:1});session.frame(performance.now()+200);await pause();
  const ocean=[...engine.voices].some(v=>v.id==='ambient.ocean'),stalePort=[...engine.voices].some(v=>v.id==='ambient.port');
  const wind=[...engine.voices].some(v=>v.id==='ambient.wind'),wake=[...engine.voices].some(v=>v.id==='ambient.wake'),sail=[...engine.voices].some(v=>v.id==='ambient.sail');
  session.receive({...state,phase:'live',time:1.3,ships:state.ships.map(s=>({...s,vx:1}))});session.frame(performance.now()+400);await pause();
  const slowWash={slow:[...engine.voices].some(v=>v.id==='ambient.slow-wake'),fast:[...engine.voices].some(v=>v.id==='ambient.wake')};
  session.receive({...state,phase:'live',time:1.6,ships:state.ships.map(s=>({...s,vx:0}))});session.frame(performance.now()+600);await pause();
  const restingWash={slow:[...engine.voices].some(v=>v.id==='ambient.slow-wake'),fast:[...engine.voices].some(v=>v.id==='ambient.wake')};
  session.receive({...state,phase:'live',time:2,campaign:{phase:'intro'}});session.frame(performance.now()+800);await pause();
  const loadSaveQuiet=![...engine.voices].some(v=>v.owner.startsWith('voyage-'));
  session.receive({...state,phase:'live',time:3});
  const beforeDisconnect=engine.stats().played;session.connection(false);await pause();const disconnected=engine.stats().played>beforeDisconnect;
  session.dispose();await pause();return {port,ocean,stalePort,wind,wake,sail,slowWash,restingWash,loadSaveQuiet,disconnected,remaining:[...engine.voices].filter(v=>v.owner.startsWith('voyage-')).length};
 }finally{session.dispose();root.remove();}
}
async function menuReview(){
 const root=document.createElement('section'),button=document.createElement('button'),canvas=document.createElement('canvas'),nav=document.createElement('div');button.textContent='Inventory';nav.className='pirates-menu';nav.append(button);root.append(nav,canvas);document.body.append(root);
 const session=mountGameAudio({root,base,actorId:()=> 'sailor'}),renderer={presentation:{value:{quality:'low',fov:70,sensitivity:1,invertY:false,cinematic:false,adaptive:false}},configurePresentation(patch){Object.assign(this.presentation.value,patch);}};
 const view=mountCameraSettings({root,renderer,canvas,release:()=>{}}),calls=[],nativePlay=engine.play;
 engine.play=function(id,...args){if(args[0]?.owner===root.getAttribute('data-pirates-audio-controls')||String(args[0]?.owner).startsWith('voyage-'))calls.push(id);return nativePlay.call(this,id,...args);};
 const hover=()=>button.dispatchEvent(new PointerEvent('pointerover',{bubbles:true,pointerType:'mouse'})),pause=()=>new Promise(r=>setTimeout(r,30));
 try{
  session.receive({phase:'live',time:1,ships:[],crew:[],audio:{epoch:'menu-review',sequence:0,events:[]}});
  hover();button.click();await session.play('ui.chart');await pause();const gameplay=calls.splice(0);
  view.show();await pause();hover();button.click();await pause();const ordinaryDialog=calls.splice(0);root.querySelector('.naval-view-settings').close();await pause();calls.length=0;
  document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));await pause();hover();button.click();await pause();const escapeMenu=calls.splice(0);
  document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));await pause();hover();button.click();await pause();const resumed=calls.splice(0);
  view.dispose();document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));await pause();const fishingEscape=root.querySelector('.pirates-audio-settings').open;
  return {gameplay,ordinaryDialog,escapeMenu,resumed,fishingEscape};
 }finally{engine.play=nativePlay;view.dispose();session.dispose();root.remove();}
}
async function bossMechanismReview(){
 const root=document.createElement('section');document.body.append(root);const session=mountGameAudio({root,base,actorId:()=> 'sailor'}),nativePlay=engine.play,accepted=[];
 const state={phase:'live',time:0,duration:600,map:{islands:[]},ships:[{id:'boat',team:'azure',x:0,y:0,heading:0,phase:'sailing',vx:0,vy:0,cannons:[{id:'gun',x:1,y:0,yaw:0,pitch:0}],sails:[{id:'sail',x:0,y:1,trim:0}]}],crew:[{id:'sailor',team:'azure',local:{x:0,y:0},z:1}],creatures:[],audio:{epoch:'boss-review',sequence:0,events:[]}};
 engine.play=function(id,options={}){const ours=String(options.owner).startsWith('voyage-');return nativePlay.call(this,id,ours?{...options,variant:0,volume:.001}:options).then(voice=>{if(voice&&ours)accepted.push(id);return voice;});};
 let now=performance.now();const pause=()=>new Promise(r=>setTimeout(r,180)),tick=async()=>{session.receive(structuredClone(state));session.frame(now+=300);await pause();};
 try{
  await engine.preload(['weapon.rotate','rigging.trim','leviathan.call','leviathan.pain','leviathan.death','kraken.arm','kraken.emerge']);session.connection(true);await tick();
  state.time=.1;state.audio.sequence=1;state.audio.events=[{id:1,time:.1,cue:'rigging.trim',sourceId:'boat',position:{x:0,y:0,z:1}}];await tick();const legacyTrimSilent=!accepted.includes('rigging.trim');
  state.time=.3;state.ships[0].cannons[0].yaw=.2;state.ships[0].sails[0].trim=.2;await tick();const moving=[...engine.voices].filter(v=>['weapon.rotate','rigging.trim'].includes(v.id)).map(v=>v.id).sort();
  state.time=.8;await tick();const stopped=![...engine.voices].some(v=>['weapon.rotate','rigging.trim'].includes(v.id));
  state.time=1;state.creatures=[{id:'lev',speciesId:'sea-leviathan',x:3,y:0,z:0,hp:1000,maxHp:1000,state:'wild'}];await tick();state.time=1.2;state.creatures[0].hp=900;await tick();state.time=1.4;state.creatures[0].hp=0;state.creatures[0].state='dead';await tick();
  state.time=2;state.creatures.push({id:'k',speciesId:'sea-kraken',x:3,y:0,z:0,hp:1000,krakenRevealed:true,state:'wild'});state.audio.events.push(...Array.from({length:8},(_,i)=>({id:i+2,time:2,cue:'kraken.grip',sourceId:'k',position:{x:3,y:0,z:0}})));state.audio.sequence=9;await tick();
  const krakenCalls=accepted.filter(id=>['kraken.arm','kraken.grip','kraken.emerge'].includes(id));session.dispose();await pause();return {legacyTrimSilent,moving,stopped,leviathan:accepted.filter(id=>id.startsWith('leviathan.')),krakenCalls,remaining:[...engine.voices].filter(v=>v.owner.startsWith('voyage-')).length};
 }finally{session.dispose();engine.play=nativePlay;root.remove();}
}
window.audioLab={engine,audition,offlineReview,lifecycleReview,menuReview,bossMechanismReview};list();q('cue').value=chosen;frame();
addEventListener('pagehide',()=>{disposed=true;cancelAnimationFrame(raf);engine.stopOwner('lab');settings.dispose();releaseControls();},{once:true});
