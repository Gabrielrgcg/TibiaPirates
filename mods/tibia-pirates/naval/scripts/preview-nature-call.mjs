import {createInterface} from 'node:readline';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {createShipWarsServer} from '../server.mjs';
import {ShipWarsMatch} from '../src/simulation.mjs';
import {LEVIATHAN} from '../../fishing/src/leviathan.mjs';

/** Local operator-only review. Staging commands enter over stdin, never the game HTTP API. */
export function createNatureCallReview(){
  let paused=false,roll=.7;
  const app=createShipWarsServer({entryPage:'/web/nature-call-review.html',matchFactory:()=>{
    const w=new ShipWarsMatch({bots:false,duration:10000,oceanEffects:{waves:[],vortex:null}});
    w.ships[0].x=350;w.ships[1].x=380;
    for(const s of w.ships){s.y=256;s.hp=s.maxHp=10000;for(const sail of s.sails)sail.deployment=0;}
    for(const c of w.creatures)c.predator=false;
    const step=w.step.bind(w);w.reviewStep=step;w.step=dt=>{if(!paused)step(dt);};
    w.natureCall.random=()=>roll;return w;
  }});
  function command(value){
    const w=app.match,actor=w.crew.find(a=>!a.bot);
    if(value.action==='summon'){
      if(!actor)throw Error('Enter the map first.');
      command({action:'prepare',form:value.form});w.natureCall.cast(actor);
      for(let i=0;i<120;i++)w.reviewStep(1/30);
      paused=true;return {form:value.form,paused,time:w.time};
    }
    if(value.action==='prepare'){
      const forms={sharks:0,kraken:.7,leviathan:.95};if(!Object.hasOwn(forms,value.form))throw Error('Choose sharks, kraken or leviathan.');
      roll=forms[value.form];paused=false;w.natureCall.clear();w.natureCall.cooldowns.clear();
      for(const a of w.crew)w.respawnActor(a);
      return {form:value.form,ready:true};
    }
    if(value.action==='pause'){paused=value.paused!==false;return {paused};}
    if(value.action==='knockdown'){
      if(!actor)throw Error('Enter the map first.');
      w.respawnActor(actor);actor.local={x:0,y:0};w.knockbackActor(actor,{x:22,y:0},1.2);w.time+=.3;paused=true;
      return {knockdown:Boolean(actor.knockdown),paused};
    }
    if(value.action==='stage'){
      const c=w.creatures.find(c=>c.serpentine),target=w.ships.find(s=>s.id===c?.summon.targetId);
      if(!c||!target)throw Error('Cast the Leviathan first.');
      const offsets={warning:.5,airborne:LEVIATHAN.warning+LEVIATHAN.flight*.5,descent:LEVIATHAN.warning+LEVIATHAN.flight*.9,impact:LEVIATHAN.warning+LEVIATHAN.flight+.1};
      if(!Object.hasOwn(offsets,value.stage))throw Error('Choose warning, airborne, descent or impact.');
      w.natureCall.leviathans.cancel(c);const start=Math.max(w.time,c.summon.activeAt)+.01;
      w.time=start;w.natureCall.step();w.natureCall.leviathans.begin(c,target,start,()=>0,w.map);
      const finish=start+offsets[value.stage];
      while(w.time<finish-1e-8){w.time=Math.min(finish,w.time+1/30);w.natureCall.advanceMythics(1/30);}
      paused=true;return {stage:value.stage,phase:c.breach?.phase,headZ:c.z,stations:c.bodyPath.length,paused};
    }
    if(value.action==='status')return {time:w.time,paused,humans:w.crew.filter(a=>!a.bot).length,creatures:w.creatures.filter(c=>c.summon).map(c=>({id:c.id,form:c.summon.form,phase:c.summon.phase,breach:c.breach?.phase}))};
    throw Error('Unknown local review command.');
  }
  return {app,command};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  const review=createNatureCallReview(),address=await review.app.listen(Number(process.env.SHIP_WARS_PORT??0),'127.0.0.1');
  console.log(JSON.stringify({url:'http://127.0.0.1:'+address.port,pid:process.pid}));
  const input=createInterface({input:process.stdin});
  input.on('line',line=>{try{const value=JSON.parse(line);if(value.action==='quit'){input.close();return;}console.log(JSON.stringify(review.command(value)));}catch(error){console.error(error.message);}});
  input.once('close',()=>review.app.close());
}
