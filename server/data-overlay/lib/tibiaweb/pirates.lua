-- Public naval matchmaking, independent of TFS and the naval HTTP simulation.
local M={};M.__index=M
M.HEROES={"adventurer","cutthroat","corsair","buccaneer","marauder","quartermaster",
  "captain-veyr","rask","brakka","nix","sile"}
M.PRICES={hammer=400,net=300,glasses=600}
local function copy(v) if type(v)~="table" then return v end local o={};
  for k,x in pairs(v) do o[k]=copy(x) end return o end
local function contains(xs,v) for _,x in ipairs(xs) do if x==v then return true end end return false end
local function eligible(p,id)
  if id=="adventurer" then return true end
  return contains(p.heroUnlocks or {},id)
end
function M.new(cfg) return setmetatable({cfg=cfg,groups={},players={},matches={},expeditions={}},M) end
function M:identity(pid)
  local p=self.cfg.identity(pid);assert(p and p.available,"Return to the lobby before preparing a crew.");return p
end
-- L92: training matches never enter history, rating or rewards.
function M.counts(m) return not (type(m)=="table" and m.training) end
function M:busy(pid) return self.players[pid]~=nil or (self.expeditions[pid] or 0)>self.cfg.now() end
function M:group(pid) return self.groups[self.players[pid]] end
function M:create(pid,mode,size)
  self:identity(pid);assert(not self:busy(pid),"Leave your current crew first.")
  assert(mode=="ship-wars" or mode=="fishing","Choose a naval competition.")
  assert(type(size)=="number" and size%1==0 and size>=1 and size<=5,"Choose a crew size from one to five.")
  local count=0;for _ in pairs(self.groups) do count=count+1 end;
    assert(count<256,"The harbor is full. Try again shortly.")
  local id=self.cfg.newId();local code=id:sub(1,6):upper()
  for _,g in pairs(self.groups) do assert(g.code~=code,"Try creating your crew again.") end
  local g={id=id,code=code,leader=pid,mode=mode,crewSize=size,members={pid},ready={},offers={},status="forming",
    createdAt=self.cfg.now()}
  self.groups[id]=g;self.players[pid]=id;return g
