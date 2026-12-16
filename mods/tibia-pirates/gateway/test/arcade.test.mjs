import test from 'node:test';import assert from 'node:assert/strict';
import {createPiratesGateway} from '../server.mjs';import {BountyStore} from '../../naval/src/bounty-store.mjs';
import {createArcadeHost} from '../arcade.mjs';
const character=id=>({id,accountId:7,name:'Captain '+id,outfit:{looktype:128},level:25});
test('Arcade requires a scoped ticket, isolates character saves, reconnects and revokes expired leases',async t=>{
  const ledger=new BountyStore();t.after(()=>ledger.close());let valid=true;
  const authority={authorizeArcade:async token=>valid&&token==='a'.repeat(64)?character(1):null,touchArcade:async()=>valid};
  const app=createPiratesGateway({store:authority,arcadeEnabled:true,campaignStore:ledger,autoTick:false});
  const a=await app.listen(0);t.after(()=>app.close());const base=`http://127.0.0.1:${a.port}/arcade/1/api/`;
  const post=(action,token,body={})=>fetch(base+action,{method:'POST',headers:{Authorization:'Bearer '+token},body:JSON.stringify(body)});
  assert.equal((await post('session','account-token')).status,403);
  assert.equal((await fetch(base.replace('/1/','/2/')+'session',{method:'POST',headers:{Authorization:'Bearer '+'a'.repeat(64)},body:'{}'})).status,403);
  const joined=await(await post('session','a'.repeat(64),{heroId:'adventurer'})).json();assert.ok(joined.token);assert.equal(joined.state.campaign.profile.gold,0);
  const created=await(await post('campaign',joined.token,{action:'create',slot:1})).json(),profile=created.state.campaign.profile;
  assert.equal(profile.boat.length,7);assert.equal(created.state.campaign.saves.length,1);
  assert.equal((await post('campaign',joined.token,{action:'sail',act:0})).status,409,'sailing requires a selected campaign revision');
  const sailed=await(await post('campaign',joined.token,{action:'sail',act:0,difficulty:'standard',seed:7,campaignId:profile.id,revision:profile.revision})).json();assert.equal(sailed.state.campaign.phase,'approach');
  const again=await(await post('session','a'.repeat(64),{heroId:'cutthroat'})).json();assert.equal(again.seatId,joined.seatId);assert.equal(again.state.campaign.phase,'approach');
  assert.equal((await post('input',joined.token,{sequence:1,input:{}})).status,401,'old session superseded');
  const harbor=await(await post('campaign',again.token,{action:'harbor',campaignId:profile.id,revision:profile.revision})).json();
  assert.equal(harbor.state.campaign.phase,'intro');assert.equal(harbor.state.campaign.profile.id,profile.id);
  assert.equal(harbor.state.ships[0].hp,harbor.state.ships[0].maxHp);
  valid=false;assert.equal((await post('campaign',again.token,{action:'pause'})).status,403);
  assert.deepEqual(ledger.listCampaigns('2'),[]);assert.equal(ledger.loadCampaign('1',profile.id).gold,1500,'interruption cannot grant rewards');
});
test('Arcade is disabled by default',async t=>{
  const app=createPiratesGateway({store:{},autoTick:false});const a=await app.listen(0);t.after(()=>app.close());
  assert.equal((await fetch(`http://127.0.0.1:${a.port}/arcade/1/api/session`,{method:'POST',body:'{}'})).status,404);
});

test('revoking an expired voyage cannot delete its replacement while close drains',async()=>{
  let finishClose;
  const closing=new Promise(resolve=>{finishClose=resolve;});
  const host=createArcadeHost({ledger:{},authority:{authorizeArcade:async token=>token==='new',touchArcade:async()=>true}});
  host.active.set('1',{ticket:'expired',seen:0,game:{connected:false,close:()=>closing}});
  const eviction=host.tick();await new Promise(resolve=>setImmediate(resolve));
  const replacement={ticket:'new',seen:Date.now(),game:{connected:true,close:async()=>{}}};
  host.active.set('1',replacement);finishClose();await eviction;
  assert.equal(host.active.get('1'),replacement);
  await host.close();
});
