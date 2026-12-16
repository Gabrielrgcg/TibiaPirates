import {openEventStream} from '/pirates/modules/naval/src/event-stream.mjs';
import {SnapshotDecoder} from '/pirates/modules/naval/src/snapshot-codec.mjs';
import {SnapshotFragments} from '/pirates/modules/naval/src/lantern/snapshot-fragments.mjs';
import {WorldInputSender} from '/pirates/modules/world/web/input.mjs';
import {loadHeroAppearances} from '/pirates/modules/naval/src/hero-appearance.mjs';

const labels={1988:'Backpack',2651:'Coat',2382:'Club',2666:'Meat',2050:'Torch',2148:'Gold',2152:'Platinum','world:timber':'Timber'};
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const hash=(x,y)=>Math.abs(Math.imul(x+99,72341)^Math.imul(y-31,31337));
const pixel=(ctx,color,x,y,w,h)=>{ctx.fillStyle=color;ctx.fillRect(Math.round(x),Math.round(y),w,h);};
const tileSize=32;
function buildTerrain(coast){
 const map=new Map(),art=document.createElement('canvas');
 art.width=64*tileSize;art.height=56*tileSize;
 const ctx=art.getContext('2d');
 for(const [x,y,w,h,type] of coast.rects)for(let i=x;i<x+w;i++)for(let j=y;j<y+h;j++)map.set(i+','+j,type);
 const trees=[];
 for(const [key,type] of map){
  const [x,y]=key.split(',').map(Number),u=(x-48)*32,v=(107-y)*32,n=hash(x,y);
  const colors=[['#478655','#498857','#508958'],['#d9ae66','#dfb66e'],['#b38a57','#b88f5c'],['#885233','#986339']][type];
  const dot=(c,a,b,w,h)=>pixel(ctx,c,u+a,v+b,w,h);
  dot(colors[n%colors.length],0,0,32,32);
  for(let i=0;i<30;i++){
   const k=hash(n+i,3*i),a=k%29,b=(k>>>5)%29;
   dot(i%2?'#ffefaa2c':'#20152223',a,b,1+k%3,1);
  }
  if(type===0){
   for(let i=0;i<9;i++){
    const a=hash(n,i)%27,b=hash(i,n)%26;
    dot('#336c49',a,b+3,5,1);dot('#76aa52',a,b,1,3);dot('#95bb60',a+2,b+1,1,2);
    if(n%6===1&&i<3)dot('#fdd987',a,b-1,2,2);
   }
   if(n%17===0&&distance({x,y},{x:80,y:80})>5)trees.push({x:x+.5,y:y+.5});
  }
  if(type===1)for(const [dx,dy] of [[0,-1],[1,0],[0,1],[-1,0]]){
   if(!map.has((x+dx)+','+(y+dy))){
    const a=dx===1?29:0,b=dy===-1?29:0;
    dot('#ffeab0',a,b,dx?3:32,dy?3:32);
    dot('#96e8d0',a+dx*3,b-dy*3,dx?3:32,dy?3:32);
   }
  }
  if(type===3)for(let i=0;i<32;i+=8){dot('#4c3126',0,i,32,1);dot('#cf9764',0,i+1,32,1);dot('#452921',4,i+4,2,2);dot('#452921',27,i+4,2,2);}
 }
 return {art,trees};
}

