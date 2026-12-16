import test from 'node:test';
import assert from 'node:assert/strict';
import {createPiratesGateway} from '../server.mjs';
test('PvP boarding uses the frozen draft and rejects hero overrides even at full health',async t=>{
  const id='a'.repeat(32),ticket='b'.repeat(64),member={id:1,name:'Captain',heroId:'captain-veyr',heroUnlocks:['captain-veyr'],loadout:{gold:700,items:['net']}};
  const record={id,status:'boarding',mode:'ship-wars',crewSize:1,teams:[{id:'azure',members:[member]},{id:'coral',members:[{id:2,name:'Rival',heroId:'nix',heroUnlocks:['nix'],loadout:{gold:1000,items:[]}}]}]};
  const app=createPiratesGateway({autoTick:false,store:{match:async()=>record,authorize:async()=>member}});
  const a=await app.listen(0);t.after(()=>app.close());const base=`http://127.0.0.1:${a.port}/matches/${id}/api/`;
  const post=(action,token,data={})=>fetch(base+action,{method:'POST',headers:{Authorization:'Bearer '+token},body:JSON.stringify(data)});
  assert.equal((await post('session',ticket,{heroId:'brakka'})).status,403);
  const joined=await(await post('session',ticket)).json();
  const actor=app.active.get(id).match.crew.find(a=>a.id===joined.seatId);
  assert.equal(actor.heroId,'captain-veyr');assert.equal(joined.state.heroLocked,true);
  assert.equal((await post('hero',joined.token,{heroId:'rask'})).status,403);
  actor.hp=18;const again=await(await post('session',ticket)).json();assert.equal(again.seatId,joined.seatId);assert.equal(actor.hp,18);assert.equal(actor.heroId,'captain-veyr');
});
