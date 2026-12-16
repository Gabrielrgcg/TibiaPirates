import {finishSinkingAftermath} from './helpers/sinking-aftermath.mjs';
import {finishBossDefeat} from './helpers/boss-defeat.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {BountyCampaign} from '../src/bounty-campaign.mjs';
import {BountyStore} from '../src/bounty-store.mjs';
import {encounterQuote} from '../src/bounty-rules.mjs';
import {shipClass} from '../src/ship-classes.mjs';
import {objectById} from '../src/simulation.mjs';
import {createBountyCampaignServer} from '../bounties-server.mjs';

test('campaign defaults off',()=>assert.throws(()=>createBountyCampaignServer({enabled:false}),/disabled/));
test('every solo villain can walk from the wheel to a real loaded gun and fire',()=>{
  const store=new BountyStore();
  try{
    for(let index=0;index<5;index++){
      const w=new BountyCampaign({store,index}),ship=w.ships[1],a=w.crew.find(a=>a.team==='coral');
      Object.assign(ship,{x:250,y:250,heading:0});Object.assign(w.ships[0],{x:250,y:230,heading:0});
      w.campaignPhase='combat';
      for(let n=0;n<900&&!a.stationId;n++){w.time+=1/30;w.crewStep(a,ship,1/30);}
      assert.ok(a.stationId,`${a.name} reaches a gun instead of sticking on the mast`);
      const weapon=[...ship.cannons,...ship.mortars].find(g=>g.id===a.stationId);
      assert.ok(weapon,`${a.name} operates a physical weapon`);
      assert.equal(ship.mortars.includes(weapon)?w.fireMortar(ship,weapon,a):w.fireCannon(ship,weapon,a),true,a.name);
      assert.ok(objectById(a.stationId,ship));
    }
  }finally{store.close();}
});
test('server progression, solo crews, full-crew flagship, locked reward authority',()=>{
  const store=new BountyStore(),w=new BountyCampaign({store});
  try{
    assert.equal(w.join('intruder',{profileId:null}),null);
    assert.ok(w.join('player',{profileId:'account:1',heroId:'adventurer'}));
    assert.ok(w.campaignCommand('player',{action:'create',slot:1}).ok);
    assert.equal(w.join('other',{profileId:'account:2'}),null);
    assert.equal(w.campaignCommand('player',{action:'sail',act:5}).ok,false);
    for(let i=0;i<6;i++){
      assert.ok(w.campaignCommand('player',{action:'sail',act:i,campaignId:w.profile.id,revision:w.profile.revision}).ok);
      assert.equal(w.crew.filter(a=>a.team==='coral').length,i===5?5:1);
      assert.equal(w.ships[1].maxHp,encounterQuote(i).hullHp);
      if(i===5)assert.equal(shipClass(w.ships[1]).length,15);
      assert.equal(w.campaignCommand('player',{action:'engage'}).ok,false);
      while(w.campaignPhase==='approach'){Object.assign(w.ships[0],w.waypoint);w.step(1/30);}
      assert.equal(w.campaignPhase,'cinematic');
      assert.ok(w.campaignCommand('player',{action:'skip-intro'}).ok);
      assert.equal(w.campaignPhase,'bounty');
      assert.ok(w.campaignCommand('player',{action:'engage'}).ok);
      assert.equal(w.campaignCommand('player',{action:'sail',difficulty:'nightmare'}).ok,false);
      assert.equal(w.campaignCommand('player',{action:'claim',gold:999999}).ok,false);
      for(const boss of w.crew.filter(a=>a.team==='coral'))w.killActor(boss,'test','azure');
      w.step(1/30);
      finishBossDefeat(w,'player');
      assert.equal(w.campaignPhase,'reward');
      assert.equal(w.receipt.newAchievement,true);
      const total=store.loadCampaign('account:1',w.profile.id).gold;w.step(1/30);assert.equal(store.loadCampaign('account:1',w.profile.id).gold,total);
    }
    assert.equal(store.loadCampaign('account:1',w.profile.id).achievements.length,6);
  }finally{store.close();}
});
test('lost ship is a campaign defeat and cannot pay a bounty',()=>{
  const store=new BountyStore(),w=new BountyCampaign({store});
  try{w.join('p',{profileId:'p'});w.campaignPhase='combat';w.sinkShip(w.ships[0]);w.sinkShip(w.ships[1]);w.settle();finishSinkingAftermath(w);assert.equal(w.campaignPhase,'defeat');assert.equal(store.load('p').gold,0);}
  finally{store.close();}
});

test('HTTP sessions preserve guest progress, reject forged awards and lock enemy seats',async()=>{
  const store=new BountyStore(),app=createBountyCampaignServer({enabled:true,store});
  const address=await app.listen(0,'127.0.0.1'),base=`http://127.0.0.1:${address.port}`;
  const post=(path,payload={},token=null,cookie=null)=>fetch(base+'/api/'+path,{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{}),...(cookie?{Cookie:cookie}:{})},body:JSON.stringify(payload)});
  try{
    const response=await post('session',{profileId:'forged',team:'coral'}),cookie=response.headers.get('set-cookie').split(';')[0],session=await response.json();
    assert.equal(session.team,'azure');assert.notEqual(app.match.identity,'forged');
    const full=await post('session',{});assert.equal(full.status,409);assert.equal(full.headers.get('set-cookie'),null,'a full expedition must not create unused persistent guest identities');
    assert.equal((await post('campaign',{action:'claim',gold:999999},session.token)).status,409);
    assert.equal((await post('campaign',{action:'sail',act:5},session.token)).status,409);
    assert.equal((await post('preview-loadout',{},session.token)).status,403);
    const switched=await(await post('seat',{team:'coral'},session.token)).json();assert.equal(switched.team,'azure');
    assert.equal((await fetch(base+'/api/campaign',{method:'POST',headers:{Origin:'https://evil.invalid',Authorization:'Bearer '+session.token},body:'{}'})).status,403);
    const created=await(await post('campaign',{action:'create',slot:1},session.token)).json();
    const identity=app.match.identity;store.clearCampaign(identity,created.state.campaign.profile.id,0,'standard','http-fixture');
    await post('leave',{},session.token);
    const next=await(await post('session',{},null,cookie)).json();
    const id=next.state.campaign.saves[0].id;
    const loaded=await(await post('campaign',{action:'load',campaignId:id},next.token)).json();
    assert.equal(loaded.state.campaign.profile.gold,1500+encounterQuote(0).gold);
    assert.equal(loaded.state.campaign.profile.achievements.length,1);
    assert.equal((await post('campaign',{action:'sail',act:1,campaignId:id,revision:loaded.state.campaign.profile.revision},next.token)).status,200);
    assert.ok((await(await fetch(base+'/')).text()).includes('bounties.mjs'));
    assert.equal((await fetch(base+'/assets/bounties/concepts/nix.webp')).status,200);
  }finally{await app.close();store.close();}
});
