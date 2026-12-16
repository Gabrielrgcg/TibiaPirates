import {mountShipWars,HttpShipWarsTransport} from '../avatar-client.mjs';
import {ACTIVITIES,MATERIAL_NAMES,BOAT_MATERIALS,OBJECTIVES} from './catalog.mjs';
import * as THREE from '../../vendor/three/three.module.min.js';
import {campaignShipyard} from '../campaign-shipyard-ui.mjs';
import {openEventStream} from '../event-stream.mjs';
import {SNAPSHOT_PROTOCOL,snapshotReceiver} from '../snapshot-codec.mjs';
import {SnapshotFragments} from './snapshot-fragments.mjs';

export async function mountLanternSea({element,character,onExit=()=>location.assign('/'),base='/lantern'}={}){
 const style=document.createElement('link');style.rel='stylesheet';style.href=new URL('../../web/lantern.css',import.meta.url).href;document.head.append(style);
 class Transport extends HttpShipWarsTransport{
  constructor(){super(base,{credentials:'same-origin',requestTimeout:10000});}
  merge(state){return state?.lantern?{...state,lantern:{...this.chart,...state.lantern}}:state;}
  async request(...args){const result=await super.request(...args);if(result.state)result.state=this.merge(result.state);return result;}
  async connect(options){const result=await super.connect({...options,crew:new URLSearchParams(location.search).get('crew')});this.crewCode=result.crewCode;
   const response=await fetch(base+'/api/chart',{credentials:'same-origin',headers:{Authorization:'Bearer '+this.token}});if(!response.ok)throw Error('The world chart could not be loaded.');this.chart=await response.json();result.state=this.merge(result.state);return result;
  }
  subscribe(onState,onConnection){
   this.events?.close();const frames=new SnapshotFragments(snapshotReceiver(state=>onState(this.merge(state))));
   this.events=openEventStream(this.base+'/api/events',{token:this.token,credentials:'same-origin',headers:{'X-Naval-Snapshots':SNAPSHOT_PROTOCOL},onEvent:(name,data)=>frames.receive(name,data),onConnection});
  }
 }
 const transport=new Transport();let game;
 try{game=await mountShipWars({element,transport,character,onExit,presentation:{quality:'balanced'},maxFps:30});}catch(error){style.remove();throw error;}
 const root=element.querySelector('.shipwars');root.classList.add('lantern-world');root.setAttribute('aria-label','The Lantern Sea open world');
 const panel=document.createElement('aside');panel.className='lantern-journal';panel.innerHTML='<div class="lantern-kicker">TIBIA PIRATES</div><h1>The Lantern Sea</h1><p class="lantern-status" role="status"></p><div class="lantern-chapter"></div><div class="lantern-objectives"></div><nav class="lantern-tools"><button data-journal>Journal</button><button data-board>Board ship</button><button data-passages>Passage</button><button data-refit>Ship projects</button><button data-help>Rescue me</button><button data-leave>Return to Pirates</button></nav><p class="lantern-crew"></p>';
 root.append(panel);
 const hint=document.createElement('button');hint.className='lantern-interact';hint.hidden=true;root.append(hint);
 const marker=document.createElement('div');marker.className='lantern-world-marker';root.append(marker);
 const dialog=document.createElement('dialog');dialog.className='lantern-dialog';root.append(dialog);
 let journal=game.state.lantern,lastRevision=-1,lastNearby='',busy=false,disposed=false,frameId,choice=null,yard=null;
 const button=(text,action)=>{const b=document.createElement('button');b.type='button';b.textContent=text;b.onclick=()=>void action();return b;};
 const notice=message=>{panel.querySelector('.lantern-status').textContent=message;};
 const close=()=>{dialog.close();game.renderer.canvas.focus();};
 const show=(title,text)=>{game.renderer.cameraInput?.(0,0);transport.input({gestureCancel:true,cancelWalk:true});if(document.pointerLockElement)document.exitPointerLock();dialog.replaceChildren();const h=document.createElement('h2');h.textContent=title;const p=document.createElement('p');p.textContent=text;dialog.append(h,p,button('Close',close));dialog.showModal();};
 async function command(payload){
  if(busy)return;busy=true;
  try{const result=await transport.request('world',payload);if(result.state)game.resetView(result.state,{resetCamera:false});journal=result.state?.lantern??journal;if(result.message)notice(result.message);refresh(true);return result;}
  catch(error){notice(error.message);return null;}finally{busy=false;}
 }
 const interact=async()=>{
  if(!choice)return;const site=journal.sites.find(s=>s.id===choice.site),city=journal.cities.find(c=>c.npc===site?.id);
  if(city){
   show(city.person+' · '+city.role,city.greeting);
   if(!journal.progress.ports.includes(city.id)||journal.progress.location!==city.id)dialog.prepend(button('Register at '+city.name,async()=>{await command({action:'register',city:city.id});close();}));
   const objective=journal.objectives.find(o=>o.site===site.id);
   if(objective)dialog.prepend(button(objective.title,async()=>{await command({action:'interact',site:site.id});close();}));
   for(const contract of journal.contracts.filter(c=>c.city===city.id))dialog.append(button(contract.title+' · '+contract.reward+' salvage',async()=>{await command({action:'contract',id:contract.id});close();}));
   for(const [id,a]of Object.entries(ACTIVITIES))if(a.city===city.id){
    const section=document.createElement('section'),h=document.createElement('h3'),p=document.createElement('p');h.textContent=a.name;p.textContent=a.crew+' · '+a.reward+'. '+a.risk;
    section.append(h,p,button('Prepare '+a.name,async()=>{const result=await command({action:'activity',activity:id});if(result){sessionStorage.setItem('pirates.lantern.return','1');location.assign(a.path+(a.path.includes('?')?'&':'?')+'lantern=1');}}));dialog.append(section);
    if(id==='fishing')section.append(button('Prepare public fishing competition',async()=>{const result=await command({action:'activity',activity:'fishing'});if(result){sessionStorage.setItem('pirates.lantern.return','1');location.assign('/?activity=fishing&lantern=1');}}));
   }
  }else await command({action:choice.kind==='event'?'public-event':'interact',site:choice.site});
 };
 hint.onclick=()=>void interact();
 panel.querySelector('[data-leave]').onclick=onExit;
 panel.querySelector('[data-board]').onclick=()=>void command({action:journal.progress.completed.includes('launch-trial')?'board':'depart'});
 panel.querySelector('[data-help]').onclick=()=>{show('Request a harbor rescue','Unsecured expedition cargo will be lost. Your ship, equipment, recruits and quest progress are kept.');dialog.append(button('Confirm rescue',async()=>{await command({action:'recover'});close();}));};
 panel.querySelector('[data-journal]').onclick=()=>{
  show('Captain’s journal','Every light has a keeper. Every wreck has a story.');
  for(const project of journal.projects){const p=document.createElement('p');p.textContent=(journal.progress.projects.includes(project.id)?'✓ ':'○ ')+project.title;dialog.append(p);}
  const p=document.createElement('p');p.textContent='Discoveries: '+(journal.progress.collections.join(', ')||'Your first story is still ahead.')+' · Reputation '+journal.progress.reputation;dialog.append(p);
  for(const o of journal.objectives){const b=button(o.title,()=>{choice=o;close();notice('Follow the gold marker: '+o.title);});dialog.append(b);}
 };
 panel.querySelector('[data-passages]').onclick=()=>{show('Passage to familiar shores','Reach a city’s contact to discover it. Speak to your current contact to take passage.');for(const city of journal.cities.filter(c=>journal.progress.ports.includes(c.id)))dialog.append(button(city.name,async()=>{await command({action:'travel',city:city.id});close();}));};
 panel.querySelector('[data-refit]').onclick=()=>{
  if(!journal.progress.boat){notice('Finish your ship projects before refitting.');return;}
  show('Shipyard','Salvage belongs to your exploration career. Position equipment in the ship preview and save when ready.');
  const css=document.createElement('link');css.rel='stylesheet';css.href=new URL('../../web/campaign-port.css',import.meta.url).href;dialog.append(css);
  yard?.dispose();yard=campaignShipyard({profile:{...journal.progress,id:'lantern',gold:journal.progress.salvage,revision:journal.progress.boatRevision??0,slot:1},painter:game.renderer.painter,currency:'salvage',unarmed:true,heading:'THE LANTERN SEA · SHIPYARD',onCommand:async payload=>{
   const result=await command({action:'refit',revision:payload.revision,operations:payload.operations});if(!result)throw Error('The ship could not be saved. Check your port and salvage.');
  },onClose:()=>{yard?.dispose();yard=null;close();}});dialog.append(yard.element);
 };
 function refresh(force=false){
  const next=game.state.lantern;if(next)journal=next;if(!journal)return;
  const objectives=journal.objectives,nearby=journal.nearby.join(',');
  if(!choice||choice.id&&!objectives.some(o=>o.id===choice.id))choice=objectives.find(o=>o.chapter!=='side')??objectives[0]??null;
  if(force||journal.progress.revision!==lastRevision){lastRevision=journal.progress.revision;
   panel.querySelector('.lantern-chapter').textContent=journal.progress.completed.includes('thais-arrival')?'THE LANTERN ROAD':journal.progress.projects.length===5?'THE FIRST CROSSING':'BUILD YOUR WAY OUT';
   let supplies=panel.querySelector('.lantern-materials');if(!supplies){supplies=document.createElement('section');supplies.className='lantern-materials';supplies.setAttribute('aria-label','Boat materials');panel.querySelector('.lantern-chapter').after(supplies);}supplies.replaceChildren();
   if(!journal.progress.boat){const title=document.createElement('small');title.textContent='BOAT SUPPLIES · CARRIED / STILL REQUIRED';supplies.append(title);for(const id of Object.keys(BOAT_MATERIALS)){const need=OBJECTIVES.filter(o=>!journal.progress.completed.includes(o.id)).reduce((n,o)=>n+(o.cost?.[id]??0),0),line=document.createElement('div');line.textContent=MATERIAL_NAMES[id]+': '+(journal.progress.materials?.[id]??0)+' / '+need;supplies.append(line);}}
   const list=panel.querySelector('.lantern-objectives');list.replaceChildren();for(const o of objectives.filter(o=>o.chapter!=='side').slice(0,3))list.append(button(o.title,()=>{choice=o;notice('Follow the gold marker: '+o.title);}));
   panel.querySelector('.lantern-crew').textContent='Crew code: '+transport.crewCode+' · Add ?crew='+transport.crewCode+' to invite a friend.';
  }
  if(force||nearby!==lastNearby){lastNearby=nearby;const candidate=objectives.find(o=>journal.nearby.includes(o.site));if(candidate)choice=candidate;
   else{const npc=journal.sites.find(s=>s.npc&&journal.nearby.includes(s.id));if(npc)choice={site:npc.id,title:'Speak to '+npc.name.split(' · ')[0]};}
  }
  hint.hidden=!choice||!journal.nearby.includes(choice.site);hint.textContent=journal.pending?'Working… stay close':choice?'E · '+choice.title:'';
  panel.dataset.pending=journal.pending?'true':'false';
 }
 const key=event=>{if(event.key.toLowerCase()==='e'&&!dialog.open&&document.activeElement?.tagName!=='INPUT'&&!hint.hidden){event.preventDefault();event.stopImmediatePropagation();void interact();}};
 window.addEventListener('keydown',key,true);
 const vector=new THREE.Vector3();
 function frame(){if(disposed)return;refresh();const site=journal?.sites.find(s=>s.id===choice?.site),r=game.renderer;
  if(site&&!site.ship){let p;if(r.perspectiveActive&&r.perspective){vector.set(site.x,site.z+2,-site.y).project(r.perspective.camera);p={x:(vector.x+1)*r.width/2,y:(1-vector.y)*r.height/2,visible:vector.z<1&&vector.z>-1};}else p={...r.project(site.x,site.y,site.z+2),visible:true};
   marker.hidden=!p.visible;marker.style.left=Math.max(390,Math.min(r.width-150,p.x))+'px';marker.style.top=Math.max(85,Math.min(r.height-160,p.y))+'px';marker.textContent='◆ '+site.name+' · '+Math.round(Math.hypot(journal.position.x-site.x,journal.position.y-site.y))+' m';
  }else marker.hidden=true;
  frameId=requestAnimationFrame(frame);
 }
 notice('You wake on Rookgaard. Find Mara Reed at the landing. WASD moves · C changes view · E interacts.');refresh(true);frame();
 const handle={game,ready:Promise.resolve(),dispose(){if(disposed)return;disposed=true;cancelAnimationFrame(frameId);window.removeEventListener('keydown',key,true);yard?.dispose();dialog.remove();panel.remove();hint.remove();marker.remove();game.dispose();style.remove();}};
 element.dispatchEvent(new CustomEvent('pirates:ready',{bubbles:true,detail:handle}));return handle;
}
