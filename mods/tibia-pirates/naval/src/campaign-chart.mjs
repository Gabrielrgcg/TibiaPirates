import {BOUNTY_ACTS,BOUNTY_ART,DIFFICULTIES,encounterQuote} from './bounty-rules.mjs';
import {CHART_NODES} from './arcade-rules.mjs';
import {SHIP_DESIGNS} from './bounty-ships.mjs';
import {generateBountyMap} from './bounty-map.mjs';
const ART=new URL('../assets/arcade',import.meta.url).href.replace(/\/$/,'');

export function campaignChart({campaign,selected=0,onSail,onClose}){
  const root=document.createElement('section');root.className='arcade-chart';root.setAttribute('role','dialog');root.setAttribute('aria-modal','true');root.setAttribute('aria-label','Choose a sea on the pirate campaign map');
  root.innerHTML=`<header><div><small>THE LAST WATCH · A SIX-ACT VOYAGE</small><h1>The Sundered Route</h1></div><div class="atlas-wallet"></div><button class="atlas-close" aria-label="Close sea chart">×</button></header><div class="atlas-layout"><div class="atlas-paper"><svg class="atlas-trail" viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true"></svg><div class="atlas-nodes"></div><span class="atlas-legend">CHOOSE YOUR SEA • FOLLOW THE GOLDEN TRAIL</span></div><aside class="atlas-details"><small class="atlas-act"></small><h2></h2><img class="atlas-vessel" alt=""><p class="atlas-description"></p><div class="atlas-bounty"><small>ADMIRALTY BOUNTY</small><strong></strong><span>CAMPAIGN GOLD</span></div><div class="atlas-difficulties" role="group" aria-label="Difficulty"></div><label class="atlas-seed">Sea seed <input type="number" min="0" max="4294967295" step="1" aria-label="Sea generation seed"></label><div class="atlas-sea"></div><button class="atlas-launch"></button><output role="status"></output></aside></div>`;
  const q=s=>root.querySelector(s),profile=campaign.profile,earned=new Set(profile.achievements.map(a=>a.id));
  let current=Number.isInteger(selected)?Math.max(0,Math.min(5,selected)):0,difficulty=campaign.difficulty;
  const query=new URLSearchParams(location.search),requestedSeed=Number((campaign.phase==='intro'?query.get('sea'):null)??campaign.seed??860);
  if(campaign.phase==='intro'&&Object.hasOwn(DIFFICULTIES,query.get('difficulty')))difficulty=query.get('difficulty');
  let seed=Number.isSafeInteger(requestedSeed)&&requestedSeed>=0&&requestedSeed<=4294967295?requestedSeed:860;
  q('.atlas-wallet').textContent=`${profile.gold.toLocaleString('en-US')} gold · ${earned.size} / 6 curses broken`;
  q('.atlas-close').hidden=!onClose;q('.atlas-close').onclick=()=>onClose?.();
  const ns='http://www.w3.org/2000/svg';
  for(let i=1;i<6;i++){
    const a=CHART_NODES[i-1],b=CHART_NODES[i],path=document.createElementNS(ns,'path');
    path.setAttribute('d',`M ${a.x*10} ${a.y*10} C ${(a.x+b.x)*5} ${a.y*10}, ${(a.x+b.x)*5} ${b.y*10}, ${b.x*10} ${b.y*10}`);
    path.classList.add(i<=profile.unlocked?'atlas-path-earned':'atlas-path-locked');q('svg').append(path);
  }
  BOUNTY_ACTS.forEach((act,i)=>{
    const node=document.createElement('button'),point=CHART_NODES[i];node.className='atlas-node';node.dataset.act=String(i);node.style.left=point.x+'%';node.style.top=point.y+'%';
    node.classList.toggle('is-locked',i>profile.unlocked);node.classList.toggle('is-earned',earned.has(act.id));
    node.setAttribute('aria-label',`Act ${i+1}: ${act.title}, ${act.name}${i>profile.unlocked?', locked':''}`);
    const ship=new Image();ship.src=`${ART}/ships/${act.id}.webp`;ship.alt='';ship.className='atlas-ship-mini';
    const boss=new Image();boss.src=`${BOUNTY_ART}/achievements/${act.id}.webp`;boss.alt=act.name;boss.className='atlas-boss-mini';
    const label=document.createElement('span');label.textContent=`${earned.has(act.id)?'✓':i+1} · ${act.title}`;
    node.append(ship,boss,label);node.onclick=()=>{current=i;update();};q('.atlas-nodes').append(node);
  });
  for(const [id,setting]of Object.entries(DIFFICULTIES)){
    const button=document.createElement('button');button.dataset.difficulty=id;button.textContent=setting.label;
    button.onclick=()=>{difficulty=id;update();};q('.atlas-difficulties').append(button);
  }
  q('input').value=String(seed);q('input').onchange=()=>{seed=Number(q('input').value);update();};
  function update(){
    const act=BOUNTY_ACTS[current],quote=encounterQuote(current,difficulty),locked=current>profile.unlocked;
    for(const node of root.querySelectorAll('[data-act]')){const selected=Number(node.dataset.act)===current;node.classList.toggle('is-selected',selected);node.setAttribute('aria-pressed',String(selected));}
    for(const button of root.querySelectorAll('[data-difficulty]'))button.setAttribute('aria-pressed',String(button.dataset.difficulty===difficulty));
    q('.atlas-act').textContent=`ACT ${current+1} / 6 · ${act.name.toUpperCase()}`;q('h2').textContent=act.title;
    q('.atlas-vessel').src=`${ART}/ships/${act.id}.webp`;q('.atlas-vessel').alt=act.ship;
    q('.atlas-description').textContent=SHIP_DESIGNS[current].description;
    q('.atlas-bounty strong').textContent=quote.gold.toLocaleString('en-US');
    const validSeed=Number.isSafeInteger(seed)&&seed>=0&&seed<=4294967295;
    let sea='Enter a valid whole-number sea seed.';
    if(validSeed){const map=generateBountyMap({index:current,difficulty,seed}),floes=map.islands.filter(o=>o.kind==='iceberg').length,banks=map.islands.filter(o=>o.kind==='icebank').length;sea=`${map.sea.name} · ${map.clusters.length} formations\n${map.islands.length-banks-floes} rocks & corals · ${banks} fixed ice pieces · ${floes} drifting floes\nCalm → ${map.sea.weatherLabel} · ${current===5?'All five captains together':'One captain, one enemy ship'} · 4 voyage beacons`;}
    q('.atlas-sea').textContent=sea;
    q('.atlas-launch').textContent=locked?'DEFEAT THE PREVIOUS CAPTAIN':earned.has(act.id)?'SAIL THIS SEA AGAIN →':'SET SAIL →';
    q('.atlas-launch').disabled=locked||!validSeed;
    q('output').textContent=locked?'Follow the route in order to unlock this sea.':'';
  }
  q('.atlas-launch').onclick=async()=>{
    const button=q('.atlas-launch');button.disabled=true;q('output').textContent='Preparing your voyage…';
    try{await onSail({action:'sail',act:current,difficulty,seed});}
    catch(error){q('output').textContent=error.message;button.disabled=false;}
  };
  update();return root;
}
