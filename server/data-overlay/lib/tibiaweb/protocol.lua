-- tibiaweb.protocol: the client<->server extended-opcode protocol, v1 (docs/PROTOCOL_EXT.md). Pure.
--
--   encode(type, d, rid?)      server -> client envelope { v = 1, t = type, d = d, rid = rid? } as JSON
--   frames(payload, size?)     split for sendExtendedOpcode using OTClient's extended-JSON convention:
--                              one raw frame if it fits, else "S"..chunk, "P"..chunk, ..., "E"..chunk
--   joinFrames(frames)         the inverse (what OTClient's ProtocolGame:onExtendedOpcode does)
--   decodeClient(buffer)       validate one client frame -> true, msg | false, code, message (never throws)
--   rateLimiter(cfg?)          per-player token buckets with an injected clock
-- Glue (scripts/tibiaweb/lobby.lua) still checks whether the player may act (leader, state, membership).
local json = require("tibiaweb.json")

local M = {}

M.VERSION = 1
M.OPCODE = 50              -- extended opcode id (0x32)
M.CHUNK_SIZE = 8000        -- server -> client payload bytes per frame
M.MAX_CLIENT_FRAME = 2048  -- client -> server frames are single and small

-- Field kinds: id (integer >= 1), int (min/max), bool, taskId (lowercase identifier), text (printable, max),
-- charName (a character name to look up).
M.CLIENT = {
  ["board.open"] = {},
  ["listing.create"] = {
    taskId = { kind = "taskId" },
    minLevel = { kind = "int", min = 1, max = 1000, optional = true },
    note = { kind = "text", max = 60, optional = true },
    -- P10: the difficulty tier the leader picks (tibiaweb.tiers; default normal)
    tier = { kind = "enum", values = { normal = true, hard = true, nightmare = true }, optional = true },
  },
  -- P10: fastest clears of one bucket (tibiaweb.leaderboard; a lobby read)
  ["leaderboard.get"] = {
    taskId = { kind = "taskId" },
    tier = { kind = "enum", values = { normal = true, hard = true, nightmare = true } },
    scope = { kind = "enum", values = { weekly = true, alltime = true } },
    size = { kind = "enum", values = { solo = true, ["2-3"] = true, ["4-6"] = true } },
  },
  -- 0.16.1: player highscores (tibiaweb.highscores; a lobby read)
  ["highscores.get"] = {
    category = { kind = "enum", values = { level = true, magic = true, fist = true, club = true, sword = true,
      axe = true, distance = true, shielding = true, fishing = true } },
    page = { kind = "int", min = 1, max = 4, optional = true },
  },
  ["listing.join"] = { listingId = { kind = "id" } },
  ["listing.leave"] = {},
  ["listing.kick"] = { playerId = { kind = "id" } },
  ["ready.start"] = {},
  ["ready.answer"] = { ready = { kind = "bool" } },
  ["run.abandon"] = {},
  ["run.giveup"] = {},          -- user U6: individual give-up
  ["run.sync"] = {},            -- the tracker state again (after a reconnect; bug 2026-10-21)
  -- watching another party's run (GAME_DESIGN §6.2): the runId is only looked up, never trusted
  ["watch.start"] = { runId = { kind = "id" } },
  ["watch.stop"] = {},
  ["watch.next"] = {},
  -- the web client's round-trip probe for the classic "Show ping" label (TFS 8.60 has no client ping)
  ["ping"] = {},
  -- P9 lobby (PROTOCOL_EXT §10, user U14). Reads use the read bucket (M.READS); writes that move gold or items
  -- carry a client opId, so a retry never applies twice.
  ["lobby.state"] = {},
  ["lobby.heartbeat"] = {},
  ["wallet.get"] = {},
  ["wardrobe.get"] = {},
  ["wardrobe.set"] = {
    looktype = { kind = "int", min = 1, max = 1023 },
    head = { kind = "int", min = 0, max = 132 }, body = { kind = "int", min = 0, max = 132 },
    legs = { kind = "int", min = 0, max = 132 }, feet = { kind = "int", min = 0, max = 132 },
    addons = { kind = "int", min = 0, max = 3 },
  },
  ["shop.catalog"] = {},
  ["shop.buy"] = { opId = { kind = "opId" }, sku = { kind = "sku" },
    count = { kind = "int", min = 1, max = 100, optional = true } },
  ["shop.sell"] = { opId = { kind = "opId" }, sku = { kind = "sku" },
    count = { kind = "int", min = 1, max = 100, optional = true } },
  ["inventory.get"] = {},
  ["inventory.move"] = { from = { kind = "ref", item = true }, to = { kind = "ref" },
    count = { kind = "int", min = 1, max = 100, optional = true } },
  ["profile.get"] = {},
  ["results.get"] = { runId = { kind = "id" } },
  ["results.seen"] = { runId = { kind = "id" } },
  -- the social rail: online players and the VIP list (friends); friend edits go through player:addVip / removeVip
  -- (server patch 0012) and are answered by a fresh social.state
  ["social.get"] = {},
  ["social.friendAdd"] = { name = { kind = "charName" } },
  ["social.friendRemove"] = { playerId = { kind = "id" } },
}

-- Lobby reads (TECH §9): their own bucket (burst 10, 2/s) instead of the global one, so a lobby that opens several
-- screens at once never starves the actions.
M.READS = {
  ["lobby.state"] = true, ["wallet.get"] = true, ["wardrobe.get"] = true, ["shop.catalog"] = true,
  ["inventory.get"] = true, ["profile.get"] = true, ["results.get"] = true, ["social.get"] = true,
  ["leaderboard.get"] = true, -- P10
  ["highscores.get"] = true, -- 0.16.1
}

-- Messages that reset the TFS idle timer (lobby players never walk, TECH §3): lobby.* and the lobby reads only, and
-- the glue does it only while the player is in the lobby (security P9-08: not inside a run, not by pinging).
function M.resetsIdle(t)
  return M.READS[t] == true or t:sub(1, 6) == "lobby."
end

-- Per-type buckets shared by several types (security P9-03: buy and sell together, every order costs a save).
M.BUCKET = { ["shop.buy"] = "shop.order", ["shop.sell"] = "shop.order",
  ["social.friendAdd"] = "social.friend", ["social.friendRemove"] = "social.friend" }

-- Requests that are useless without a rid (their only effect is the rid-tagged reply).
M.RID_REQUIRED = { ["ping"] = true }

M.SERVER = {
  ["board.state"] = true, ["listing.update"] = true, ["ready.prompt"] = true, ["queue.position"] = true,
  ["run.start"] = true, ["run.objectives"] = true, ["run.member"] = true, ["run.end"] = true, ["error"] = true,
  ["test.result"] = true, ["run.vote"] = true, ["ack"] = true, ["run.results"] = true,
  ["watch.state"] = true, ["pong"] = true,
  -- P9 lobby
  ["lobby.state"] = true, ["wallet.state"] = true, ["wardrobe.state"] = true, ["shop.catalog"] = true,
  ["shop.receipt"] = true, ["inventory.state"] = true, ["profile.state"] = true, ["results.entry"] = true,
  ["social.state"] = true,
  ["leaderboard.state"] = true, ["run.pb"] = true, -- P10
  ["highscores.state"] = true, -- 0.16.1
}

-- Test hooks (PROTOCOL_EXT.md §9): accepted only when decodeClient is called with { testHooks = true }.
M.TEST_EVENT_TYPES = { open = true, use = true, take = true, kill = true, enter = true, deliver = true, step = true }
M.TEST = {
  ["test.dump"] = {},
  ["test.goto"] = {
    target = { kind = "enum", values = { start = true, objective = true, lobby = true, pos = true } },
    n = { kind = "id", optional = true },
    pos = { kind = "pos", optional = true },
  },
  ["test.use"] = { n = { kind = "id" } },
  ["test.kill"] = { monster = { kind = "text", max = 32 }, count = { kind = "int", min = 1, max = 100 } },
  ["test.event"] = { event = { kind = "event" } },
  ["test.fate"] = {
    fate = { kind = "enum", values = { fallen = true, disconnected = true } },
    playerId = { kind = "id", optional = true },
    reason = { kind = "enum", values = { death = true, disconnect = true, left = true }, optional = true },
  },
  ["test.ff"] = { seconds = { kind = "int", min = 1, max = 86400 } },
  ["test.resolve"] = {},
  ["test.hurt"] = { amount = { kind = "int", min = 1, max = 100000 } },
  -- BALANCE.md §8: { level?, skills? = {name = 10..150}, equip? = {slot = itemId}, items? = [{itemId, count?}] }
  ["test.setup"] = {
    level = { kind = "int", min = 1, max = 300, optional = true }, -- same cap as the `!tw-test setup` talkaction
    skills = { kind = "map", min = 10, max = 150, optional = true,
      keys = { fist = true, club = true, sword = true, axe = true, dist = true, shielding = true } },
    equip = { kind = "map", keys = { head = true, necklace = true, armor = true, legs = true, feet = true, left = true,
      right = true },
      min = 0, max = 65535, optional = true }, -- 0 empties the slot; an unknown id is reported as not equipped
    items = { kind = "items", max = 20, optional = true },
    -- hotfix 0.11.1: remove the backpack (with its contents) first, to test the free bag and empty-slot delivery
    noBackpack = { kind = "bool", optional = true },
  },
  ["test.reward"] = { itemId = { kind = "int", min = 100, max = 65535 },
    count = { kind = "int", min = 1, max = 100 }, raw = { kind = "bool", optional = true } },
  ["test.give"] = { itemId = { kind = "int", min = 100, max = 65535 },
    count = { kind = "int", min = 1, max = 100, optional = true } },
  -- user U6: spawn the task's rare creature(s) now (force skips the roll; index = 1-based rareSpawns entry)
  ["test.rare"] = { force = { kind = "bool", optional = true }, index = { kind = "id", optional = true } },
  -- user U6: bring every pending respawn of the caller's run forward
  ["test.respawn"] = { seconds = { kind = "int", min = 1, max = 3600 } },
  -- put the caller in fight (the in-fight condition, seconds) or out of it (0): the give-up-in-fight e2e (U13)
  ["test.fight"] = { seconds = { kind = "int", min = 0, max = 600 } },
  -- P10: the caller's running Nightmare run drops its cosmetic with this chance (percent) at the settlement
  ["test.cosmetic"] = { percent = { kind = "int", min = 0, max = 100 } },
  -- U36: the caller's task cooldowns: clear them, or fast-forward them by `seconds` (taskId absent = every task)
  ["test.cooldown"] = { action = { kind = "enum", values = { clear = true, ff = true } },
    seconds = { kind = "int", min = 1, max = 2592000, optional = true },
    taskId = { kind = "text", max = 32, optional = true } },
}

M.ENVELOPE_KEYS = { v = true, t = true, d = true, rid = true }

function M.encode(t, d, rid)
  if not M.SERVER[t] then error(("protocol: unknown server message type '%s'"):format(tostring(t)), 2) end
  return json.encode({ v = M.VERSION, t = t, d = d or {}, rid = rid })
end

function M.frames(payload, size)
  size = size or M.CHUNK_SIZE
  if #payload <= size then return { payload } end
  local parts = {}
  for i = 1, #payload, size do parts[#parts + 1] = payload:sub(i, i + size - 1) end
  local out = { "S" .. parts[1] }
  for i = 2, #parts - 1 do out[#out + 1] = "P" .. parts[i] end
  out[#out + 1] = "E" .. parts[#parts]
  return out
end

function M.joinFrames(frames)
  if #frames == 1 then return frames[1] end
  local buf = {}
  for i, f in ipairs(frames) do buf[i] = f:sub(2) end
  return table.concat(buf)
end

local CONTROL = "[%z\1-\31\127]"

local function isPos(v)
  if type(v) ~= "table" then return false end
  for key in pairs(v) do
    if key ~= "x" and key ~= "y" and key ~= "z" then return false end
  end
  return math.type(v.x) == "integer" and math.type(v.y) == "integer" and math.type(v.z) == "integer"
    and v.x >= 0 and v.x <= 65535 and v.y >= 0 and v.y <= 65535 and v.z >= 0 and v.z <= 15
end

local function isEvent(v)
  if type(v) ~= "table" or type(v.type) ~= "string" or not M.TEST_EVENT_TYPES[v.type] then return false end
  local n = 0
  for key, x in pairs(v) do
    n = n + 1
    if type(key) ~= "string" or #key > 16 or n > 8 then return false end
    if key == "pos" then
      if not isPos(x) then return false end
    elseif not ((type(x) == "string" and #x <= 64 and not x:find(CONTROL))
        or math.type(x) == "integer" or type(x) == "boolean") then
      return false
    end
  end
  return true
end

-- An inventory address (PROTOCOL_EXT §10.5): { where = "slot", slot = 1..10 } or
-- { where = "backpack"|"stash", path = [1-based indexes, at most 8] }. `itemId` (the item expected there) is required
-- for a move's source, so a stale client view can't move the wrong item.
local REF_WHERE = { slot = true, backpack = true, stash = true }
local function isRef(v, needItem)
  if type(v) ~= "table" or not REF_WHERE[v.where] then return false end
  for key in pairs(v) do
    if key ~= "where" and key ~= "slot" and key ~= "path" and key ~= "itemId" then return false end
  end
  if v.itemId ~= nil and not (math.type(v.itemId) == "integer" and v.itemId >= 100 and v.itemId <= 65535) then
    return false
  end
  if needItem and v.itemId == nil then return false end
  if v.where == "slot" then
    return v.path == nil and math.type(v.slot) == "integer" and v.slot >= 1 and v.slot <= 10
  end
  if v.slot ~= nil or type(v.path) ~= "table" then return false end
  local n = 0
  for _ in pairs(v.path) do n = n + 1 end
  if n ~= #v.path or n > 8 then return false end
  for _, i in ipairs(v.path) do
    if math.type(i) ~= "integer" or i < 1 or i > 1000 then return false end
  end
  return true
end

local function checkField(spec, v)
  local k = spec.kind
  if k == "ref" then
    return isRef(v, spec.item)
  elseif k == "opId" then
    -- client-chosen idempotency key: 1..64 of [A-Za-z0-9_-]
    return type(v) == "string" and #v >= 1 and #v <= 64 and v:match("^[A-Za-z0-9_-]+$") ~= nil
  elseif k == "sku" then
    return type(v) == "string" and #v <= 48 and v:match("^[a-z0-9][a-z0-9_.-]*$") ~= nil
  elseif k == "enum" then
    return type(v) == "string" and spec.values[v] == true
  elseif k == "pos" then
    return isPos(v)
  elseif k == "event" then
    return isEvent(v)
  elseif k == "idlist" then
    -- C3: [ id >= 1 ], 0..max distinct-or-not entries (the rules check duplicates)
    if type(v) ~= "table" then return false end
    local n = 0
    for _ in pairs(v) do n = n + 1 end
    if n ~= #v or n > spec.max then return false end
    for _, x in ipairs(v) do
      if math.type(x) ~= "integer" or x < 1 then return false end
    end
    return true
  elseif k == "map" then
    -- { allowedKey = integer in [min, max] }, at least one key
    if type(v) ~= "table" or next(v) == nil then return false end
    for key, x in pairs(v) do
      if not spec.keys[key] or math.type(x) ~= "integer" or x < spec.min or x > spec.max then return false end
    end
    return true
  elseif k == "items" then
    -- [ { itemId = 100..65535, count? = 1..100 } ], 1..max entries
    if type(v) ~= "table" or #v == 0 or #v > spec.max then return false end
    local n = 0
    for _ in pairs(v) do n = n + 1 end
    if n ~= #v then return false end
    for _, it in ipairs(v) do
      if type(it) ~= "table" then return false end
      for key in pairs(it) do
        if key ~= "itemId" and key ~= "count" then return false end
      end
      if math.type(it.itemId) ~= "integer" or it.itemId < 100 or it.itemId > 65535 then return false end
      if it.count ~= nil and (math.type(it.count) ~= "integer" or it.count < 1 or it.count > 100) then return false end
    end
    return true
  elseif k == "id" then
    return math.type(v) == "integer" and v >= 1 and v <= 2147483647
  elseif k == "int" then
    return math.type(v) == "integer" and v >= spec.min and v <= spec.max
  elseif k == "bool" then
    return type(v) == "boolean"
  elseif k == "taskId" then
    return type(v) == "string" and #v <= 32 and v:match("^[a-z][a-z0-9_]*$") ~= nil
  elseif k == "charName" then
    -- a character name to look up: 1..25 bytes (TFS PLAYER_NAME_LENGTH), a letter first, then letters, spaces,
    -- apostrophes and hyphens (account service rules, plus older names). Case doesn't matter to the lookup.
    return type(v) == "string" and #v <= 25 and v:match("^%a[%a '%-]*$") ~= nil
  elseif k == "guildName" then
    -- a guild or rank name (wave B): letters and spaces, 3..29 bytes by default (spec.min / spec.max: a search 0..29,
    -- "" browses; a rank name 2..20). The full name rules are the
    -- glue's (tibiaweb.guild.checkName), so the player gets a worded refusal instead of bad_field.
    return type(v) == "string" and #v >= (spec.min or 3) and #v <= (spec.max or 29)
      and (v == "" or v:match("^[A-Za-z ]+$") ~= nil)
  elseif k == "blessing" then
    -- a blessing id 1..5 or "all" (wave B temple.bless)
    return v == "all" or (math.type(v) == "integer" and v >= 1 and v <= 5)
  elseif k == "words" then
    -- spell words (wave B conjure.cast): lowercase words separated by single spaces, 1..32 bytes
    return type(v) == "string" and #v <= 32 and v:match("^[a-z][a-z ]*$") ~= nil and not v:find("  ", 1, true)
      and v:sub(-1) ~= " "
  elseif k == "plan" then
    -- Arena Duel (§18): [ { uid, target? = "fighter" | an enemy token id, discard? = ids, recover? = ids } ], 0..max.
    -- Only the shape: the engine (tibiaweb.cardgame.match.validatePlan) decides what is legal.
    if type(v) ~= "table" then return false end
    local n = 0
    for _ in pairs(v) do n = n + 1 end
    if n ~= #v or n > spec.max then return false end
    for _, e in ipairs(v) do
      if type(e) ~= "table" then return false end
      for key in pairs(e) do
        if key ~= "uid" and key ~= "target" and key ~= "discard" and key ~= "recover" then return false end
      end
      if math.type(e.uid) ~= "integer" or e.uid < 1 or e.uid > 99999 then return false end
      local tg = e.target
      if tg ~= nil and tg ~= "fighter" and not (math.type(tg) == "integer" and tg >= 1 and tg <= 99999) then
        return false
      end
      for _, key in ipairs({ "discard", "recover" }) do
        if e[key] ~= nil and not checkField({ kind = "idlist", max = 10 }, e[key]) then return false end
      end
    end
    return true
  elseif k == "skulist" then
    -- [ sku ], 0..max (a deck's card ids; duplicates are copies)
    if type(v) ~= "table" then return false end
    local n = 0
    for _ in pairs(v) do n = n + 1 end
    if n ~= #v or n > spec.max then return false end
    for _, x in ipairs(v) do
      if not checkField({ kind = "sku" }, x) then return false end
    end
    return true
  elseif k == "text" then
    -- printable bytes only (no control characters); UTF-8 multibyte sequences are allowed
    return type(v) == "string" and #v <= spec.max and not v:find("[%z\1-\31\127]")
  end
  return false
end

-- Returns true, { t, d, rid } or false, code, message, rid. Never raises. The rid of a rejected request comes back
-- (once the envelope's rid itself is valid) so the error reply can echo it (PROTOCOL_EXT §2: exactly one reply).
function M.decodeClient(buf, opts)
  if type(buf) ~= "string" then return false, "bad_json", "frame must be a string" end
  if #buf > M.MAX_CLIENT_FRAME then return false, "too_large", "client frames are limited to 2048 bytes" end
  local first = buf:sub(1, 1)
  if first == "S" or first == "P" or first == "E" then
    return false, "too_large", "chunked client frames are not accepted"
  end
  local ok, msg = pcall(json.decode, buf)
  if not ok then return false, "bad_json", "invalid JSON" end
  if type(msg) ~= "table" or msg[1] ~= nil then return false, "bad_envelope", "envelope must be an object" end
  for k in pairs(msg) do
    if not M.ENVELOPE_KEYS[k] then return false, "bad_envelope", ("unknown envelope key '%s'"):format(tostring(k)) end
  end
  if msg.v ~= M.VERSION then return false, "version", "unsupported protocol version" end
  if type(msg.t) ~= "string" then return false, "bad_envelope", "missing message type" end
  if msg.rid ~= nil and not (math.type(msg.rid) == "integer" and msg.rid >= 0 and msg.rid <= 2147483647) then
    return false, "bad_envelope", "rid must be an integer 0..2^31-1"
  end
  local rid = msg.rid
  local schema = M.CLIENT[msg.t] or (opts and opts.testHooks and M.TEST[msg.t]) or nil
  if not schema then return false, "unknown_type", "unknown message type", rid end
  if rid == nil and M.RID_REQUIRED[msg.t] then return false, "bad_envelope", msg.t .. " needs a rid" end
  local d = msg.d
  if d == nil then d = {} end
  if type(d) ~= "table" then return false, "bad_envelope", "d must be an object", rid end
  for k in pairs(d) do
    if type(k) ~= "string" or not schema[k] then
      return false, "bad_field", ("unknown field '%s'"):format(tostring(k)), rid
    end
  end
  for name, spec in pairs(schema) do
    local v = d[name]
    if v == nil then
      if not spec.optional then return false, "bad_field", ("missing field '%s'"):format(name), rid end
    elseif not checkField(spec, v) then
      return false, "bad_field", ("invalid field '%s'"):format(name), rid
    end
  end
  return true, { t = msg.t, d = d, rid = msg.rid }
end

-- The reply frame for a decoded, rate-checked request the protocol layer answers itself (no game state), or nil
-- for requests that go to the manager. Only `ping` -> `pong` (same rid, empty payload), sent at once by the glue.
function M.immediateReply(msg)
  if msg.t == "ping" then return M.encode("pong", {}, msg.rid) end
  return nil
end

-- P10 gameplay A (PROTOCOL_EXT §13, GAME_DESIGN §12): the tutorial and the new objective types' test events.
M.TUTORIAL_SIGNALS = { tracker = true, giveup_hint = true, look = true }
do
  M.CLIENT["tutorial.start"] = {}
  M.CLIENT["tutorial.dismiss"] = {}
  M.CLIENT["tutorial.ack"] = { signal = { kind = "enum", values = M.TUTORIAL_SIGNALS } }
  M.SERVER["tutorial.step"] = true
  for _, t in ipairs({ "collect", "equip", "signal" }) do M.TEST_EVENT_TYPES[t] = true end
  -- test.objx: run the objective timers now (waves, survive, active bosses) instead of waiting for the 1 s tick
  M.TEST["test.objx"] = { action = { kind = "enum", values = { tick = true } } }
end

M.DEFAULT_LIMITS = {
  global = { rate = 10, burst = 20 },               -- any message
  errors = { rate = 1, burst = 5 },                 -- protocol error replies (security review L3)
  perType = {
    ["board.open"] = { rate = 1, burst = 3 },
    ["listing.create"] = { rate = 1 / 5, burst = 1 },
    ["listing.join"] = { rate = 1, burst = 3 },
    ["listing.kick"] = { rate = 1, burst = 3 },
    ["ready.start"] = { rate = 1 / 3, burst = 1 },
    ["ready.answer"] = { rate = 2, burst = 4 },
    ["listing.leave"] = { rate = 1, burst = 3 },   -- security P5-12: join/leave cycling amplifies broadcasts
    ["run.abandon"] = { rate = 1, burst = 2 },
    ["run.giveup"] = { rate = 1, burst = 2 },
    ["watch.start"] = { rate = 1, burst = 3 },
    ["watch.stop"] = { rate = 1, burst = 3 },
    ["watch.next"] = { rate = 2, burst = 4 },
    ["ping"] = { rate = 2, burst = 4 },             -- the client pings once a second
    ["run.sync"] = { rate = 1, burst = 3 },         -- once per game entry
    -- P9 lobby writes (the reads, M.READS, share the `reads` bucket instead of the global one)
    ["lobby.heartbeat"] = { rate = 1, burst = 2 },
    ["wardrobe.set"] = { rate = 2, burst = 4 },
    ["shop.order"] = { rate = 1, burst = 2 },     -- shop.buy + shop.sell (M.BUCKET)
    ["inventory.move"] = { rate = 4, burst = 8 },  -- drag and drop
    ["results.seen"] = { rate = 2, burst = 4 },
    ["social.friend"] = { rate = 1, burst = 3 },  -- social.friendAdd + social.friendRemove (M.BUCKET): a DB write each
    ["tutorial.start"] = { rate = 1 / 5, burst = 1 }, -- P10: creates a solo run (listing + ready check)
    ["tutorial.dismiss"] = { rate = 1, burst = 2 },
    ["tutorial.ack"] = { rate = 2, burst = 4 },
  },
  reads = { rate = 2, burst = 10 },                 -- M.READS (TECH §9)
}

-- P10 progression (PROTOCOL_EXT §12, gameplay C): bestiary, achievements, cosmetics, season track. The reads share the
-- lobby read bucket; equip and claim are small DB writes with their own buckets.
do
  for _, t in ipairs({ "bestiary.get", "achievements.get", "cosmetics.get", "season.get" }) do
    M.CLIENT[t] = {}
    M.READS[t] = true
  end
  M.CLIENT["cosmetics.equip"] = {
    type = { kind = "enum", values = { dye = true, pedestal = true, banner = true, title = true, frame = true,
      cardback = true, binder = true } }, -- cards C2: set rewards
    id = { kind = "sku", optional = true }, -- absent = unequip the slot
  }
  M.CLIENT["season.claim"] = { level = { kind = "int", min = 1, max = 100 } }
  for _, t in ipairs({ "bestiary.state", "bestiary.unlocked", "achievements.state", "achievement.unlocked",
    "cosmetics.state", "cosmetic.granted", "season.state", "season.progress" }) do
    M.SERVER[t] = true
  end
  M.DEFAULT_LIMITS.perType["cosmetics.equip"] = { rate = 2, burst = 4 }
  M.DEFAULT_LIMITS.perType["season.claim"] = { rate = 1, burst = 3 }
end

-- The Outfitter (DECISIONS L19, PROTOCOL_EXT §14, gameplay D): addons.get is a lobby read; addons.unlock is an
-- idempotent lobby write (opId, the shop ledger) in the shop order bucket (every unlock costs a coalesced save).
-- test.kill { real = true } spawns and kills real monsters next to the caller, so their corpses get products.
do
  M.CLIENT["addons.get"] = {}
  M.READS["addons.get"] = true
  M.CLIENT["addons.unlock"] = { opId = { kind = "opId" }, outfit = { kind = "taskId" },
    addon = { kind = "int", min = 1, max = 2 } }
  M.BUCKET["addons.unlock"] = "shop.order"
  M.SERVER["addons.state"] = true
  M.SERVER["addons.receipt"] = true
  M.TEST["test.kill"].real = { kind = "bool", optional = true }
  -- the corpses on one tile of the caller's run (TFS removes a 0-hp creature, and drops its corpse, on its next
  -- creature check, so test.kill real returns the spots and the test reads the corpses a moment later)
  M.TEST["test.corpse"] = { pos = { kind = "pos" } }
end

-- Wave B vocations (PROTOCOL_EXT §15, GAME_DESIGN §15, DECISIONS L31; glue tibiaweb.glue.vocation). The Oracle,
-- promotion and blessings move gold or items, so they carry an opId (the shop ledger, §10.4) and share the shop order
-- bucket (each costs a coalesced save). conjure.cast is lobby spell casting: no opId (like saying the words), its own
-- bucket (the 8.60 conjure cooldown is 2 s).
do
  for _, t in ipairs({ "voc.get", "voc.spells", "temple.get", "conjure.get" }) do
    M.CLIENT[t] = {}
    M.READS[t] = true
  end
  -- voc.spells may preview another vocation's book (the Oracle's "first spells", read-only)
  M.CLIENT["voc.spells"] = {
    vocation = { kind = "enum", optional = true,
      values = { knight = true, paladin = true, sorcerer = true, druid = true } },
    promoted = { kind = "bool", optional = true },
  }
  M.CLIENT["voc.choose"] = { opId = { kind = "opId" },
    vocation = { kind = "enum", values = { knight = true, paladin = true, sorcerer = true, druid = true } },
    weapon = { kind = "enum", values = { sword = true, club = true, axe = true }, optional = true } }
  M.CLIENT["voc.promote"] = { opId = { kind = "opId" } }
  -- the Temple (designer DESIGN §13.10): one blessing (1..5) or "all" the missing ones in one order
  M.CLIENT["temple.bless"] = { opId = { kind = "opId" }, id = { kind = "blessing" } }
  -- the rune bench batch (DECISIONS L33 #7, #9): up to count runes at once, optionally drinking the player's own mana
  -- potions between them; opId (optional) makes a retried batch replay instead of casting again
  M.CLIENT["conjure.cast"] = { spell = { kind = "words" },
    count = { kind = "int", min = 1, max = 100, optional = true },
    potions = { kind = "bool", optional = true }, opId = { kind = "opId", optional = true } }
  M.BUCKET["voc.choose"], M.BUCKET["voc.promote"], M.BUCKET["temple.bless"] = "shop.order", "shop.order",
    "shop.order"
  M.DEFAULT_LIMITS.perType["conjure.cast"] = { rate = 1, burst = 2 }
  for _, t in ipairs({ "voc.state", "voc.receipt", "voc.spells", "temple.state", "temple.receipt",
    "conjure.state", "conjure.result" }) do
    M.SERVER[t] = true
  end
  local setup = M.TEST["test.setup"]
  setup.vocation = { kind = "enum", optional = true,
    values = { none = true, knight = true, paladin = true, sorcerer = true, druid = true } }
  setup.promoted = { kind = "bool", optional = true }
  setup.soul = { kind = "int", min = 0, max = 200, optional = true }
end

-- Wave B guilds (PROTOCOL_EXT §16, GAME_DESIGN §16; glue tibiaweb.glue.guild). The client never names its own guild
-- or rank: the server reads both from guild_membership. Founding moves gold, so it carries an opId (§10.4).
do
  local text = function(max) return { kind = "text", max = max } end
  local guildName = { kind = "guildName" }
  for _, t in ipairs({ "guild.get", "guild.board", "guild.goal" }) do
    M.CLIENT[t] = {}
    M.READS[t] = true
  end
  M.CLIENT["guild.search"] = { name = { kind = "guildName", min = 0 } } -- "" = browse
  M.READS["guild.search"] = true
  M.CLIENT["guild.create"] = { opId = { kind = "opId" }, name = guildName }
  M.CLIENT["guild.invite"] = { name = { kind = "charName" } }
  M.CLIENT["guild.accept"] = { guildId = { kind = "id" } }
  M.CLIENT["guild.decline"] = { guildId = { kind = "id" } }
  M.CLIENT["guild.leave"] = {}
  M.CLIENT["guild.kick"] = { playerId = { kind = "id" } }
  M.CLIENT["guild.rank"] = { playerId = { kind = "id" },
    rank = { kind = "enum", values = { member = true, vice = true, leader = true } } }
  M.CLIENT["guild.motd"] = { text = text(200) }
  M.CLIENT["guild.disband"] = { confirm = text(29) }
  M.CLIENT["guild.rankName"] = { rank = { kind = "enum", values = { member = true, vice = true, leader = true } },
    name = { kind = "guildName", min = 2, max = 20 } }
  M.BUCKET["guild.rankName"] = "guild.member"
  for _, t in ipairs({ "guild.state", "guild.receipt", "guild.results", "guild.ranking", "guild.goalState",
    "guild.invited", "guild.member", "guild.progress", "guild.completed" }) do
    M.SERVER[t] = true
  end
  M.BUCKET["guild.accept"], M.BUCKET["guild.decline"] = "guild.invite", "guild.invite"
  M.BUCKET["guild.kick"], M.BUCKET["guild.rank"], M.BUCKET["guild.leave"] = "guild.member", "guild.member",
    "guild.member"
  M.DEFAULT_LIMITS.perType["guild.create"] = { rate = 1 / 10, burst = 1 }  -- a forced save each
  M.DEFAULT_LIMITS.perType["guild.invite"] = { rate = 1, burst = 3 }        -- + accept / decline
  M.DEFAULT_LIMITS.perType["guild.member"] = { rate = 1, burst = 3 }        -- kick / rank / leave
  M.DEFAULT_LIMITS.perType["guild.motd"] = { rate = 1 / 5, burst = 2 }
  M.DEFAULT_LIMITS.perType["guild.disband"] = { rate = 1 / 10, burst = 1 }
  -- e2e: the caller's guild goal target this week (in memory, dev only)
  M.TEST["test.guildgoal"] = { target = { kind = "int", min = 1, max = 100000 } }
  -- wave B B6 raids: kill the caller's run creatures around the caller through TFS combat (the raid's own demons)
  M.TEST["test.slay"] = { monster = { kind = "text", max = 32, optional = true },
    radius = { kind = "int", min = 1, max = 15, optional = true } }
  -- B6a follow-up: test.use through the raid glue (force skips it); a fast test character for real-walk e2e (TFS
  -- PLAYER_MAX_SPEED 1500; 0 = base speed). test.speed also works in a run, test.setup doesn't.
  M.TEST["test.use"].force = { kind = "bool", optional = true }
  M.TEST["test.setup"].speed = { kind = "int", min = 0, max = 1500, optional = true }
  M.TEST["test.speed"] = { value = { kind = "int", min = 0, max = 1500 } }
end

-- Cards C1 (PROTOCOL_EXT §17, GAME_DESIGN §17): the collection read and the pushes. cards.get shares the lobby read
-- bucket; catalog = true adds the slim catalogue (ids, names, sets, rarities) for a client without the static file.
do
  M.CLIENT["cards.get"] = { catalog = { kind = "bool", optional = true } }
  M.READS["cards.get"] = true
  for _, t in ipairs({ "cards.state", "card.granted", "card.found" }) do M.SERVER[t] = true end
  -- L85 the Starter Booster (§17.7): its progress (both card game tutorials); the grant itself is a card.granted
  M.CLIENT["starter.get"] = {}
  M.READS["starter.get"] = true
  M.SERVER["starter.state"] = true
  -- dev hooks: force every eligible kill of the caller's run to roll at `percent`; mint a bound test copy of a card;
  -- replay the run-end delivery of one of the caller's runs (it must change nothing)
  M.TEST["test.cardroll"] = { percent = { kind = "int", min = 0, max = 100 } }
  M.TEST["test.card"] = { id = { kind = "sku" },
    finish = { kind = "enum", values = { standard = true, foil = true, nightmare = true }, optional = true } }
  M.TEST["test.carddeliver"] = { runId = { kind = "id" } }
  -- C2 (§17.4): card orders are shop-ledger operations with a client opId (one bucket: each may force a save);
  -- the client names a card, a finish, a pack or a set, never a price, a copy or a rarity
  M.CLIENT["cards.upgrade"] = { opId = { kind = "opId" }, cardId = { kind = "sku" } }
  M.CLIENT["cards.star"] = { opId = { kind = "opId" }, cardId = { kind = "sku" } }
  M.CLIENT["cards.finish"] = { opId = { kind = "opId" }, cardId = { kind = "sku" },
    finish = { kind = "enum", values = { foil = true, nightmare = true } } }
  M.CLIENT["cards.buyPack"] = { opId = { kind = "opId" }, packId = { kind = "taskId" } }
  M.CLIENT["cards.openPack"] = { opId = { kind = "opId" } }
  M.CLIENT["cards.claimSet"] = { opId = { kind = "opId" }, setId = { kind = "taskId" } }
  for _, t in ipairs({ "cards.upgrade", "cards.star", "cards.finish", "cards.buyPack" }) do
    M.BUCKET[t] = "card.order"
  end
  M.DEFAULT_LIMITS.perType["card.order"] = { rate = 1, burst = 2 }
  M.DEFAULT_LIMITS.perType["cards.claimSet"] = { rate = 1 / 2, burst = 2 }
  M.DEFAULT_LIMITS.perType["cards.openPack"] = { rate = 2, burst = 4 }
  M.SERVER["cards.receipt"] = true
  M.SERVER["cards.pack"] = true
end

-- C3 (§17.5, §17.6): the market and direct trades. The client names a listing, a card, a finish, a price it asks
-- for (checked against the floors and ceilings), copy ids it offers and gold; never an owner, a rarity or a tax.
do
  local RARITY = { common = true, uncommon = true, rare = true, epic = true, legendary = true }
  local FINISH = { standard = true, foil = true, nightmare = true }
  M.CLIENT["market.list"] = { opId = { kind = "opId" }, cardId = { kind = "sku" },
    finish = { kind = "enum", values = FINISH }, price = { kind = "int", min = 1, max = 2000000 } }
  M.CLIENT["market.cancel"] = { opId = { kind = "opId" }, listingId = { kind = "id" } }
  M.CLIENT["market.buy"] = { opId = { kind = "opId" }, listingId = { kind = "id" } }
  M.CLIENT["market.search"] = { cardId = { kind = "sku", optional = true },
    rarity = { kind = "enum", values = RARITY, optional = true }, region = { kind = "taskId", optional = true },
    family = { kind = "text", max = 32, optional = true }, finish = { kind = "enum", values = FINISH, optional = true },
    sort = { kind = "enum", values = { price = true, newest = true, expiring = true }, optional = true },
    page = { kind = "int", min = 1, max = 500, optional = true } }
  M.CLIENT["market.mine"] = {}
  M.CLIENT["market.history"] = { cardId = { kind = "sku" } }
  M.CLIENT["trade.offer"] = { to = { kind = "id" } }
  M.CLIENT["trade.set"] = { tradeId = { kind = "id" }, cards = { kind = "idlist", max = 8 },
    gold = { kind = "int", min = 0, max = 2000000 } }
  M.CLIENT["trade.lock"] = { tradeId = { kind = "id" } }
  M.CLIENT["trade.accept"] = { tradeId = { kind = "id" } }
  M.CLIENT["trade.cancel"] = { tradeId = { kind = "id" } }
  -- L53 MKT-07: the target answers an invite (trade.offer only invites)
  M.CLIENT["trade.respond"] = { from = { kind = "id" }, accept = { kind = "bool" } }
  M.BUCKET["trade.respond"] = "trade.step"
  for _, t in ipairs({ "market.list", "market.cancel", "market.buy" }) do M.BUCKET[t] = "market.order" end
  for _, t in ipairs({ "market.search", "market.mine", "market.history" }) do M.BUCKET[t] = "market.read" end
  for _, t in ipairs({ "trade.set", "trade.lock", "trade.accept", "trade.cancel" }) do M.BUCKET[t] = "trade.step" end
  M.DEFAULT_LIMITS.perType["market.order"] = { rate = 1, burst = 3 }
  M.DEFAULT_LIMITS.perType["market.read"] = { rate = 2, burst = 5 }
  M.DEFAULT_LIMITS.perType["trade.offer"] = { rate = 1 / 3, burst = 2 }
  M.DEFAULT_LIMITS.perType["trade.step"] = { rate = 2, burst = 4 }
  for _, t in ipairs({ "market.receipt", "market.results", "market.mine", "market.history", "market.sold",
    "market.payouts", "trade.offered", "trade.state", "trade.done", "trade.invited", "trade.declined" }) do
    M.SERVER[t] = true
  end
  M.TEST["test.marketsweep"] = { ahead = { kind = "int", min = 0, max = 30 * 86400, optional = true } }
end

-- E1 (§19): the Item Market. The client names an item type, an offer, a count and a unit price (checked against the
-- price band and the stash); never an owner, a fee, a tax or a band. Orders carry an opId (the shop ledger).
do
  local CATEGORY = { weapons = true, armor = true, shields = true, helmets = true, legs = true, boots = true,
    amulets = true, rings = true, tools = true, products = true, other = true }
  local KIND = { gear = true, product = true, signature = true }
  local item = { kind = "int", min = 100, max = 65535 }
  local units = { kind = "int", min = 1, max = 1000 }
  local price = { kind = "int", min = 1, max = 10000000 }
  M.CLIENT["market.items.sell"] = { opId = { kind = "opId" }, itemId = item, count = units, unitPrice = price }
  M.CLIENT["market.items.bid"] = { opId = { kind = "opId" }, itemId = item, count = units, unitPrice = price }
  M.CLIENT["market.items.buy"] = { opId = { kind = "opId" }, offerId = { kind = "id" }, count = units }
  M.CLIENT["market.items.fill"] = { opId = { kind = "opId" }, offerId = { kind = "id" }, count = units }
  M.CLIENT["market.items.cancel"] = { opId = { kind = "opId" }, offerId = { kind = "id" } }
  M.CLIENT["market.items.search"] = { query = { kind = "text", max = 32, optional = true },
    category = { kind = "enum", values = CATEGORY, optional = true },
    kind = { kind = "enum", values = KIND, optional = true }, withOffers = { kind = "bool", optional = true },
    sort = { kind = "enum", values = { name = true, offers = true }, optional = true },
    page = { kind = "int", min = 1, max = 100, optional = true } }
  M.CLIENT["market.items.detail"] = { itemId = item }
  M.CLIENT["market.items.stash"] = {}
  M.CLIENT["market.items.mine"] = {}
  M.CLIENT["market.items.history"] = { page = { kind = "int", min = 1, max = 100, optional = true } }
  for _, t in ipairs({ "market.items.sell", "market.items.bid", "market.items.buy", "market.items.fill",
    "market.items.cancel" }) do
    M.BUCKET[t] = "itemmarket.order"
  end
  for _, t in ipairs({ "market.items.search", "market.items.detail", "market.items.stash", "market.items.mine",
    "market.items.history" }) do
    M.BUCKET[t] = "itemmarket.read"
  end
  M.DEFAULT_LIMITS.perType["itemmarket.order"] = { rate = 1, burst = 3 }
  M.DEFAULT_LIMITS.perType["itemmarket.read"] = { rate = 2, burst = 6 }
  for _, t in ipairs({ "market.items.results", "market.items.detail", "market.items.stash", "market.items.receipt",
    "market.items.mine", "market.items.history", "market.items.filled", "market.items.delivered",
    "market.items.expired" }) do
    M.SERVER[t] = true
  end
  -- test.give: stash = into the stash (not the backpack), owner = bound to the caller (a first-clear signature)
  M.TEST["test.give"].stash = { kind = "bool", optional = true }
  M.TEST["test.give"].owner = { kind = "bool", optional = true }
end

-- X3 (§18): the Arena Duel card game. The client names a match, a round and a plan of hand instance ids (uids);
-- the server decides everything else (rule 3). Practice and the tutorial at X3; ranked, gauntlet and friendly
-- challenges answer error { code = "not_available" } until X5 / X6.
do
  local WARD = { none = true, magma = true, glacier = true, lightning = true, terra = true }
  M.CLIENT["cb.queue"] = { kind = { kind = "enum", values = { practice = true, tutorial = true, ranked = true,
    gauntlet = true } }, opponent = { kind = "sku", optional = true }, training = { kind = "sku", optional = true },
    deckId = { kind = "id", optional = true }, ward = { kind = "enum", values = WARD, optional = true },
    stars = { kind = "int", min = 1, max = 3, optional = true } }
  -- X5: a friendly challenge names the target and the challenger's own saved deck
  M.CLIENT["cb.challenge"] = { to = { kind = "charName" }, deckId = { kind = "id" },
    rules = { kind = "enum", values = { standard = true, equalized = true, open = true }, optional = true } }
  M.CLIENT["cb.challenge.respond"] = { challengeId = { kind = "id" }, accept = { kind = "bool" },
    deckId = { kind = "id", optional = true } }
  M.CLIENT["cb.challenge.cancel"] = { challengeId = { kind = "id" } }
  M.CLIENT["cb.queue.leave"] = {}
  M.CLIENT["cb.plan"] = { matchId = { kind = "id" }, round = { kind = "int", min = 1, max = 99 },
    plan = { kind = "plan", max = 4 } }
  M.CLIENT["cb.preview"] = { matchId = { kind = "id" }, round = { kind = "int", min = 1, max = 99 },
    plan = { kind = "plan", max = 4 } }
  M.CLIENT["cb.mulligan"] = { matchId = { kind = "id" }, uids = { kind = "idlist", max = 10 } }
  M.CLIENT["cb.concede"] = { matchId = { kind = "id" } }
  M.CLIENT["cb.state"] = {}
  M.CLIENT["cb.decks"] = {}
  M.CLIENT["cb.deck.save"] = { deckId = { kind = "id", optional = true }, name = { kind = "text", max = 24 },
    ward = { kind = "enum", values = WARD }, cards = { kind = "skulist", max = 30 } }
  M.CLIENT["cb.deck.delete"] = { deckId = { kind = "id" } }
  for _, t in ipairs({ "cb.plan", "cb.mulligan", "cb.concede", "cb.challenge.respond", "cb.challenge.cancel",
    "cb.queue.leave" }) do
    M.BUCKET[t] = "cb.act"
  end
  for _, t in ipairs({ "cb.queue", "cb.deck.save", "cb.deck.delete" }) do M.BUCKET[t] = "cb.write" end
  -- X5: challenges have their own slow bucket (anti-spam; the ack is uniform anyway, so they can't probe)
  M.DEFAULT_LIMITS.perType["cb.challenge"] = { rate = 1 / 10, burst = 2 }
  M.READS["cb.decks"] = true
  M.READS["cb.state"] = true
  M.DEFAULT_LIMITS.perType["cb.act"] = { rate = 2, burst = 4 }
  M.DEFAULT_LIMITS.perType["cb.write"] = { rate = 1, burst = 3 }
  -- L57 #4: the plan-slot preview; the service also coalesces to one answer per 250 ms
  M.DEFAULT_LIMITS.perType["cb.preview"] = { rate = 4, burst = 6 }
  for _, t in ipairs({ "cb.state", "cb.reveal", "cb.events", "cb.result", "cb.preview", "cb.plan", "cb.decks",
    "cb.deck", "cb.queue", "cb.challenge", "cb.challenged", "cb.challenge.ended" }) do
    M.SERVER[t] = true
  end
end

local Limiter = {}
Limiter.__index = Limiter

local function take(buckets, key, limit, now)
  local b = buckets[key]
  if not b then
    b = { tokens = limit.burst, at = now }
    buckets[key] = b
  end
  b.tokens = math.min(limit.burst, b.tokens + (now - b.at) * limit.rate)
  b.at = now
  if b.tokens >= 1 - 1e-9 then
    return true, b
  end
  return false, b
end

-- true if the message may be processed; a refused message consumes nothing.
function Limiter:allow(pid, msgType, now)
  local p = self.players[pid]
  if not p then
    p = { buckets = {}, dropped = 0 }
    self.players[pid] = p
  end
  -- lobby reads: their own bucket instead of the global one
  local gKey, gLimit = "*", self.cfg.global
  if M.READS[msgType] then gKey, gLimit = "*read", self.cfg.reads end
  local okG, g = take(p.buckets, gKey, gLimit, now)
  local key = M.BUCKET[msgType] or msgType
  local limit = self.cfg.perType[key]
  local okT, tb = true, nil
  if limit then okT, tb = take(p.buckets, key, limit, now) end
  if okG and okT then
    g.tokens = g.tokens - 1
    if tb then tb.tokens = tb.tokens - 1 end
    return true
  end
  p.dropped = p.dropped + 1
  return false
end

-- A frame that failed to decode (bad JSON, bad field, too large): it costs one global token (never below empty)
-- and counts as a drop, so floods of bad frames are throttled and reach the kick threshold (security review L3).
function Limiter:reject(pid, now)
  local p = self.players[pid]
  if not p then
    p = { buckets = {}, dropped = 0 }
    self.players[pid] = p
  end
  local _, g = take(p.buckets, "*", self.cfg.global, now)
  g.tokens = math.max(0, g.tokens - 1)
  p.dropped = p.dropped + 1
end

-- Error replies (security review L3): a per-player token bucket (default burst 5, refill 1/s), with or without a rid.
-- Within the budget every error is sent, so a normal client always gets its one reply per rid; over it the reply is
-- dropped and counted toward the kick (only a flooding client loses replies). now in seconds.
function Limiter:errorAllowed(pid, now)
  local p = self.players[pid]
  if not p then
    p = { buckets = {}, dropped = 0 }
    self.players[pid] = p
  end
  local ok, b = take(p.buckets, "!error", self.cfg.errors, now)
  if ok then
    b.tokens = b.tokens - 1
    return true
  end
  p.dropped = p.dropped + 1
  return false
end

function Limiter:dropped(pid)
  local p = self.players[pid]
  return p and p.dropped or 0
end

function Limiter:forget(pid)
  self.players[pid] = nil
end

function M.rateLimiter(cfg)
  cfg = cfg or M.DEFAULT_LIMITS
  return setmetatable({ cfg = { global = cfg.global or M.DEFAULT_LIMITS.global, perType = cfg.perType or {},
    errors = cfg.errors or M.DEFAULT_LIMITS.errors, reads = cfg.reads or M.DEFAULT_LIMITS.reads }, players = {} },
    Limiter)
end

M.CLIENT["pirates.get"]={}
M.CLIENT["pirates.create"]={mode={kind="enum",values={["ship-wars"]=true,fishing=true}},
  crewSize={kind="int",min=1,max=5}}
M.CLIENT["pirates.join"]={code={kind="text",max=6}}
M.CLIENT["pirates.leave"]={}
M.CLIENT["pirates.ready"]={ready={kind="bool"}}
M.CLIENT["pirates.queue"]={}
M.CLIENT["pirates.cancel"]={}
M.CLIENT["pirates.offer"]={kind={kind="sku"},model={kind="text",max=48}}
M.CLIENT["pirates.accept"]={accept={kind="bool"}}
M.CLIENT["pirates.choose"]={kind={kind="sku"},player={kind="id"}}
M.CLIENT["pirates.expedition"]={active={kind="bool"},training={kind="bool",optional=true}}
-- L92 training: solo Ship Wars against a bot fleet; quitting ends it at once.
M.CLIENT["pirates.training"]={mode={kind="enum",values={["ship-wars"]=true}}}
M.CLIENT["pirates.quitTraining"]={}
M.CLIENT["pirates.hero"]={matchId={kind="text",max=32},heroId={kind="sku"},lock={kind="bool"},
  cardId={kind="text",max=48,optional=true}}
M.CLIENT["pirates.item"]={matchId={kind="text",max=32},itemId={kind="sku"},buy={kind="bool"}}
M.CLIENT["pirates.arcade"]={active={kind="bool"}}
M.SERVER["pirates.state"]=true
M.READS["pirates.get"]=true
for _,name in ipairs({"create","join","leave","ready","queue","cancel","offer","accept","choose","expedition",
  "training","quitTraining","hero","arcade"}) do
  M.DEFAULT_LIMITS.perType["pirates."..name]={rate=1,burst=3} end
return M
