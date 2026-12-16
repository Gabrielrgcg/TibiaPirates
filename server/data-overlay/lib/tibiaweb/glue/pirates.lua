local ProfileTickets=require("tibiaweb.pirates_profile")
local Service=require("tibiaweb.pirates")
local json=require("tibiaweb.json")
local H={TYPES={}}
H.BLOCKED={
 ["listing.create"]=true,["listing.join"]=true,["ready.start"]=true,["ready.answer"]=true,
 ["watch.start"]=true,["watch.next"]=true,["tutorial.start"]=true,["cb.queue"]=true,["cb.challenge.respond"]=true,
}
for _,t in ipairs({"get","create","join","leave","ready","queue","cancel","offer","accept","choose","expedition",
  "training","quitTraining","hero","item","arcade"}) do
  H.TYPES["pirates."..t]=true end
local R,service,cat,profiles
local function esc(s) return db.escapeString(tostring(s)) end
local function write(sql) assert(db.query(sql),"Pirates storage is unavailable. Apply the naval migrations.") end
local function rows(sql,cols)
  local id=db.storeQuery(sql);local out={};if not id then return out end
  repeat local row={};
    for k,kind in pairs(cols) do row[k]=kind=="n" and result.getNumber(id,k) or result.getString(id,k) end;
    out[#out+1]=row until not result.next(id)
  result.free(id);return out
end
local function decode(s) local ok,v=pcall(json.decode,s or "");return ok and type(v)=="table" and v or nil end
local function secureHex(n) local out={};
  for i=1,n do out[i]=("%02x"):format(R.rng:int(0,255)) end return table.concat(out) end
local function identity(pid)
  local p=R.player(pid);if not p then return nil end
  local o=p:getOutfit();local guild=p:getGuild()
  local unlocks={}
  for _,row in ipairs(rows("SELECT hero_id FROM naval_hero_unlocks WHERE player_id="..pid,{hero_id="s"})) do
    unlocks[#unlocks+1]=row.hero_id end
  local cards={}
  for _,row in ipairs(rows("SELECT card_id FROM naval_marine_cards WHERE player_id="..pid,{card_id="s"})) do
    cards[#cards+1]=row.card_id end
  return {id=pid,accountId=p:getAccountId(),name=p:getName(),level=p:getLevel(),heroUnlocks=unlocks,cardUnlocks=cards,
    guildId=guild and guild:getId(),
    available=R.eligible(pid) and not R.m:runOf(pid) and not R.m:watching(pid)
      and not (R.cardgame and R.cardgame.svc and (R.cardgame.svc.matchOf[pid]
        or (R.cardgame.svc.pvp and R.cardgame.svc.pvp.queued[pid]))),
    outfit={looktype=o.lookType,head=o.lookHead,body=o.lookBody,legs=o.lookLegs,feet=o.lookFeet,addons=o.lookAddons}}
end
local function cosmetics(pid)
  local p=identity(pid);if not p or not cat then return {} end
  local ids={}
  for id,item in pairs(cat.byId) do if item.included then ids[id]="guild" end end
  if p.guildId then
    local owned=rows("SELECT u.sku FROM guild_ship_unlocks u LEFT JOIN player_storage s ON s.player_id=u.player_id"
      .." AND s.`key`="..R.lobby.STORAGE_SHOP.." WHERE u.guild_id="..p.guildId
      .." AND (u.state='owned' OR (u.state='pending' AND s.value>=u.ledger_id))",{sku="s"})
    for _,row in ipairs(owned) do ids[row.sku]="guild" end
  end
  local owned=rows("SELECT cosmetic_id FROM cosmetic_owned WHERE account_id="..p.accountId,{cosmetic_id="s"})
  for _,row in ipairs(owned) do
    local id=row.cosmetic_id:gsub("^ship%.","");if cat.byId[id] then ids[id]="personal" end
  end
  local out={};for id,source in pairs(ids) do local i=cat.byId[id];
    if i then out[#out+1]={id=id,name=i.name,kind=i.kind,source=source} end end
  table.sort(out,function(a,b)return a.name<b.name end);return out
end
function H.init(runtime)
  R=runtime
  profiles=ProfileTickets.new({now=os.time,identity=identity,token=function()return secureHex(32) end,
    read=function(pid,cutoff)
      local old=rows("SELECT token FROM naval_profile_tickets WHERE player_id="..pid
        .." AND expires_at>"..cutoff,{token="s"})[1]
      return old and old.token
    end,
    write=function(pid,token,expires,p)
      write(("INSERT INTO naval_profile_tickets(player_id,token,expires_at,character_data) VALUES(%d,%s,%d,%s) "
        .."ON DUPLICATE KEY UPDATE token=VALUES(token),expires_at=VALUES(expires_at),"
        .."character_data=VALUES(character_data)")
        :format(pid,esc(token),expires,esc(json.encode(p))))
    end})
  local file=assert(io.open("data/pirates/cosmetics.json","rb"),"Pirates cosmetic catalog missing")
  cat=json.decode(file:read("a"));file:close();cat.byId={}
  for _,item in ipairs(cat.items) do cat.byId[item.id]=item end
  db.query("UPDATE naval_matches SET status='cancelled',finished_at=UNIX_TIMESTAMP(),"
    .."payload=JSON_SET(payload,'$.status','cancelled','$.reason','Server restarted') "
    .."WHERE status IN ('boarding','running')")
  db.query("DELETE FROM naval_profile_tickets WHERE expires_at<UNIX_TIMESTAMP()")
  db.query("DELETE FROM naval_tickets WHERE expires_at<UNIX_TIMESTAMP()")
  db.query("DELETE FROM naval_expeditions")
  db.query("DELETE FROM naval_arcade_sessions")
  service=Service.new({identity=identity,now=os.time,newId=function()return secureHex(16) end,cosmetics=cosmetics,
    healthy=function()
      if os.getenv("TW_PIRATES")~="on" then return false end
      local row=rows("SELECT seen_at FROM naval_host_health WHERE host_id='public'",{seen_at="n"})[1]
      return row and row.seen_at>=os.time()-10 or false
    end,
    -- L92: training is on unless TW_PIRATES_TRAINING=off (it still needs TW_PIRATES=on and a healthy host).
    training=function() return os.getenv("TW_PIRATES_TRAINING")~="off" end,
    history=function(pid)
      local out={}
      local list=rows("SELECT m.payload,m.status FROM naval_matches m JOIN naval_participants p ON p.match_id=m.id "
        .."WHERE p.player_id="..pid.." AND m.status IN ('finished','cancelled') ORDER BY m.created_at DESC LIMIT 30",
        {payload="s",status="s"})
      for _,row in ipairs(list) do local v=decode(row.payload);if v then v.status=row.status;out[#out+1]=v end end
      return out
    end,
    start=function(m)
      local frozen=decode(json.encode(m));frozen.status="boarding";frozen.boardingAt=os.time();
        frozen.seed=R.rng:int(1,2147483647)
      for _,team in ipairs(frozen.teams) do local members={};for _,pid in ipairs(team.members) do local p=identity(pid);
        assert(p and p.available,"A crewmate is unavailable.");
        members[#members+1]={id=p.id,accountId=p.accountId,name=p.name,level=p.level,outfit=p.outfit,
          heroId=m.heroes and m.heroes[tostring(pid)],heroUnlocks=p.heroUnlocks,cardUnlocks=p.cardUnlocks,
          loadout=m.builds and m.builds[tostring(pid)]}
      end;team.members=members end
      write("START TRANSACTION")
      local ok,err=pcall(function()
        write(("INSERT INTO naval_matches(id,mode,status,created_at,payload) VALUES(%s,%s,'boarding',%d,%s)")
          :format(esc(m.id),esc(m.mode),m.createdAt,esc(json.encode(frozen))))
        for _,team in ipairs(frozen.teams) do for _,p in ipairs(team.members) do
          local token=secureHex(32)
          write(("INSERT INTO naval_tickets(token,match_id,player_id,expires_at,character_data) "
            .."VALUES(%s,%s,%d,%d,%s)"):format(esc(token),esc(m.id),p.id,os.time()+7200,esc(json.encode(p))))
          -- L92: training never enters naval_participants, so it never reaches personal history.
          if Service.counts(m) then
            write(("INSERT INTO naval_participants(match_id,player_id) VALUES(%s,%d)"):format(esc(m.id),p.id)) end
        end end
        write("COMMIT")
      end)
      if not ok then db.query("ROLLBACK");error(err) end
    end,
    result=function(id)
      local row=rows("SELECT status,payload FROM naval_matches WHERE id="..esc(id),{status="s",payload="s"})[1]
      if row then local out=decode(row.payload) or {};out.status=row.status;return out end
    end,
    ticket=function(id,pid)
      local row=rows(("SELECT token FROM naval_tickets WHERE match_id=%s AND player_id=%d AND expires_at>%d")
        :format(esc(id),pid,os.time()),{token="s"})[1]
      return row and {token=row.token,base="/pirates/matches/"..id} or nil
    end,
    cancel=function(m)
      write(("UPDATE naval_matches SET status='cancelled',finished_at=%d,"
        .."payload=JSON_SET(payload,'$.status','cancelled','$.reason',%s) "
        .."WHERE id=%s AND status IN ('boarding','running')"):format(os.time(),esc(m.reason),esc(m.id)))
    end,
  })
  H.service=service
  local function tick() local ok,err=pcall(service.step,service);
    if not ok then print(">> [Harbor] "..tostring(err)) end;addEvent(tick,500) end
  addEvent(tick,500)
end
function H.busy(pid)
  if service and service:busy(pid) then return true end
  local row=rows("SELECT expires_at FROM naval_expeditions WHERE player_id="..pid,{expires_at="n"})[1]
  if row and row.expires_at>os.time() then return true end
  local arcade=rows("SELECT expires_at FROM naval_arcade_sessions WHERE player_id="..pid,{expires_at="n"})[1]
  return arcade and arcade.expires_at>os.time() or false
end
function H.handle(player,t,d,rid)
  local pid=player:getGuid()
  local ok,out=pcall(function()
    assert(service,"The harbor is unavailable.")
    if (t=="pirates.create" or t=="pirates.join" or t=="pirates.training") and not service:group(pid) then
      assert(not H.busy(pid),"Leave your current crew or expedition first.") end
    local arcadeTicket
    if t=="pirates.arcade" then
      if d.active then
        assert(os.getenv("TW_PIRATES_ARCADE")=="on" and os.getenv("TW_PIRATES")=="on","Solo Arcade is unavailable.")
        local p=identity(pid);assert(p and p.available,"Return to the lobby first.")
        local old=rows("SELECT token FROM naval_arcade_sessions WHERE player_id="..pid
          .." AND expires_at>"..os.time(),{token="s"})[1]
        assert(old or not H.busy(pid),"Finish your current Pirates activity first.")
        arcadeTicket=old and old.token or secureHex(32)
        write(("INSERT INTO naval_arcade_sessions(player_id,token,expires_at,character_data) VALUES(%d,%s,%d,%s) "
          .."ON DUPLICATE KEY UPDATE token=VALUES(token),expires_at=VALUES(expires_at),"
          .."character_data=VALUES(character_data)")
          :format(pid,esc(arcadeTicket),os.time()+60,esc(json.encode(p))))
      else write("DELETE FROM naval_arcade_sessions WHERE player_id="..pid) end
    elseif t=="pirates.expedition" and d.active then
      local own=rows("SELECT token FROM naval_expeditions WHERE player_id="..pid
        .." AND expires_at>"..os.time(),{token="s"})[1]
      assert(own or not H.busy(pid),"Finish your current Pirates activity first.")
    end
    local state=service:command(pid,t,d)
    state.arcadeAvailable=state.available and os.getenv("TW_PIRATES_ARCADE")=="on" and os.getenv("TW_PIRATES")=="on"
    local arcade=rows("SELECT expires_at FROM naval_arcade_sessions WHERE player_id="..pid,{expires_at="n"})[1]
    state.arcade=arcade and arcade.expires_at>os.time() or false
    state.arcadeTicket=arcadeTicket
    if t=="pirates.get" then state.profileTicket=profiles:get(pid) end
    if t=="pirates.expedition" then
      if d.active then
        local p=identity(pid);p.training=d.training==true or nil
        local old=rows("SELECT token FROM naval_expeditions WHERE player_id="..pid.." AND expires_at>"..os.time(),
          {token="s"})[1]
        local token=old and old.token or secureHex(32)
        write(("INSERT INTO naval_expeditions(player_id,token,expires_at,character_data) VALUES(%d,%s,%d,%s) "
          .."ON DUPLICATE KEY UPDATE token=VALUES(token),expires_at=VALUES(expires_at),"
          .."character_data=VALUES(character_data)"):format(pid,esc(token),os.time()+60,esc(json.encode(p))))
        state.expeditionTicket=token
      else write("DELETE FROM naval_expeditions WHERE player_id="..pid) end
    end
    return state
  end)
  if ok then R.send(pid,"pirates.state",out,rid) else R.send(pid,"error",{code="not_allowed",message=tostring(out)},rid)
    end
end
function H.logout(pid)
  db.query("DELETE FROM naval_profile_tickets WHERE player_id="..pid)
  local g=service and service:group(pid)
  local m=g and g.matchId and service.matches[g.matchId]
  if g and (not m or m.status=="selecting") then pcall(service.leave,service,pid) end
end
return H
