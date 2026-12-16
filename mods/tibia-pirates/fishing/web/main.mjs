import {mountFishing,HttpFishingTransport} from '../src/client.mjs';
const loading=document.getElementById('loading');
export let game;
try{game=await mountFishing({element:document.getElementById('game'),transport:new HttpFishingTransport(),name:'Angler',roomCode:new URL(location.href).searchParams.get('crew')??undefined,onExit:()=>location.reload()});loading.remove();if(new URL(location.href).searchParams.get('encounter-review')==='1')await (await import('./encounter-review.mjs')).mountEncounterReview(game);}catch(e){loading.textContent=e.message+' Reload to reconnect.';}
