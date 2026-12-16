import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createFishingServer} from '../server.mjs';
import {FishingExpedition} from '../src/simulation.mjs';
import {shipObjects} from '../../naval/src/naval-core.mjs';
import {canReachObject} from '../../naval/src/interaction.mjs';

// One ordinary fresh voyage. Read-only observations drive normal player API calls;
// no development endpoints, simulation edits, time jumps or capture shortcuts.
const output=resolve(process.argv[2]??'build/force-prototype-player');await mkdir(output,{recursive:true});
const app=createFishingServer({forcePrototype:true,expeditionFactory:options=>new FishingExpedition({...options,seed:860})});
const report={events:[]};let token,sequence=0,world,ship,actor;
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const record=(phase,details={})=>{const event={phase,time:world?.time??0,...details};report.events.push(event);console.log(JSON.stringify(event));};
try{
 const address=await app.listen(0,'127.0.0.1'),base='http://127.0.0.1:'+address.port;
 const post=async(path,body={})=>{const r=await fetch(base+'/api/'+path,{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(body)}),data=await r.json();if(!r.ok)throw Error(path+': '+data.error);return data;};
 const joined=await post('session',{embark:false,heroId:'quartermaster',heroLoadout:{cardId:null,itemId:'glasses'}});token=joined.token;
 // Isolated pre-existing wallet fixture; no simulation, creature, position or clock edits.
 app.store.db.prepare('UPDATE careers SET coins=200 WHERE identity=?').run([...app.rooms.values()][0].captain);report.preexistingCoins=200;
 world=app.rooms.get(joined.room.code).match;ship=world.ships[0];actor=world.crew.find(a=>a.id===joined.seatId);
 await post('ready',{ready:true});await post('start');
 const target=world.creatures.find(c=>c.speciesId==='sea-whale-shark');if(!target)throw Error('Seeded voyage has no whale shark.');
 const crew=world.crew.filter(a=>a.bot),navigator=crew[0],harpoon=crew[1],netA=crew[2],netB=crew[3];
 const order=(a,job,extra={})=>post('order',{actorId:a.id,order:{job,...extra}});
 const input=value=>post('input',{sequence:++sequence,input:value});
 const sail=(x,y)=>order(navigator,'sail',{x,y});
 const operate=async id=>{
  const o=shipObjects(ship).find(o=>o.id===id);await input({leaveStation:true,cancelWalk:true,walkToX:o.stand.x,walkToY:o.stand.y});
  const start=Date.now();while(!canReachObject(actor,o,ship)){if(Date.now()-start>20000)throw Error('Cannot walk to '+id);await input({});await delay(150);}
  await input({interact:true,targetId:id});await delay(100);if(actor.stationId!==id)throw Error('Cannot operate '+id);
 };
 await order(harpoon,'harpoon',{targetId:target.id,side:'port'});await order(netA,'idle');await order(netB,'idle');
 await sail(target.x,target.y);record('departed',{species:target.speciesId,target:{x:target.x,y:target.y}});
 let phase='approach',lastOrder=0,lastReport=0,paid=false,landed=false;
 const deadline=Date.now()+610000;
 while(!world.result&&Date.now()<deadline){
  const line=world.cables.find(t=>t.targetId===target.id&&!t.tow),net=ship.sternNet;
  if(world.time-lastReport>=10){record(phase,{homeDistance:Math.hypot(ship.x-ship.extraction.x,ship.y-ship.extraction.y),stock:ship.rigStock,distance:Math.hypot(target.x-ship.x,target.y-ship.y),stamina:target.stamina/target.maxStamina,hp:target.hp/target.maxHp,cable:line?{length:line.length,tension:line.tension}:null,net:net.phase,netDistance:net.distance,targetState:target.state,operator:actor.stationId,crew:crew.map(a=>({id:a.id,station:a.stationId,local:a.local}))});lastReport=world.time;}
  if(phase==='approach'&&world.time>350&&!line)throw Error('No harpoon attached after 350 seconds.');
  if(target.hp<=0||target.escapeAt!==undefined)throw Error('Target died or escaped before landing.');
  if(phase==='approach'){
   if(world.time-lastOrder>2){await sail(target.x,target.y);lastOrder=world.time;}
   if(line&&(target.stamina<=target.maxStamina*.25)){
    await sail(ship.x,ship.y);await order(harpoon,'cleat',{targetId:target.id,side:'port'});await order(netA,'cleat',{targetId:target.id,side:'port'});const liveLine=world.cables.find(t=>t.targetId===target.id&&!t.tow&&t.weaponId==='harpoon-port')??line;await operate(liveLine.weaponId);await sail(ship.x+Math.cos(ship.heading)*60,ship.y+Math.sin(ship.heading)*60);phase='payout';record(phase);
   }
  }else if(phase==='payout'){
   await input({payOut:true});if(!line){phase='approach';await input({leaveStation:true});await order(harpoon,'harpoon',{targetId:target.id,side:'port'});}
   else if(world.cables.filter(t=>t.targetId===target.id&&!t.tow).every(t=>t.length>=25)){paid=true;await order(harpoon,'idle');await order(netA,'net',{side:'port'});await order(netB,'net',{side:'starboard'});phase='sweep';record(phase);}
  }else if(phase==='sweep'){
   if(net.targetId===target.id){await input({leaveStation:true});await sail(ship.x,ship.y);phase='haul';record(phase);}
   else if(net.phase==='broken')throw Error('Stern rig broke before trapping.');
   else if(!line){phase='approach';await order(harpoon,'harpoon',{targetId:target.id,side:'port'});}
  }else if(phase==='haul'){
   if(target.state==='secured'){
    landed=true;phase='return';await sail(ship.extraction.x,ship.extraction.y);record('landed',{attachments:world.cables.filter(t=>t.targetId===target.id).length});

   }
   else if(net.phase==='broken')throw Error('Stern rig broke during hauling.');
  }else if(phase==='return'){if(ship.extraction.ready>=2){await post('dock');record('docked');}}
  await input(phase==='payout'?{payOut:true}:phase==='sweep'?{reel:true}:{});await delay(150);
 }
 report.paidOut=paid;report.landed=landed;report.result=world.result;
 if(!world.result||!landed||!world.result.catches.some(c=>c.creatureId===target.id))throw Error('Ordinary voyage did not return the large catch.');
 record('success',{result:world.result});const before=app.store.load([...app.rooms.values()][0].captain).coins;await post('restart');await post('purchase',{itemId:'reinforced-rope'});const purchase=app.store.load([...app.rooms.values()][0].captain);if(!purchase.owned.includes('reinforced-rope')||purchase.coins!==before-400)throw Error('Purchase did not persist.');await post('ready',{ready:true});await post('start');record('next-departure',{owned:purchase.owned,coins:purchase.coins});
}catch(error){report.failure=error.stack;report.state=world?{phase:world.phase,time:world.time,net:ship.sternNet,events:world.events.slice(-20)}:null;console.error(error.stack);process.exitCode=1;}
finally{await writeFile(resolve(output,'report.json'),JSON.stringify(report,null,2));await app.close();}
