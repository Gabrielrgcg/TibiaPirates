const host=document.querySelector('#game');
try{
 const response=await fetch('/world/api/guest',{method:'POST'});
 const data=await response.json();
 if(!response.ok)throw Error(data.error);
 const onExit=()=>location.assign('/');
 if(data.island){
  document.documentElement.dataset.standalone='';
  const {play}=await import('/island.mjs');
  await play(host,data);
 }else{
  const {mountWorld}=await import('/pirates/modules/world/web/client.mjs');
  await mountWorld({element:host,...data,onExit,onGames:onExit});
 }
}catch(error){
 host.innerHTML='<p></p><a href="/">Return to all games</a>';
 host.querySelector('p').textContent=error.message;
}
