import {mountShipWars,HttpShipWarsTransport} from '/pirates/modules/naval/src/avatar-client.mjs';

const panel=document.querySelector('#duel'),game=document.querySelector('#game');
const status=panel.querySelector('[role=status]'),button=panel.querySelector('button');
let captain,queued=false,accepting=false,locked=false,boarding=false,closed=false;
async function post(path,data){
 const response=await fetch('/local/'+path,{method:'POST',headers:{'Content-Type':'application/json',...(captain?{'X-Pirates-Guest':captain.token}:{})},body:JSON.stringify(data)});
 const result=await response.json();
 if(!response.ok)throw Error(result.error);
 return result;
}
const command=(t,d={})=>post('command',{t:'pirates.'+t,d}).then(packet=>packet.d);
const leave=()=>location.assign('/');
function fail(error){
 closed=true;panel.hidden=false;game.hidden=true;
 status.textContent=error.message;button.disabled=false;button.textContent='Try again';button.onclick=()=>location.reload();
}
async function update(){
 if(closed||boarding)return;
 try{
  const {match,ticket}=await command('get');
  if(match?.status==='accepting'){
   if(!accepting){
    accepting=true;
    status.textContent='Opponent found. Accept in both tabs to board.';
    button.textContent='Accept duel';button.disabled=false;
   }
  }else if(match?.status==='selecting'){
   button.disabled=true;status.textContent='Locking in your Adventurer…';
   if(!locked){await command('hero',{matchId:match.id,heroId:'adventurer',lock:true});locked=true;}
  }else if(ticket){
   boarding=true;panel.hidden=true;game.hidden=false;
   await mountShipWars({element:game,character:captain.character,characterName:captain.character.name,lockedHero:true,
    transport:new HttpShipWarsTransport(ticket.base,{accountToken:ticket.token,requestTimeout:10000,credentials:'same-origin'}),onExit:leave,onReturnToCrew:leave});
   return;
  }else if(accepting)throw Error('The invitation expired. Queue again with both captains.');
  setTimeout(update,450);
 }catch(error){fail(error);}
}
try{
 captain=await post('duel',{});
 status.textContent='Playing as '+captain.character.name;
 button.disabled=false;
 button.onclick=async()=>{
  button.disabled=true;
  try{
   if(accepting){await command('accept',{accept:true});status.textContent='Waiting for the other captain…';return;}
   await command('create',{mode:'ship-wars',crewSize:1});
   await command('ready',{ready:true});await command('queue');
   queued=true;button.textContent='Searching…';status.textContent='Join the queue from the other tab.';
   await update();
  }catch(error){fail(error);}
 };
 window.addEventListener('pagehide',()=>{
  closed=true;
  if(queued&&!boarding)fetch('/local/command',{method:'POST',headers:{'Content-Type':'application/json','X-Pirates-Guest':captain.token},body:JSON.stringify({t:'pirates.leave',d:{}}),keepalive:true}).catch(()=>{});
 },{once:true});
}catch(error){fail(error);}