function decoration(ctx,kind,x,y,t){
 const box=(color,a,b,w,h)=>pixel(ctx,color,x+a,y+b,w,h);
 box('#112a3170',-12,-3,24,5);
 if(kind==='tree'){
  box('#492f26',-4,-26,9,26);box('#a27043',-2,-26,3,24);
  for(const [a,b] of [[-15,-24],[12,-22],[0,-34],[-3,-27]]){
   box('#164a3b',a-9,b-7,18,16);box('#164a3b',a-12,b-4,24,9);box('#266844',a-10,b-5,20,9);
   box('#40884a',a-7,b-8,14,8);box('#75a746',a-5,b-8,6,3);box('#a0b94d',a-8,b-5,4,2);
  }
 }else if(kind==='rat'){
  const bob=Math.floor(Math.sin(t*.009)+.4);
  box('#493031',-9,-10+bob,16,10);box('#967761',-8,-10+bob,13,7);box('#bc9c7d',-6,-11+bob,8,3);
  box('#624437',4,-8+bob,7,6);box('#e7a18a',2,-12+bob,4,4);box('#25151d',7,-7+bob,2,2);
  box('#f0ae90',-15,-5,7,2);box('#f0ae90',-16,-8,2,4);
 }else{
  box('#3b251a',-11,-16,22,16);box('#ba6734',-9,-14,18,12);box('#59342b',-11,-10,22,3);
  for(const a of [-9,6])box('#f9c85a',a,-15,3,14);
  box('#ffdf6d',-2,-10,5,5);box('#ffe897',-8,-14,16,2);
  box('#fff0a1',-1,-23+Math.round(Math.sin(t*.004)*2),3,4);
 }
}

