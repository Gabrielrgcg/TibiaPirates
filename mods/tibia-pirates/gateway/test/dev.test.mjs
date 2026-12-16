import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import path from 'node:path';
import {createPiratesDev} from '../../dev.mjs';
test('the self-contained local mod serves three playable entries and their dependency graphs on loopback',async()=>{
  const directory=await mkdtemp(path.join(tmpdir(),'tw-pirates-dev-')),app=await createPiratesDev({directory}),controllers=[];
  try{
    const address=await app.listen(0),base=`http://127.0.0.1:${address.port}`;assert.equal(address.address,'127.0.0.1');
    const home=await(await fetch(base)).text();for(const label of ['Arcade','Naval Wars','Deepsea Fishing','Open Tibia World'])assert.ok(home.includes(label),label);
    const banner=/src="([^"]+logo.png)"/.exec(home)?.[1];assert.ok(banner,'The Pirates masthead has a local URL');assert.equal((await fetch(base+banner)).status,200);
    for(const route of ['/solo','/training','/deepwater','/arcade/src/arcade-client.mjs','/arcade/web/bounties.css','/naval/src/avatar-client.mjs','/fishing/modules/fishing/src/client.mjs','/fishing/modules/naval/assets/catalog.json'])assert.equal((await fetch(base+route)).status,200,route);
    const post=(route,data)=>fetch(base+route,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
    const fishing=await(await post('/fishing/api/session',{heroId:'adventurer'})).json();assert.equal(fishing.accountBound,false);assert.ok(fishing.token);
    const campaign=await(await post('/arcade/api/session',{heroId:'adventurer'})).json();assert.equal(campaign.state.campaign.index,0);assert.ok(campaign.token);
    const captains=await Promise.all([post('/local/captain',{}),post('/local/captain',{})].map(async response=>await(await response).json()));
    const command=async(captain,t,d={})=>{
      const response=await fetch(base+'/local/command',{method:'POST',headers:{'Content-Type':'application/json','X-Pirates-Guest':captain.token},body:JSON.stringify({t,d})});
      const packet=await response.json();assert.equal(response.status,200,JSON.stringify(packet));return packet.d;
    };
    for(const captain of captains){await command(captain,'pirates.create',{mode:'ship-wars',crewSize:1});await command(captain,'pirates.ready',{ready:true});await command(captain,'pirates.queue');}
    const found=await command(captains[0],'pirates.get');assert.equal(found.match.status,'accepting');
    for(const captain of captains)await command(captain,'pirates.accept',{accept:true});
    assert.equal((await command(captains[0],'pirates.get')).match.status,'selecting');
    for(const captain of captains)await command(captain,'pirates.hero',{matchId:found.match.id,heroId:'adventurer',lock:true});
    const approved=await command(captains[0],'pirates.get');assert.equal(approved.match.status,'boarding');assert.ok(approved.ticket.token);
    const session=await fetch(base+approved.ticket.base+'/api/session',{method:'POST',headers:{Authorization:'Bearer '+approved.ticket.token},body:'{}'});
    assert.equal(session.status,201);const boarded=await session.json();assert.equal(boarded.state.heroLocked,true);
    assert.equal(boarded.state.crew.find(p=>p.id===boarded.seatId).heroId,'adventurer');
    const override=await fetch(base+approved.ticket.base+'/api/session',{method:'POST',headers:{Authorization:'Bearer '+approved.ticket.token},body:JSON.stringify({heroId:'cutthroat'})});assert.equal(override.status,403);
    const rival=await command(captains[1],'pirates.get');
    const rivalSession=await(await fetch(base+rival.ticket.base+'/api/session',{method:'POST',headers:{Authorization:'Bearer '+rival.ticket.token},body:'{}'})).json();
    for(const player of [boarded,rivalSession]){
      const controller=new AbortController();controllers.push(controller);
      const stream=await fetch(base+approved.ticket.base+'/api/events',{headers:{Authorization:'Bearer '+player.token},signal:controller.signal});await stream.body.getReader().read();
    }
    for(let attempt=0;attempt<100&&app.authority.records.get(found.match.id).status!=='running';attempt++)await new Promise(resolve=>setTimeout(resolve,10));
    assert.equal(app.authority.records.get(found.match.id).status,'running');assert.equal(boarded.state.crew.length,2);assert.ok(boarded.state.crew.every(p=>p.bot===false));
    assert.equal((await fetch(base+'/local/command',{method:'POST',headers:{Origin:'https://other.example'},body:'{}'})).status,403);
  }finally{
    for(const controller of controllers)controller.abort();
    await app.close();if(path.resolve(directory).startsWith(path.resolve(tmpdir())+path.sep))await rm(directory,{recursive:true,force:true});
  }
});
