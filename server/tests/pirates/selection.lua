package.path="server/data-overlay/lib/?.lua;"..package.path
local Service=require("tibiaweb.pirates")
local now,serial,starts=0,0,0
local cfg={now=function()return now end,
 newId=function()serial=serial+1;return ("%06x"):format(serial)..string.rep("0",26)end,
 identity=function(id)return {id=id,name="Sailor "..id,available=true,
  heroUnlocks={"captain-veyr","rask","brakka","nix","sile"}}end,cosmetics=function()return {}end,
 healthy=function()return true end,history=function()return {}end,result=function()end,
 start=function()starts=starts+1 end,cancel=function()end,ticket=function()return {}end}
local function refuses(fn)assert(not pcall(fn),"Expected refusal")end
local function matched(size)
 local s=Service.new(cfg)
 for side=0,1 do local leader=side*5+1;local g=s:create(leader,"ship-wars",size)
  for n=2,size do s:join(side*5+n,g.code)end
  for _,id in ipairs(g.members)do s:command(id,"pirates.ready",{ready=true})end;s:queue(leader)
 end
 s:step();local m=s.matches[s:group(1).matchId]
 for _,team in ipairs(m.teams)do for _,id in ipairs(team.members)do s:command(id,"pirates.accept",{accept=true})end end
 s:step();assert(m.status=="selecting" and m.deadline==now+45,"PvP must select heroes before boarding")
 assert(not m.started,"No boarding tickets before hero lock")
 return s,m
end
local function pick(s,m,id,hero,lock)s:command(id,"pirates.hero",{matchId=m.id,heroId=hero,lock=lock or false})end
local s,m=matched(2)
pick(s,m,1,"captain-veyr");refuses(function()pick(s,m,2,"captain-veyr")end)
pick(s,m,6,"captain-veyr",true)
refuses(function()pick(s,m,6,"rask")end)
refuses(function()pick(s,m,1,"constructor")end)
refuses(function()s:command(1,"pirates.hero",{matchId="stale",heroId="rask",lock=true})end)
pick(s,m,1,"brakka",true);pick(s,m,2,"nix",true);pick(s,m,7,"sile",true)
s:step();assert(m.status=="boarding" and starts==1)
refuses(function()pick(s,m,1,"rask")end);s:step();assert(starts==1)
local timed,tm=matched(5);pick(timed,tm,1,"sile")
now=now+45;timed:step();assert(tm.status=="boarding" and tm.heroes["1"]=="sile")
for _,team in ipairs(tm.teams)do local seen={};for _,id in ipairs(team.members)do
 local hero=tm.heroes[tostring(id)]
 assert(hero and (hero=="adventurer" or not seen[hero]))
 seen[hero]=true
 assert(tm.locked[tostring(id)])
end end
local leaving,lm=matched(1);leaving:leave(1)
assert(not leaving:group(1) and not leaving.matches[lm.id]);assert(leaving:group(6).status=="queued")
print("Pirates selection: timers, uniqueness, mirrors, stale requests, locks, departure and exactly-once start passed")
