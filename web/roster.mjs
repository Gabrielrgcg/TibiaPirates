import {request,manage,notice} from './account.mjs';
const form=document.getElementById('create'),fields=form.elements,add=document.getElementById('new');
const list=document.getElementById('characters'),entry=document.querySelector('.entry');
let outfits,busy=false;
function showForm(){
 form.hidden=false;add.hidden=true;
 fields.name.focus();
}
function chooseOutfits(){
 const options=outfits.filter(o=>o.sex===fields.sex.value).map(o=>new Option(o.family[0].toUpperCase()+o.family.slice(1),String(o.looktype)));
 fields.outfit.replaceChildren(...options);
}
async function enter(id){
 if(busy)return;
 busy=true;
 const game=document.createElement('main');
 game.id='game';
 try{
  const {mountWorld}=await import('/pirates/modules/world/web/client.mjs');
  const ticket=await request('/world/api/entry-ticket',{characterId:id},await manage());
  const {token,characterId}=await request('/world/api/enter',ticket);
  entry.hidden=true;
  document.body.append(game);
  const handle=await mountWorld({element:game,token,characterId,onGames:()=>location.assign('/'),onExit:()=>location.replace('/world/')});
  window.addEventListener('pagehide',()=>handle.dispose(),{once:true});
 }catch(error){
  game.remove();entry.hidden=false;notice(error);busy=false;
 }
}
async function roster(){
 const manager=await manage();
 const data=await request('/world/api/characters',undefined,manager);
 outfits=data.outfits;chooseOutfits();
 list.replaceChildren();
 for(const c of data.characters){
  const button=document.createElement('button');
  button.type='button';button.className='character';button.dataset.enter=c.id;
  const name=document.createElement('b'),details=document.createElement('span'),play=document.createElement('strong');
  name.textContent=c.name;
  const outfit=outfits.find(o=>o.looktype===c.outfit.looktype);
  details.textContent='Level '+c.level+' · '+(outfit?.family??c.sex)+' · '+c.location;
  play.textContent='Enter world →';
  button.append(name,details,play);
  button.onclick=()=>enter(c.id);list.append(button);
 }
 form.hidden=data.characters.length>0;
 add.hidden=!form.hidden||data.characters.length>=data.limit;
 if(!form.hidden)showForm();
}
fields.sex.onchange=chooseOutfits;
add.onclick=showForm;
form.onsubmit=async event=>{
 event.preventDefault();
 const submit=form.querySelector('button');submit.disabled=true;
 try{
  await request('/world/api/characters',{name:fields.name.value.trim(),sex:fields.sex.value,outfit:{looktype:Number(fields.outfit.value)}},await manage());
  document.querySelector('[role=alert]').textContent='';
  form.reset();await roster();
 }catch(error){notice(error);}finally{submit.disabled=false;}
};
roster().catch(notice);