end
function M:join(pid,code)
  self:identity(pid);local own=self:group(pid);if own and own.code==code then return end
  assert(not self:busy(pid),"Leave your current crew first.")
  local found;for _,g in pairs(self.groups) do if g.code==code then found=g;break end end
  assert(found and found.status=="forming" and #found.members<found.crewSize,"That crew is unavailable or full.")
  assert(self.cfg.identity(found.leader).available,"The captain is unavailable.")
  found.members[#found.members+1]=pid;found.ready={};self.players[pid]=found.id
end
function M:leave(pid)
  local g=self:group(pid);if not g then self.expeditions[pid]=nil;return end
  if g.matchId then
    local m=self.matches[g.matchId]
    assert(m and m.status=="selecting","Your crew is locked until this match ends.")
    self:cancelMatch(m,"A player left hero selection.",true)
  end
  self.players[pid]=nil;g.ready={};g.status="forming";g.queuedAt=nil;g.offers[tostring(pid)]=nil
  local members={};for _,id in ipairs(g.members) do if id~=pid then members[#members+1]=id end end;g.members=members
  if #members==0 then self.groups[g.id]=nil elseif g.leader==pid then g.leader=members[1] end
end
function M:offer(pid,kind,model)
  local g=assert(self:group(pid),"Prepare a crew first.");
    assert(g.status=="forming","Cosmetics are locked while queued.")
  if model=="" then if g.offers[tostring(pid)] then g.offers[tostring(pid)][kind]=nil end;g.ready={};return end
  local allowed=self.cfg.cosmetics(pid);local found=false
  for _,v in ipairs(allowed) do if v.id==model and v.kind==kind then found=true;break end end
  assert(found,"That ship appearance is not owned.")
  g.offers[tostring(pid)]=g.offers[tostring(pid)] or {};g.offers[tostring(pid)][kind]=model;g.ready={}
end
function M:queue(pid)
  local g=assert(self:group(pid),"Prepare a crew first.");assert(g.leader==pid,"Only the captain can queue this crew.")
  if g.status=="queued" then return end
  assert(g.status=="forming" and self.cfg.healthy(),"Public naval competitions are unavailable.")
  for _,id in ipairs(g.members) do self:identity(id);assert(g.ready[tostring(id)],"Every crewmate must ready up.") end
  g.status="queued";g.queuedAt=self.cfg.now()
end
-- Exact-size packing never splits a friend group. Oldest compatible groups win ties.
function M:crews(mode,size)
  local groups={};
    for _,g in pairs(self.groups) do if g.status=="queued" and g.mode==mode and g.crewSize==size then
    groups[#groups+1]=g end end
  table.sort(groups,function(a,b) return a.queuedAt==b.queuedAt and a.id<b.id or a.queuedAt<b.queuedAt end)
  local used,crews={},{}
  while true do
    local buckets={[0]={}}
    for _,g in ipairs(groups) do if not used[g.id] then
      for left=size,#g.members,-1 do if not buckets[left] and buckets[left-#g.members] then
        local chosen=copy(buckets[left-#g.members]);chosen[#chosen+1]=g.id;buckets[left]=chosen end end
      if buckets[size] then break end
    end end
    local ids=buckets[size]
    if not ids then break end
    local crew={groups=ids,members={},cosmetics={},offers={}}
    local captainGroup=self.groups[ids[1]]
    for _,id in ipairs(ids) do local g=self.groups[id];used[id]=true;
      if #g.members>#captainGroup.members then captainGroup=g end;for _,pid in ipairs(g.members) do
      crew.members[#crew.members+1]=pid;crew.offers[tostring(pid)]=copy(g.offers[tostring(pid)] or {})
    end end
    crew.captain=captainGroup.leader
    local order={crew.captain};
      for _,pid in ipairs(crew.members) do if pid~=crew.captain then order[#order+1]=pid end end
    for _,pid in ipairs(order) do for kind,model in pairs(crew.offers[tostring(pid)]) do
      if not crew.cosmetics[kind] then crew.cosmetics[kind]={model=model,playerId=pid} end end end
    crews[#crews+1]=crew
  end
  return crews
end
function M:release(g)
  for _,pid in ipairs(g.members) do self.players[pid]=nil end;self.groups[g.id]=nil
end
-- L92: a solo training match against a bot fleet. No queue, no ready check, no other humans.
function M:training(pid,mode)
  self:identity(pid);assert(not self:busy(pid),"Leave your current crew first.")
  assert(mode=="ship-wars","Deepwater training sails from the expedition dock.")
  assert(not self.cfg.training or self.cfg.training(),"Training is unavailable right now.")
  assert(self.cfg.healthy(),"The naval host is unavailable. Try again shortly.")
  local now=self.cfg.now();local gid=self.cfg.newId()
  local g={id=gid,code="",leader=pid,mode=mode,crewSize=1,members={pid},ready={},offers={},status="accepting",
    training=true,createdAt=now}
  local m={version=1,id=self.cfg.newId(),mode=mode,crewSize=1,training=true,status="accepting",
    accepted={[tostring(pid)]=true},createdAt=now,deadline=now+15,teams={
      {id="azure",groups={gid},members={pid},cosmetics={},offers={},captain=pid},
      {id="coral",groups={},members={},cosmetics={},offers={},bots=true}}}
  g.matchId=m.id;self.groups[gid]=g;self.players[pid]=gid;self.matches[m.id]=m
end
function M:quitTraining(pid)
  local g=self:group(pid);if not g or not g.training then return end
  local m=g.matchId and self.matches[g.matchId]
  if m then self:cancelMatch(m,"training-ended",false) end
  if self.groups[g.id] then self:release(g) end
end
function M:cancelMatch(m,reason,requeue)
  m.status="cancelled";m.reason=reason;m.finishedAt=self.cfg.now()
  if m.started then self.cfg.cancel(m) end
  for _,team in ipairs(m.teams) do for _,gid in ipairs(team.groups) do
    local g=self.groups[gid];if g and g.training then self:release(g) elseif g then
      g.matchId=nil;g.status=requeue and "queued" or "forming"
      for _,pid in ipairs(g.members) do if not m.accepted[tostring(pid)] then g.status="forming";g.ready={} end end
    end
  end end
  self.matches[m.id]=nil
end
function M:board(m,now)
  if m.mode=="ship-wars" and m.builds then
    for _,build in pairs(m.builds) do if #build.items==0 then build.items={"hammer"};build.gold=600 end end
  end
  local ok,err=pcall(function()
    assert(self.cfg.healthy(),"Naval host unavailable.")
    for _,t in ipairs(m.teams) do for _,pid in ipairs(t.members) do self:identity(pid)
      local valid={};for _,v in ipairs(self.cfg.cosmetics(pid)) do valid[v.id]=v.kind end
      for kind,v in pairs(t.cosmetics) do if v.playerId==pid then
        assert(valid[v.model]==kind,"Ship appearance ownership changed.") end end
    end end
    self.cfg.start(m);m.started=true
  end)
  if ok then m.status="boarding";m.deadline=now+30 else self:cancelMatch(m,tostring(err),false) end
end
function M:pick(pid,d)
  local g=assert(self:group(pid),"No match is waiting.")
  local m=assert(self.matches[g.matchId],"No match is waiting.")
  local key=tostring(pid)
  assert(m.id==d.matchId and m.status=="selecting" and self.cfg.now()<m.deadline,"Hero selection has ended.")
  assert(not m.locked[key],"Your hero is locked.")
  assert(contains(M.HEROES,d.heroId),"Choose a playable pirate hero.")
  assert(eligible(self:identity(pid),d.heroId),"This player appearance is locked; earn its unlock first.")
  for _,team in ipairs(m.teams) do if contains(team.members,pid) then
    for _,other in ipairs(team.members) do
      assert(d.heroId=="adventurer" or other==pid or m.heroes[tostring(other)]~=d.heroId,
        "That hero is already selected by your crew.")
    end
  end end
  if d.cardId~=nil then
    assert(d.cardId=="" or contains(self:identity(pid).cardUnlocks or {},d.cardId),"That marine card is not owned.")
    m.builds[key].cardId=d.cardId~="" and d.cardId or nil
  end
  m.heroes[key]=d.heroId;m.locked[key]=d.lock==true
end
function M:item(pid,d)
  local g=assert(self:group(pid),"No match is waiting.")
  local m=assert(self.matches[g.matchId],"No match is waiting.")
  local key=tostring(pid)
  assert(m.id==d.matchId and m.status=="selecting" and self.cfg.now()<m.deadline,"Item selection has ended.")
  assert(not m.locked[key],"Your build is locked.")
  local price=assert(M.PRICES[d.itemId],"Choose a shop item.")
  local build=m.builds[key];local owned=contains(build.items,d.itemId)
  if d.buy then
    assert(#build.items==0,"Only one utility item may be equipped.")
    assert(not owned,"This item is already owned.");assert(build.gold>=price,"Not enough match gold.")
    build.items[#build.items+1]=d.itemId;build.gold=build.gold-price
  else
    assert(owned,"This item is not owned.");local items={}
    for _,id in ipairs(build.items) do if id~=d.itemId then items[#items+1]=id end end
    build.items=items;build.gold=build.gold+price
  end
end
function M:step()
  local now=self.cfg.now()
  for _,g in pairs(self.groups) do if not g.matchId and g.status=="queued" then for _,pid in ipairs(g.members) do
    local p=self.cfg.identity(pid);if not p or not p.available then g.status="forming";g.ready={};g.queuedAt=nil;
    break end end end end
  for gid,g in pairs(self.groups) do if not g.matchId then
    local online=false;for _,pid in ipairs(g.members) do local p=self.cfg.identity(pid);
      if p and p.available then online=true;break end end
    if online then g.offlineSince=nil else g.offlineSince=g.offlineSince or now;
      if now-g.offlineSince>=60 then for _,pid in ipairs(g.members) do self.players[pid]=nil end;
      self.groups[gid]=nil end end
  end end
  for _,m in pairs(self.matches) do
    if m.status=="accepting" then
      local all=true;
        for _,t in ipairs(m.teams) do for _,pid in ipairs(t.members) do if not m.accepted[tostring(pid)] then all=false
        end end end
      if all then
        if m.mode=="ship-wars" and not m.training then
          m.status="selecting";m.deadline=now+45;m.heroes={};m.locked={};m.builds={}
          for _,team in ipairs(m.teams) do
            for _,pid in ipairs(team.members) do m.builds[tostring(pid)]={gold=1000,items={}} end
            for _,gid in ipairs(team.groups) do self.groups[gid].status="selecting" end
          end
        else self:board(m,now) end
      elseif now>=m.deadline then self:cancelMatch(m,"Ready check expired.",true) end
    elseif m.status=="selecting" then
      if not self.cfg.healthy() then self:cancelMatch(m,"Naval host unavailable.",true)
      else
        if now>=m.deadline then
          for _,team in ipairs(m.teams) do
            local used={}
            for _,pid in ipairs(team.members) do
              local hero=m.heroes[tostring(pid)];if hero then used[hero]=true end
            end
            for _,pid in ipairs(team.members) do local key=tostring(pid)
              if not m.heroes[key] then
                for _,hero in ipairs(M.HEROES) do
                  if (hero=="adventurer" or not used[hero]) and eligible(self:identity(pid),hero) then
                    m.heroes[key]=hero;used[hero]=true;break end
                end
              end
              m.locked[key]=true
            end
          end
        end
        local all=true
        for _,team in ipairs(m.teams) do
          for _,pid in ipairs(team.members) do if not m.locked[tostring(pid)] then all=false end end
        end
        if all then self:board(m,now) end
      end
    elseif m.status=="boarding" or m.status=="running" then
      if self.cfg.healthy() then m.hostDownAt=nil else m.hostDownAt=m.hostDownAt or now end
      local result=self.cfg.result(m.id)
      if result and (result.status=="finished" or result.status=="cancelled") then
        for _,t in ipairs(m.teams) do for _,gid in ipairs(t.groups) do local g=self.groups[gid]
          if g and g.training then self:release(g) elseif g then
          g.matchId=nil;g.status="forming";g.ready={}
          if result.status=="cancelled" and result.reason=="boarding-timeout" then g.status="queued" end
        end end end
        self.matches[m.id]=nil
      elseif result and result.status=="running" then m.status="running"
      elseif m.status=="boarding" and now>=m.deadline then self:cancelMatch(m,"boarding-timeout",true)
      elseif (m.hostDownAt and now-m.hostDownAt>=30) or now>m.deadline+660 then
        self:cancelMatch(m,"Naval host interrupted.",false) end
    end
  end
  for _,mode in ipairs({"ship-wars","fishing"}) do for size=1,5 do
    local crews=self:crews(mode,size)
    local gatherKey=mode..":"..size;self.gather=self.gather or {}
    if #crews>=2 and self.cfg.healthy() then
      self.gather[gatherKey]=self.gather[gatherKey] or now
      if mode=="ship-wars" or #crews>=5 or now-self.gather[gatherKey]>=30 then
        local teams={};
          for n=1,math.min(#crews,mode=="ship-wars" and 2 or 5) do
          crews[n].id=n==1 and "azure" or n==2 and "coral" or "fleet-"..n;teams[#teams+1]=crews[n] end
        local m={version=1,id=self.cfg.newId(),mode=mode,crewSize=size,teams=teams,status="accepting",accepted={},
          createdAt=now,deadline=now+15}
        self.matches[m.id]=m
        for _,t in ipairs(teams) do for _,gid in ipairs(t.groups) do self.groups[gid].status="accepting";
          self.groups[gid].matchId=m.id end end
        self.gather[gatherKey]=nil
      end
    else self.gather[gatherKey]=nil end
  end end
  for pid,expires in pairs(self.expeditions) do if now>=expires then self.expeditions[pid]=nil end end
end
function M:command(pid,t,d)
  if t=="pirates.create" then self:create(pid,d.mode,d.crewSize)
  elseif t=="pirates.join" then self:join(pid,d.code:upper())
  elseif t=="pirates.leave" then self:leave(pid)
  elseif t=="pirates.ready" then local g=assert(self:group(pid),"Prepare a crew first.");
    assert(g.status=="forming","Your crew is locked.");g.ready[tostring(pid)]=d.ready
  elseif t=="pirates.queue" then self:queue(pid)
  elseif t=="pirates.cancel" then local g=assert(self:group(pid),"Prepare a crew first.");
    assert(g.leader==pid and g.status=="queued","Only the captain can withdraw a queued crew.");g.status="forming";
    g.queuedAt=nil
  elseif t=="pirates.offer" then self:offer(pid,d.kind,d.model)
  elseif t=="pirates.accept" then local g=assert(self:group(pid),"No match is waiting.");
    local m=assert(self.matches[g.matchId],"No match is waiting.");
    assert(m.status=="accepting" and self.cfg.now()<m.deadline,"Ready check expired.");
    if d.accept then m.accepted[tostring(pid)]=true else m.accepted[tostring(pid)]=nil;
    self:cancelMatch(m,"A player declined.",true) end
  elseif t=="pirates.hero" then self:pick(pid,d)
  elseif t=="pirates.item" then self:item(pid,d)
  elseif t=="pirates.choose" then
    local g=assert(self:group(pid),"No match is waiting.");
      local m=assert(self.matches[g.matchId],"No match is waiting.");
      assert(m.status=="accepting","Appearances are locked.")
    for _,team in ipairs(m.teams) do if contains(team.members,pid) then
      assert(team.captain==pid,"Only the captain resolves shared appearance slots.");
      local model=team.offers[tostring(d.player)] and team.offers[tostring(d.player)][d.kind];
      assert(model,"That crewmate did not offer this appearance.");
      team.cosmetics[d.kind]={model=model,playerId=d.player};m.accepted={} end end
  elseif t=="pirates.training" then self:training(pid,d.mode)
  elseif t=="pirates.quitTraining" then self:quitTraining(pid)
  elseif t=="pirates.expedition" then
    if d.active then self:identity(pid);assert(not self.players[pid],"Leave your competition crew first.");
      self.expeditions[pid]=self.cfg.now()+60 else self.expeditions[pid]=nil end
  end
  return self:view(pid)
end
function M:countedHistory(pid)
  local out={};for _,v in ipairs(self.cfg.history(pid) or {}) do if M.counts(v) then out[#out+1]=v end end;return out
end
function M:view(pid)
  local g=self:group(pid);local m=g and g.matchId and self.matches[g.matchId]
  local function member(id) local p=self.cfg.identity(id) or {};
    return {id=id,name=p.name or "Sailor",outfit=p.outfit,ready=g and g.ready[tostring(id)] or false} end
  local out={version=2,serverTime=self.cfg.now(),you=pid,available=self.cfg.healthy(),cosmetics=self.cfg.cosmetics(pid),
    history=self:countedHistory(pid),heroUnlocks=(self.cfg.identity(pid) or {}).heroUnlocks or {},
    cardUnlocks=(self.cfg.identity(pid) or {}).cardUnlocks or {},
    expedition=(self.expeditions[pid] or 0)>self.cfg.now()}
  if g then out.crew=copy(g);out.crew.members={};
    for _,id in ipairs(g.members) do out.crew.members[#out.crew.members+1]=member(id) end end
  if m then out.match=copy(m);for _,t in ipairs(out.match.teams) do local members={};
    for _,id in ipairs(t.members) do members[#members+1]=member(id) end;t.members=members end
    if m.started then out.ticket=self.cfg.ticket(m.id,pid) end
  end
  return out
end
return M