export async function play(host,{token,characterId}){
 host.innerHTML=`<header class="world-header"><a href="/">← All games</a><b>Saltwind Cay</b><span id="signal">Connecting…</span></header>
 <div class="stage"><canvas id="island" tabindex="0" aria-label="Saltwind Cay. Use WASD to walk and E to interact."></canvas>
 <aside><small>Open Tibia World</small><h2 id="name">Setting sail…</h2><p id="stats"></p><progress id="hp"></progress><p id="health"></p>
 <h3>Pack</h3><div id="pack"></div><button id="eat">Eat meat</button>
 <h3>Explore the cay</h3><p id="quest">Find three brass caches, trade timber with Coral and hunt rats beyond the sanctuary.</p>
 <div id="actions"></div><p role="status" id="notice">Mira can heal you. Walk next to a character and press E.</p>
 <p class="keys"><b>WASD / arrows</b> Move<br><b>Shift</b> Run · <b>Space</b> Jump<br><b>E</b> Interact · <b>F</b> Attack nearest<br><b>Click</b> Select a creature or object</p></aside></div>`;
 const q=id=>document.getElementById(id),canvas=q('island'),ctx=canvas.getContext('2d');
 const note=text=>q('notice').textContent=text;
 const request=async(path,body,keepalive=false)=>{
  const r=await fetch('/world/api/'+path,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body),keepalive});
  const result=await r.json();if(!r.ok)throw Error(result.error);return result;
 };
 const command=(action,extra={})=>request('command',{action,...extra,receipt:crypto.randomUUID()});
 let state,actor,here,terrain,targets=[],buttons='',alive=true,animation,stream;
 const painter=await loadHeroAppearances();
 const keys=new Set();
 const axis=(a,b)=>Number(keys.has(a)||keys.has(b));
 const sender=new WorldInputSender({sample:()=>({moveX:axis('d','arrowright')-axis('a','arrowleft'),moveY:axis('w','arrowup')-axis('s','arrowdown'),run:keys.has('shift'),jump:keys.has(' ')}),request:body=>request('input',body),onError:e=>note(e.message)});
 const nearest=list=>list.slice().sort((a,b)=>distance(here,a.point??a.position??a)-distance(here,b.point??b.position??b))[0];
 async function use(target){
  if(!target)return note('Nothing nearby.');
  if(target.hp!==undefined){
   await command('chase',{enabled:true});await command('attack',{targetId:target.id});note('Attacking '+target.name+'. Move to break pursuit.');return;
  }
  if(target.position){
   const {container}=await command('open-container',{location:{kind:'world',objectId:target.id}});
   for(const item of container.items)await command('loot',{objectId:target.id,uid:item.uid});
   note(container.items.length?'Loot collected.':'Nothing left to collect.');return;
  }
  const result=await command('interact',{targetId:target.id});
  note(result.npc?.text??result.message??'Done.');
 }
 const act=fn=>Promise.resolve().then(fn).catch(e=>note(e.message));
 const interact=()=>act(()=>use(nearest([...state.npcs,...state.objects,...state.loot])));
 function refresh(){
  const c=state.self;
  q('name').textContent=c.name;q('stats').textContent='Level '+c.level+' · '+c.experience+' XP';
  q('hp').max=c.maxHp;q('hp').value=c.hp;q('health').textContent=c.hp+' / '+c.maxHp+' health';
  q('pack').textContent=c.items.map(i=>(labels[i.type]??'Item')+(i.count>1?' ×'+i.count:'')).join(' · ');
  const meat=c.items.find(i=>i.type===2666);q('eat').disabled=!meat;
  q('eat').onclick=()=>act(async()=>{await command('consume',{uid:meat.uid});note('You ate a piece of meat.');});
  const caches=Object.keys(c.quests.supplies??{}).length;
  q('quest').textContent=(caches===3?'All three caches found!':'Brass caches found · '+caches+'/3')+ ' · Trade timber with Coral or head east to hunt rats.';
  const near=nearest([...state.npcs,...state.objects,...state.loot]);
  const current=near&&distance(here,near.point??near.position)<2.4?near:null;
  if(buttons!==current?.id){
   buttons=current?.id;q('actions').replaceChildren();
   const action=(label,fn)=>{const b=document.createElement('button');b.textContent=label;b.onclick=()=>act(fn);q('actions').append(b);};
   if(current)action((current.position?'Loot ':current.role?'Talk to ':'Search ')+current.name,()=>use(current));
   if(current?.role==='healer')action('Heal',async()=>{await command('heal',{npcId:current.id});note('Mira restored your health.');});
   if(current?.role==='trader')for(const [label,verb,type] of [['Sell timber · 5 gold','sell','world:timber'],['Buy meat · 3 gold','buy',2666]])action(label,async()=>{await command(verb,{type,npcId:current.id});note('Trade completed.');});
  }
  if(actor.dead)note('You died. Returning to the sanctuary…');
 }
 function receive(value){
  state=value;actor=state.crew.find(a=>a.id===characterId);
  here=actor?.water??actor?.worldPosition;
  if(!here)return;
  canvas.dataset.x=here.x;canvas.dataset.y=here.y;
  terrain??=buildTerrain(state.map.coast);refresh();
 }
 const decoder=new SnapshotDecoder(),fragments=new SnapshotFragments((event,data)=>{const value=decoder.receive(event,JSON.parse(data));if(value)receive(value);});
 stream=openEventStream('/world/api/events',{token,credentials:'same-origin',onEvent:(name,data)=>fragments.receive(name,data),onConnection:ok=>q('signal').textContent=ok?'Connected':'Reconnecting…',onRefused:()=>note('Your session ended. Return to all games to play again.')});
 const held=setInterval(()=>{if(here&&keys.size)sender.send();},90);
 window.addEventListener('keydown',e=>{
  if(e.target.closest('button,a')&&[' ','Enter'].includes(e.key))return;
  if(!here||e.ctrlKey||e.metaKey||e.altKey)return;
  const k=e.key.toLowerCase();
  if(['arrowup','arrowdown','arrowleft','arrowright','w','a','s','d','shift',' '].includes(k)){e.preventDefault();if(!e.repeat){keys.add(k);sender.send();}}
  if(!e.repeat&&k==='e')interact();
  if(!e.repeat&&k==='f')void act(()=>use(nearest(state.monsters)));
 });
 window.addEventListener('keyup',e=>{if(keys.delete(e.key.toLowerCase()))sender.send();});
 window.addEventListener('blur',()=>{keys.clear();sender.send({cancelWalk:true});});
 canvas.onclick=e=>{
  const r=canvas.getBoundingClientRect(),x=(e.clientX-r.left)*canvas.width/r.width,y=(e.clientY-r.top)*canvas.height/r.height;
  const target=targets.find(t=>Math.abs(t.x-x)<20&&y>=t.y-42&&y<=t.y+6);
  if(target)void act(()=>use(target.value));canvas.focus();
 };
 function draw(t){
  if(!alive)return;
  animation=requestAnimationFrame(draw);if(!here)return;
  const scale=Math.max(1,Math.min(1.65,canvas.clientWidth/760)),w=Math.round(canvas.clientWidth/scale),h=Math.round(canvas.clientHeight/scale);
  if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;ctx.imageSmoothingEnabled=false;}
  const x=u=>Math.round(w/2+(u-here.x)*32),y=v=>Math.round(h/2-(v-here.y)*32);
  pixel(ctx,'#19647a',0,0,w,h);
  for(let i=0;i<500;i++){
   const u=hash(i,21)%Math.max(w,1),v=hash(i,9)%Math.max(h,1);
   pixel(ctx,'#64c7bc55',u+3*Math.sin(i+t*.002),v,4+i%9,1);
  }
  ctx.drawImage(terrain.art,x(48),y(108));
  const humans=[...state.crew.map(a=>({...a,heroId:'corsair',p:a.water??a.worldPosition})),...state.npcs.map(a=>({...a,heroId:a.role==='healer'?'marauder':'buccaneer',p:a.point,facing:-Math.PI/2}))].filter(a=>a.p);
  painter.beginFrame(humans,t,1);painter.prepareP45(humans,t);
  const rows=[...terrain.trees.map(p=>({kind:'tree',p})),...state.objects.map(o=>({kind:'chest',p:o.point,value:o})),...state.loot.map(o=>({kind:'chest',p:o.position,value:o})),...state.monsters.map(m=>({kind:'rat',p:m,value:m})),...humans.map(a=>({p:a.p,human:a,value:a}))];
  targets=[];ctx.textAlign='center';ctx.font='bold 11px system-ui';ctx.lineWidth=3;
  for(const row of rows.sort((a,b)=>b.p.y-a.p.y)){
   const u=x(row.p.x),v=y(row.p.y);if(u< -50||u>w+50||v<0||v>h+80)continue;
   const a=row.value;
   if(row.human){
    if(a.id===characterId){ctx.strokeStyle='#fff0a5';ctx.beginPath();ctx.ellipse(u,v,14,6,0,0,Math.PI*2);ctx.stroke();}
    painter.draw(ctx,a,u,v-(a.lift??0)*32,1.18,t);
   }else decoration(ctx,row.kind,u,v,t);
   if(!a)continue;
   if(!row.human||a.role)targets.push({x:u,y:v,value:a});
   const top=v-(row.human?56:30);
   ctx.strokeStyle='#12211c';ctx.strokeText(a.name,u,top);ctx.fillStyle=a.id===characterId?'#fff':a.role||a.point?'#fff19a':'#ffd4b0';ctx.fillText(a.name,u,top);
   if(a.maxHp){pixel(ctx,'#381e1a',u-15,top+4,30,4);pixel(ctx,a.id===characterId?'#81d873':'#ff8863',u-14,top+5,Math.round(28*a.hp/a.maxHp),2);}
  }
  const mx=w-125;pixel(ctx,'#0a2534df',mx-4,10,120,100);
  for(const [a,b,i,j,type]of state.map.coast.rects)pixel(ctx,['#82a460','#dfc587','#ceb48c','#997649'][type],mx+(a-52)*2,60-(b+j-80)*2,i*2,j*2);
  pixel(ctx,'#fff',mx+(here.x-52)*2-2,58-(here.y-80)*2,5,5);
 }
 window.addEventListener('pagehide',()=>{alive=false;clearInterval(held);cancelAnimationFrame(animation);stream.close();void sender.dispose();painter.dispose();void request('logout',{},true).catch(()=>{});},{once:true});
 canvas.focus();animation=requestAnimationFrame(draw);
}
