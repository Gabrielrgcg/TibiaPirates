import {readFile} from 'node:fs/promises';
import {randomBytes} from 'node:crypto';
import {LuaFactory} from 'wasmoon';
import {DEFAULT_PLAYER_COLORS} from '../naval/src/player-colors.mjs';
import {OUTFIT_MODELS} from '../naval/src/outfit-catalog.mjs';

/** Loopback guest identities around the same Lua coordinator used by TFS. No website credentials or DB. */
export async function createLocalAuthority({now=Date.now,heroUnlocks=()=>[],cardUnlocks=()=>[],history=[] ,saveHistory=()=>{}}={}){
  const lua=await new LuaFactory().createEngine(),guests=new Map(),identities=new Map(),records=new Map(),tickets=new Map(),leases=new Map();
  for(const record of history)if(['finished','cancelled'].includes(record.status))records.set(record.id,record);
  let serial=0;
  lua.global.set('localNow',()=>Math.floor(now()/1000));
  lua.global.set('localId',()=>randomBytes(16).toString('hex'));
  lua.global.set('localIdentity',id=>{const p=identities.get(id);return JSON.stringify(p?{...p,heroUnlocks:heroUnlocks(p),cardUnlocks:cardUnlocks(p)}:null);});
  lua.global.set('localResult',id=>JSON.stringify(records.get(id)??null));
  lua.global.set('localHistory',id=>JSON.stringify([...records.values()].filter(r=>!r.training&&['finished','cancelled'].includes(r.status)&&r.teams.some(t=>t.members.some(p=>p.id===id))).slice(-30).reverse()));
  lua.global.set('localTicket',(id,pid)=>JSON.stringify(tickets.get(id+':'+pid)?.ticket??null));
  lua.global.set('localStart',raw=>{
    const match=JSON.parse(raw),record={...match,status:'boarding',boardingAt:Math.floor(now()/1000),teams:match.teams.map(team=>({...team,members:team.members.map(id=>({...identities.get(id),heroUnlocks:heroUnlocks(identities.get(id)),cardUnlocks:cardUnlocks(identities.get(id)),heroId:match.heroes?.[String(id)],loadout:match.builds?.[String(id)]}))}))};
    records.set(match.id,record);
    for(const team of record.teams)for(const member of team.members)tickets.set(match.id+':'+member.id,{member,ticket:{token:randomBytes(32).toString('hex'),base:'/pirates/matches/'+match.id}});
  });
  lua.global.set('localCancel',raw=>{const match=JSON.parse(raw),record=records.get(match.id);if(record){Object.assign(record,{status:'cancelled',reason:match.reason,finishedAt:match.finishedAt});if(!record.training)saveHistory(record);}});
  for(const name of ['json','protocol','pirates']){
    const source=await readFile(new URL('../../../server/data-overlay/lib/tibiaweb/'+name+'.lua',import.meta.url),'utf8');
    await lua.doString(`package.preload['tibiaweb.${name}']=function()\n${source}\nend`);
  }
  await lua.doString(`
    local json=require('tibiaweb.json')
    local Protocol=require('tibiaweb.protocol')
    local Service=require('tibiaweb.pirates')
    local service=Service.new({now=localNow,newId=localId,healthy=function() return true end,
      identity=function(id) return json.decode(localIdentity(id)) end,cosmetics=function() return {} end,
      history=function(id) return json.decode(localHistory(id)) end,
      result=function(id) return json.decode(localResult(id)) end,
      ticket=function(id,pid) return json.decode(localTicket(id,pid)) end,
      start=function(m) localStart(json.encode(m)) end,cancel=function(m) localCancel(json.encode(m)) end})
    function localCommand(id,raw)
      local ok,msg,detail=Protocol.decodeClient(raw)
      assert(ok,detail or msg)
      assert(msg.t:sub(1,8)=='pirates.','Only Pirates commands are accepted.')
      service:step()
      service:command(id,msg.t,msg.d)
      service:step()
      return json.encode(service:view(id))
    end
    function localStep() service:step() end
    function localBusy(id) return service:busy(id) end
  `);
  const invoke=lua.global.get('localCommand'),step=lua.global.get('localStep'),busy=lua.global.get('localBusy');
  const command=(token,type,data={})=>{
    const guest=guests.get(token);if(!guest)throw Error('Choose a local captain again.');
    const current=leases.get(guest.id),mode=type==='pirates.arcade'?'arcade':type==='pirates.expedition'?'fishing':null;
    if(current&&current.expires>now()&&mode&&current.mode!==mode)throw Error('Finish your current voyage first.');
    const state=JSON.parse(invoke(guest.id,JSON.stringify({v:1,t:type,d:data})));
    if(type==='pirates.arcade'&&data.active){
      if(state.crew)throw Error('Leave your competition crew first.');
      leases.set(guest.id,{mode:'arcade',expires:now()+60000});
      invoke(guest.id,JSON.stringify({v:1,t:'pirates.expedition',d:{active:true}}));
    }else if(type==='pirates.expedition'&&data.active){
      leases.set(guest.id,{mode:'fishing',expires:now()+60000});
    }else if(['pirates.arcade','pirates.expedition'].includes(type)&&!data.active){
      leases.delete(guest.id);invoke(guest.id,JSON.stringify({v:1,t:'pirates.expedition',d:{active:false}}));
    }
    state.arcadeAvailable=true;state.arcade=leases.get(guest.id)?.mode==='arcade';
    return {t:'pirates.state',d:state};
  };
  return {
    guests,records,tickets,command,step,busy,
    leaveProfile(identity){const guest=[...guests.entries()].find(([,p])=>p.profileId===identity);if(!guest)return;const [token]=guest,state=command(token,'pirates.get').d;if(state.crew?.training)command(token,'pirates.quitTraining');command(token,'pirates.leave');command(token,'pirates.arcade',{active:false});},
    guest(token){return guests.get(token);},
    setOutfit(token,outfit){
      const guest=guests.get(token);if(!guest)throw Error('Choose a local captain again.');
      if(busy(guest.id)||leases.get(guest.id)?.expires>now())throw Error('Return to harbor and leave your voyage before changing outfit.');
      if(!outfit||!Number.isInteger(outfit.looktype)||!OUTFIT_MODELS[outfit.looktype])throw Error('Choose a classic outfit.');
      if(['head','body','legs','feet'].some(k=>!Number.isInteger(outfit[k])||outfit[k]<0||outfit[k]>132))throw Error('Choose a native palette color.');
      if(!Number.isInteger(outfit.addons)||outfit.addons<0||outfit.addons>3)throw Error('Choose valid outfit addons.');
      guest.outfit={looktype:outfit.looktype,head:outfit.head,body:outfit.body,legs:outfit.legs,feet:outfit.feet,addons:[328,329].includes(outfit.looktype)?0:outfit.addons};return structuredClone(guest);
    },
    createGuest(profileId=null,{id:stableId}={}){
      if(profileId!==null&&(typeof profileId!=='string'||!profileId||profileId.length>160))throw Error('Verified game profile required.');const existing=profileId&&[...identities.values()].find(p=>p.profileId===profileId);
      if(guests.size>=128&&!existing)throw Error('Local captain limit reached.');
      const id=existing?.id??stableId??++serial;if(!Number.isSafeInteger(id)||id<1||id>4000000000||identities.has(id)&&identities.get(id)!==existing)throw Error('Invalid coordinator identity.');
      const token=randomBytes(32).toString('hex'),character=existing??{id,accountId:id,name:'Captain '+id,level:25,available:true,outfit:{looktype:134,...DEFAULT_PLAYER_COLORS,addons:0}};
      if(existing)for(const [old,p]of guests)if(p.id===id)guests.delete(old);
      character.profileId=profileId;guests.set(token,character);identities.set(id,character);return {token,character};
    },
    store:{
      async authorize(id,token){return [...tickets.entries()].find(([key,value])=>key.startsWith(id+':')&&value.ticket.token===token)?.[1].member;},
      async match(id){return records.get(id);},
      async running(id){records.get(id).status='running';},
      async complete(record){records.set(record.id,record);if(!record.training)saveHistory(record);},
      async heartbeat(){},
    },
    tick(){for(const [id,lease]of leases)if(lease.expires<=now())leases.delete(id);step();},
    close(){lua.global.close();}
  };
}
