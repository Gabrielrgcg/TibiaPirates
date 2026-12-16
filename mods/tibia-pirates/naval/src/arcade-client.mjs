import {BossDefeatDirector} from './boss-defeat-camera.mjs';
import {mountShipWars,HttpShipWarsTransport} from './avatar-client.mjs';
import {BOUNTY_ACTS,BOUNTY_ART,DIFFICULTIES} from './bounty-rules.mjs';
import {bountyPoster} from './bounty-poster.mjs';
import {campaignChart} from './campaign-chart.mjs';
import {bossCinematic,bossDefeatCinematic,BossIntroDirector,waypointScreen,checkpointLines} from './arcade-presentation.mjs';
import {startFrameLoop} from './frame-loop.mjs';
import {campaignSlots,campaignPort,campaignShipyard,campaignCrew} from './campaign-port.mjs';
import {heroById} from './heroes.mjs';
import {mountPirateTheme,pirateWordmark,decoratePirateButton} from './pirate-ui.mjs';
import {getAudioEngine} from './audio-engine.mjs';
import {CUES} from './audio-catalog.mjs';
import {bindAudioControls,escapeAudioMenuOpen} from './audio-controls.mjs';
import {menuSoundsEnabled} from './audio-feedback.mjs';

export function mountBountyCampaign({element,transport:providedTransport,character,requireAccount=false,onExit,entryMode}={}){
if(!element)throw Error('Campaign container required');
const root=document.createElement('section');root.className='bounty-game arcade-menu-open';
const app=document.createElement('div'),ui=document.createElement('section');ui.id='campaign-ui';
app.className='bc-game';
root.append(app,ui);const commandStatus=document.createElement('output');commandStatus.className='pirates-command-status';commandStatus.setAttribute('role','status');commandStatus.hidden=true;root.append(commandStatus);element.append(root);
const styles=['bounties.css','arcade.css','checkpoints.css','campaign-port.css','crew.css'].map(name=>{const link=document.createElement('link');link.rel='stylesheet';link.href=new URL('../web/'+name,import.meta.url);document.head.append(link);return link;});
const releaseTheme=mountPirateTheme();
const audio=getAudioEngine();audio.registerBank(new URL('../assets/audio/',import.meta.url),CUES);const releaseAudio=bindAudioControls(root,audio,{allow:()=>menuSoundsEnabled(state,escapeAudioMenuOpen(root))});
const back=document.createElement('button');back.className='bc-exit';back.textContent='Return to Pirates';back.onclick=()=>yard?.requestLeave?yard.requestLeave(()=>onExit?.()):onExit?.();root.append(back);
let menuHud,menuPhase,disposed=false,handle,state,lastPanel='',seen=new Set();
let portView='new',yard=null;
class CampaignTransport extends HttpShipWarsTransport{
  constructor(){super(providedTransport?.base??'',{credentials:'same-origin',requestTimeout:10000,accountToken:providedTransport?.accountToken});}
  subscribe(onState,onConnection){super.subscribe(s=>{onState(s);update(s);},onConnection);}
  command(payload){
    if(this.pendingCommand)return this.pendingCommand;commandStatus.textContent='Updating your voyage…';commandStatus.hidden=false;
    const buttons=[...ui.querySelectorAll('button:not(:disabled)')];for(const button of buttons){button.disabled=true;button.setAttribute('aria-busy','true');}
    const profile=state?.campaign?.profile;
    const request=this.request('campaign',{...(profile?.id?{campaignId:profile.id,revision:profile.revision}:{}),...payload}).then(result=>{
      if(disposed)return result;
      if(['create','load','harbor'].includes(payload.action))portView='port';
      handle.audio.confirm(payload.action);handle.resetView(result.state,{resetCamera:['create','load','sail','harbor'].includes(payload.action)});update(result.state);return result;
    }).finally(()=>{this.pendingCommand=null;commandStatus.hidden=true;for(const button of buttons)if(button.isConnected){button.disabled=false;button.removeAttribute('aria-busy');}});
    this.pendingCommand=request;return request;
  }
}
let transport=new CampaignTransport();const introDirector=new BossIntroDirector(),defeatDirector=new BossDefeatDirector();let defeatReadyPending=false,defeatReadyRetryAt=0;
ui.innerHTML=`<div class="bc-landing"><div class="bc-kicker">TIBIA PIRATES · SOLO ARCADE</div><h1>THE LAST<br><em>WATCH</em></h1><p>A small ship. Six cursed seas.<br>Build your own journey.</p><button id="board">NEW CAMPAIGN <span>→</span></button><button id="load-campaign">LOAD CAMPAIGN <span>→</span></button><small>Three independent saves · Upgrade your ship in the Shipyard</small></div>`;
ui.querySelector('.bc-landing').insertAdjacentHTML('afterbegin',pirateWordmark());
decoratePirateButton(ui.querySelector('#board'),'compass');decoratePirateButton(ui.querySelector('#load-campaign'),'book');
const board=async(mode='new')=>{
  portView=mode==='resume'?'port':mode;
  if(disposed)return;transport=new CampaignTransport();
  ui.replaceChildren();
  try{
    handle=await mountShipWars({element:app,transport,name:character?.name??'Bounty Hunter',characterName:character?.name,character,requireAccount,lockedHero:true,presentation:{quality:'balanced',adaptive:true,cinematic:false},maxFps:60});
    if(disposed){handle.dispose();return;}
    if(mode!=='resume'&&handle.state.campaign.phase!=='intro'&&handle.state.campaign.profile.id){await transport.command({action:'harbor'});portView=mode;}
    lastPanel='';update(handle.state);
  }
  catch(error){if(disposed)return;ui.innerHTML='<div class="bc-landing"><h1>Unable to board</h1><p></p><button>Try again</button></div>';ui.querySelector('p').textContent=error.message;ui.querySelector('button').onclick=board;}
};
ui.querySelector('#board').onclick=()=>board('new');ui.querySelector('#load-campaign').onclick=()=>board('load');

function update(snapshot){
  state=snapshot;const c=state.campaign;if(!c)return;
  app.inert=!['approach','combat'].includes(c.phase);
  if(app.inert&&document.pointerLockElement)document.exitPointerLock();
  root.classList.toggle('arcade-menu-open',app.inert);
  const enemyName=app.querySelector('.sw-coral strong');if(enemyName)enemyName.textContent=c.act.ship;
  const enemyLabel=app.querySelector('.sw-coral span');if(enemyLabel)enemyLabel.textContent=c.act.name.toUpperCase();
  root.classList.toggle('arcade-in-cinematic',['cinematic','boss-defeat'].includes(c.phase));
  if(handle?.hud&&(menuHud!==handle.hud||menuPhase!==c.phase)){
   menuHud=handle.hud;menuPhase=c.phase;
   handle.hud.setActions([{label:'Pause voyage',disabled:!['approach','combat'].includes(c.phase),action:()=>transport.command({action:'pause'}).catch(showCommandError)},{label:'Graphics & camera',action:()=>handle.openSettings()},{label:'Navigation chart',action:()=>handle.renderer.toggleChart()},{label:'Medals',action:showJournal},{label:'Sailing guide',action:showGuide},{label:'Return to Pirates',action:()=>onExit?.()}]);
  }
  if(handle)introDirector.update(handle,snapshot);
  const key=`${c.index}:${c.phase}:${c.profile?.id??''}:${c.profile?.revision??0}:${portView}`;
  const keepShipyardDraft=portView==='yard'&&yard?.dirty&&c.phase==='intro'&&yard.campaignId===c.profile?.id;
  if(key!==lastPanel&&!keepShipyardDraft){
    lastPanel=key;yard?.dispose();yard=null;ui.querySelectorAll('.bc-panel,.arcade-chart,.arcade-cinematic,.cp-screen').forEach(n=>n.remove());
    if(c.phase==='intro'&&handle)showPort(c);
    else if(c.phase==='cinematic')ui.append(bossCinematic(c,()=>transport.command({action:'skip-intro'}).catch(showCommandError)));
    else if(c.phase==='boss-defeat')ui.append(bossDefeatCinematic(c));
    else if(c.phase==='paused')showPause();
    else if(['bounty','reward','defeat','complete'].includes(c.phase))showPanel(c);
  }
  const stage=ui.querySelector('[data-defeat-stage]');if(stage)stage.textContent=c.defeatCutscene?.stage==='sinking'?'SHIP SINKING':'THE FINAL MOMENTS';
  if(c.phase==='reward'&&c.receipt?.newAchievement&&!seen.has(c.act.id)){
    seen.add(c.act.id);const toast=document.createElement('aside');toast.className='bc-achievement';toast.setAttribute('role','status');
    const image=new Image();image.src=`${BOUNTY_ART}/achievements/${c.act.id}.webp`;image.alt='';
    const text=document.createElement('div');text.innerHTML='<small>ACHIEVEMENT UNLOCKED</small><strong></strong>';text.querySelector('strong').textContent=c.act.achievement;
    if(c.receipt.unlockedHero){const unlock=document.createElement('p');unlock.textContent=`Playable character unlocked · ${heroById(c.receipt.unlockedHero).name}`;text.append(unlock);const portrait=document.createElement('canvas');portrait.width=portrait.height=96;portrait.setAttribute('aria-label',heroById(c.receipt.unlockedHero).name);toast.append(portrait);handle.renderer.outfitPainter.preview(portrait.getContext('2d'),{heroId:c.receipt.unlockedHero},96,96);}
    toast.append(image,text);ui.append(toast);setTimeout(()=>toast.remove(),8500);
  }
}

function setPortView(view){portView=view;lastPanel='';update(state);}
function showPort(c){
  if(['new','load'].includes(portView)||!c.profile.id){
    const mode=['new','load'].includes(portView)?portView:'load';
    ui.append(campaignSlots({mode,saves:c.saves??[],onMode:setPortView,onChoose:(slot,id,width)=>transport.command(mode==='new'?{action:'create',slot,width,...(id?{replaceId:id}:{})}:{action:'load',campaignId:id}).catch(showCommandError),onBack:()=>{
      if(c.profile.id)setPortView('port');else onExit?.();
    }}));return;
  }
  if(portView==='yard'){
    yard=campaignShipyard({profile:c.profile,painter:handle.renderer.painter,onCommand:command=>transport.command(command),onClose:()=>setPortView('port')});ui.append(yard.element);
  }else if(portView==='crew'){yard=campaignCrew({profile:c.profile,painter:handle.renderer.outfitPainter,onCommand:command=>transport.command(command),onClose:()=>setPortView('port')});ui.append(yard.element);}
  else if(portView==='chart')showChart(c,Number(new URLSearchParams(location.search).get('act')??c.index));
  else ui.append(campaignPort({profile:c.profile,onHero:()=>{const was=app.inert;app.inert=false;app.querySelector('.sw-hero-button').click();const dialog=app.querySelector('.naval-heroes');dialog?.addEventListener('close',()=>{app.inert=was;},{once:true});},onCrew:()=>setPortView('crew'),onShipyard:()=>setPortView('yard'),onChart:()=>setPortView('chart'),onSaves:()=>setPortView('load')}));
}

function showCommandError(error){handle?.audio.error();let output=ui.querySelector('.arcade-command-error');if(!output){output=document.createElement('output');output.className='arcade-command-error';output.setAttribute('role','alert');ui.append(output);}output.textContent=error.message;setTimeout(()=>output.remove(),5000);}

function showPause(){const panel=document.createElement('section');panel.className='bc-panel arcade-pause';panel.innerHTML='<div class="bc-copy"><small class="bc-kicker">THE WATCH IS PAUSED</small><h1>A moment in the lee.</h1><p>Your ship, weather and timer are paused.</p><div class="bc-actions"><button data-resume>RESUME VOYAGE →</button><button data-harbor>RETURN TO PORT</button></div></div>';panel.querySelector('[data-resume]').onclick=()=>transport.command({action:'resume'}).catch(showCommandError);panel.querySelector('[data-harbor]').onclick=()=>transport.command({action:'harbor'}).catch(showCommandError);for(const [label,action]of [['Graphics & camera',()=>handle.openSettings()],['Sound settings',()=>handle.audio.settings.show()],['Sailing guide',showGuide]]){const button=document.createElement('button');button.textContent=label;button.onclick=action;panel.querySelector('.bc-actions').append(button);}ui.append(panel);}

const keydown=event=>{if(event.key.toLowerCase()==='p'&&!event.repeat&&!event.target.closest('input,select,textarea')&&!document.querySelector('dialog[open]')&&['approach','combat','paused'].includes(state?.campaign?.phase)){event.preventDefault();transport.command({action:state.campaign.phase==='paused'?'resume':'pause'}).catch(showCommandError);}};
addEventListener('keydown',keydown);

function showChart(c,selected){
  ui.querySelectorAll('.bc-panel,.arcade-chart').forEach(n=>n.remove());
  ui.append(campaignChart({campaign:c,selected,onSail:command=>transport.command(command),onClose:()=>c.phase==='intro'?setPortView('port'):(ui.querySelector('.arcade-chart').remove(),showPanel(c))}));
}

function showPanel(c){
  const panel=document.createElement('section');panel.className='bc-panel';panel.setAttribute('role','dialog');panel.setAttribute('aria-modal','true');panel.setAttribute('aria-label',c.phase==='reward'?'Bounty collected':'Campaign encounter');
  const visual=document.createElement('div');visual.className='bc-visual';
  const reward=c.phase==='reward',defeat=c.phase==='defeat';
  if(reward){const image=new Image();image.className='bc-reward-medal';image.src=`${BOUNTY_ART}/achievements/${c.act.id}.webp`;image.alt=c.act.achievement;visual.append(image);}
  else visual.append(bountyPoster(c.act,c.quote));
  const copy=document.createElement('div');copy.className='bc-copy';copy.innerHTML='<small class="bc-kicker"></small><h1></h1><p></p><div class="bc-details"></div><div class="bc-actions"></div><output role="status"></output>';
  copy.querySelector('small').textContent=reward?c.index===5?'ALL SIX ACTS COMPLETE':'BOUNTY COLLECTED':defeat?'EXPEDITION LOST':`ACT ${c.index+1} · ${DIFFICULTIES[c.difficulty].label.toUpperCase()}`;
  copy.querySelector('h1').textContent=reward?c.index===5?'The sea is free.':c.act.achievement:defeat?'The storm keeps its secrets.':c.act.name;
  copy.querySelector('p').textContent=reward?`+${c.receipt.paid.toLocaleString('en-US')} campaign gold. ${c.index===5?'The five captains have fallen together. The Mourning Leviathan will keep no more souls. Your final watch is over.':'Another curse broken. A new sea waits beyond the storm.'}`:defeat?'Your expedition ended. Your earned gold and medals are safe. Return to the chart to sail again.':c.act.description;
  const detail=copy.querySelector('.bc-details');
  if(reward){const stats=document.createElement('div');stats.className='arcade-run-stats';for(const [value,label]of [[c.receipt.grade.toLocaleString('en-US'),'VOYAGE RATING'],[c.receipt.integrity+'%','HULL SAVED'],[Math.floor(c.receipt.seconds/60)+':'+String(c.receipt.seconds%60).padStart(2,'0'),'TIME']]){const stat=document.createElement('span'),strong=document.createElement('strong');strong.textContent=value;stat.append(strong,document.createTextNode(label));stats.append(stat);}detail.append(stats);}
  else if(!defeat)detail.textContent=`${c.act.villains.length===1?'ONE VILLAIN · ONE SHIP':'ALL FIVE VILLAINS · ONE DREADNOUGHT'}\n${c.quote.hullHp.toLocaleString('en-US')} hull HP · ${c.quote.crewHp.toLocaleString('en-US')} crew HP\nSink the ship or defeat every captain aboard.`;
  const button=document.createElement('button');button.textContent=c.phase==='bounty'?'ENGAGE THE BOSS →':reward&&c.index===5?'RETURN TO THE SEA CHART →':'CHART YOUR NEXT COURSE →';
  button.onclick=async()=>{if(c.phase!=='bounty'){await transport.command({action:'harbor'}).catch(showCommandError);return;}button.disabled=true;try{await transport.command({action:'engage'});}catch(error){copy.querySelector('output').textContent=error.message;button.disabled=false;}};
  if(c.phase!=='bounty')button.textContent='RETURN TO PORT →';
  copy.querySelector('.bc-actions').append(button);
  if(reward){const journal=document.createElement('button');journal.className='bc-secondary';journal.textContent='YOUR ACHIEVEMENTS';journal.onclick=showJournal;copy.querySelector('.bc-actions').append(journal);}
  panel.append(visual,copy);ui.append(panel);button.focus();
}

function showGuide(){
  const dialog=document.createElement('dialog');dialog.className='arcade-guide';dialog.innerHTML='<button aria-label="Close sailing guide">×</button><h2>Your next watch</h2><p><b>Cross the checkpoint lines.</b> Each line spans the sea from north to south; cross anywhere along it. Your helmsman chooses a route between them. Walk to the wheel and press E to steer yourself with the arrow keys. Reef impacts damage your hull.</p><p><b>Man a gun.</b> Click a free cannon or mortar to walk over and use it. Aim with the mouse; click or press Space to fire. Press again when empty to begin reloading. WASD walks and leaves the gun.</p><p><b>Weather grows.</b> Each sea has its own weather. Sheltered shoals stay gentle, coral gardens and ice passages have moderate waves, and the storm coast and final watch build to storms.</p><p><b>Break the curse.</b> Sink the boss ship or defeat its captain. Your shipwright repairs damage; your hero respawns while the vessel survives. A lost hull or 15-minute limit ends the act. Earned medals and campaign gold stay safe.</p><p>C changes camera · M opens the navigation chart · E uses nearby equipment · P pauses the watch.</p>';dialog.querySelector('button').onclick=()=>dialog.close();dialog.onclose=()=>dialog.remove();ui.append(dialog);dialog.showModal();
}

let marker,rain,gates;
const stopPresentation=startFrameLoop(now=>{
  if(!handle||!state?.campaign)return;const c=state.campaign;
  if(!rain){rain=document.createElement('div');rain.className='arcade-rain';ui.prepend(rain);}
  rain.style.opacity=String(Math.max(0,((c.weather.weather?.darkness??0)-.1)*1.2));
  introDirector.update(handle,state);
  if(defeatDirector.update(handle,state,now)&&!defeatReadyPending&&now>=defeatReadyRetryAt){
    defeatReadyPending=true;transport.command({action:'defeat-camera-ready',sceneId:c.defeatCutscene.id}).catch(()=>{defeatReadyRetryAt=performance.now()+500;}).finally(()=>defeatReadyPending=false);
  }
  if(!gates){gates=document.createElementNS('http://www.w3.org/2000/svg','svg');gates.classList.add('arcade-checkpoint-lines');gates.setAttribute('aria-hidden','true');ui.prepend(gates);}
  const lines=checkpointLines(handle,state);gates.toggleAttribute('hidden',!lines.length);gates.setAttribute('viewBox',`0 0 ${handle.renderer.width} ${handle.renderer.height}`);
  for(const [i,segment]of lines.entries()){
    let line=gates.children[i];if(!line){line=document.createElementNS(gates.namespaceURI,'line');gates.append(line);}
    line.setAttribute('x1',segment.start.x);line.setAttribute('y1',segment.start.y);line.setAttribute('x2',segment.end.x);line.setAttribute('y2',segment.end.y);
    line.setAttribute('class',segment.current?'is-current':segment.passed?'is-passed':'');
  }
  if(!marker){marker=document.createElement('div');marker.className='arcade-waypoint';marker.innerHTML='<i>✦</i><span></span><small>Cross anywhere along this line</small>';ui.append(marker);}
  marker.hidden=c.phase!=='approach';
  if(!marker.hidden){const point=waypointScreen(handle,state);marker.hidden=!point;if(point){marker.style.left=point.x+'px';marker.style.top=point.y+'px';marker.querySelector('span').textContent=c.waypoint.label;}}
},{maxFps:30});


function showJournal(){
  ui.querySelector('.bc-journal')?.remove();const journal=document.createElement('dialog');journal.className='bc-journal';
  journal.innerHTML='<button class="bc-close" aria-label="Close achievements">×</button><small class="bc-kicker">YOUR CAMPAIGN RECORD</small><h1>Broken curses</h1><div class="bc-medals"></div><p>Replaying an act pays 25% of its bounty, or a larger bonus for beating your previous best difficulty.</p>';
  for(const act of BOUNTY_ACTS){const earned=state.campaign.profile.achievements.some(a=>a.id===act.id),unlocked=state.campaign.profile.heroUnlocks?.includes(act.id),item=document.createElement('figure');item.className=earned||unlocked?'':'bc-locked';const image=new Image();image.src=`${BOUNTY_ART}/achievements/${act.id}.webp`;image.alt=earned?act.achievement:'Locked achievement';const caption=document.createElement('figcaption');caption.textContent=(earned?act.achievement:'Undiscovered')+(unlocked?` · Playable character unlocked: ${heroById(act.id).name}`:'');item.append(image,caption);journal.querySelector('.bc-medals').append(item);}
  journal.querySelector('button').onclick=()=>journal.close();journal.onclose=()=>journal.remove();ui.append(journal);journal.showModal();
}

const ready=['load','new','resume'].includes(entryMode)?board(entryMode):Promise.resolve();
return {ready,dispose(){if(disposed)return;disposed=true;releaseAudio();removeEventListener('keydown',keydown);stopPresentation();yard?.dispose();if(handle){introDirector.stop(handle.renderer);defeatDirector.stop(handle.renderer);}handle?.dispose();transport.dispose();releaseTheme();styles.forEach(style=>style.remove());root.remove();}};
}
