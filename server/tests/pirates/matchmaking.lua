package.path="server/data-overlay/lib/?.lua;"..package.path
local Service=require("tibiaweb.pirates")
local json=require("tibiaweb.json")
local time,serial,started=0,0,{}
local cfg={now=function()return time end,
 newId=function()serial=serial+1;return ("%06x"):format(serial)..string.rep("0",26) end,
 identity=function(pid)return {id=pid,accountId=pid,name="Sailor "..pid,available=true,outfit={looktype=128}}end,
 cosmetics=function()return {{id="cannon-large",kind="cannon"}}end,healthy=function()return true end,
 history=function()return {}end,start=function(m) json.encode(m);started[#started+1]=m.id end,
 result=function()return nil end,ticket=function()return {token=string.rep("a",64),base="/pirates"}end,
 cancel=function()end}
local function refuses(fn)local ok=pcall(fn);assert(not ok,"Expected refusal")end
local function queued(s,pid,mode,size)
 s:create(pid,mode,size);s:command(pid,"pirates.ready",{ready=true});s:queue(pid)
end
local s=Service.new(cfg)
local crew=s:create(1,"ship-wars",2);s:join(2,crew.code)
refuses(function()s:join(3,crew.code)end)
refuses(function()s:queue(2)end)
for _,id in ipairs({1,2})do s:command(id,"pirates.ready",{ready=true})end;s:queue(1)
queued(s,3,"ship-wars",2);queued(s,4,"ship-wars",2);s:step()
local match=s.matches[s:group(1).matchId];assert(match and #match.teams==2 and #match.teams[1].members==2)
assert(match.teams[1].members[1]==1 and match.teams[1].members[2]==2,"Friends split across crews")
json.encode(s:view(1))
s:command(1,"pirates.accept",{accept=true})
assert(require("tibiaweb.protocol").CLIENT["pirates.cannon"]==nil,
 "Preset cannons cannot be selected through the protocol")
for id=1,4 do s:command(id,"pirates.accept",{accept=true})end
s:step();assert(match.status=="selecting");time=45;s:step()
assert(#started==1 and match.status=="boarding")
refuses(function()s:leave(1)end)
time=75;s:step()
assert(not s.matches[match.id] and s:group(1).matchId~=match.id,
 "Unboarded matches must release and requeue willing crews")
time=0
local fishing=Service.new(cfg);queued(fishing,11,"fishing",1);queued(fishing,12,"fishing",1)
fishing:step();assert(next(fishing.matches)==nil);time=29;fishing:step();assert(next(fishing.matches)==nil)
queued(fishing,13,"fishing",1);time=30;fishing:step();local _,fm=next(fishing.matches);assert(fm and #fm.teams==3)
fishing:command(11,"pirates.accept",{accept=true});fishing:command(12,"pirates.accept",{accept=true})
fishing:command(13,"pirates.accept",{accept=false})
assert(fishing:group(11).status=="queued" and fishing:group(13).status=="forming")
local five=Service.new(cfg);for id=21,25 do queued(five,id,"fishing",1)end;five:step();assert(next(five.matches))
for size=1,5 do
 local fleet=Service.new(cfg)
 for team=1,5 do
  local leader=1000+size*100+team*10;local group=fleet:create(leader,"fishing",size)
  for seat=2,size do fleet:join(leader+seat-1,group.code)end
  for _,pid in ipairs(group.members)do fleet:command(pid,"pirates.ready",{ready=true})end;fleet:queue(leader)
 end
 fleet:step();local _,m=next(fleet.matches);assert(m and #m.teams==5)
 for _,team in ipairs(m.teams)do assert(#team.members==size)
  for _,pid in ipairs(team.members)do
   fleet:command(pid,"pirates.accept",{accept=true});fleet:command(pid,"pirates.accept",{accept=true})
  end
 end
 local before=#started;fleet:step();fleet:step();assert(#started==before+1,"Duplicate accept started a second match")
 json.encode(fleet:view(m.teams[1].members[1]))
end
local interruptedCfg={};for k,v in pairs(cfg)do interruptedCfg[k]=v end
local healthy=true;interruptedCfg.healthy=function()return healthy end
local interrupted=Service.new(interruptedCfg)
queued(interrupted,201,"ship-wars",1);queued(interrupted,202,"ship-wars",1);interrupted:step()
interrupted:command(201,"pirates.accept",{accept=true});interrupted:command(202,"pirates.accept",{accept=true})
interrupted:step()
time=time+45;interrupted:step();healthy=false;interrupted:step();time=time+30;interrupted:step()
assert(not next(interrupted.matches) and not interrupted:group(201).matchId,"Host interruption leaked a match lock")
local expedition=Service.new(cfg);expedition:command(301,"pirates.expedition",{active=true})
refuses(function()expedition:create(301,"fishing",1)end);time=time+60;expedition:step();assert(not expedition:busy(301))
local cosmetics=Service.new(cfg);cosmetics:create(31,"ship-wars",1)
refuses(function()cosmetics:offer(31,"cannon","unowned-model")end)
cosmetics:offer(31,"cannon","cannon-large");json.encode(cosmetics:view(31))

print("Pirates matchmaking: friend packing, 1-5 crew sizes, five fishing teams, reservations and history passed")
