-- tibiaweb.penalty: the classic death penalty for a wipe, COMPUTED, not applied (GAME_DESIGN §8).
-- Glue applies the plan with player:removeExperience / removeSkillTries / removeManaSpent and removes the
-- items in lostSlots (destroyed, not dropped).
--
-- Exp, skill and magic loss reproduce TFS 8.60 (MillhioreBT/forgottenserver-downgrade @ a5e23bc), read-only:
--   Player::death                  src/player.cpp:1874-1913
--     magic:  sumMana = sum(reqMana(1..magLevel)) + manaSpent; remove floor(sumMana * f)      (1880-1889)
--     skills: sum = sum(reqSkillTries(s, 11..level)) + tries; remove floor(sum * f)            (1891-1902)
--     exp:    expLoss = floor(experience * f); only applied if vocation is None or level > 7  (1905-1913)
--   Player::getLostPercent         src/player.cpp:3802-3829   f = the "loss fraction"
--     deathLosePercent config != -1: f = max(0, pct - 3 if promoted - blessings) / 100
--     level >= 25: pct = (L+50)*50*(L^2 - 5L + 8) / experience, with L = level + levelPercent/100
--     level < 25:  pct = 10
--     f = pct * (1 - reduction/100) / 100, reduction = 30 if promoted + 8 per blessing
--   Player::removeSkillTries       src/player.cpp:472-494     (level-down walk, floor at skill 10)
--   Player::removeManaSpent        src/player.cpp:1505-1527   (magic-level-down walk)
--   Player::getExpForLevel         src/player.h:147-150
--   Player::getBasisPointLevel     src/player.cpp:1712-1723, levelPercent as in src/iologindata.cpp:309
--   Vocation::getReqSkillTries     src/vocation.cpp:148-157   skillBase {50,50,50,50,30,100,20} * mult^(level-11)
--   Vocation::getReqMana           src/vocation.cpp:159-165   1600 * manaMult^(magLevel-1)
-- Floating-point expressions keep the C++ evaluation order so results match TFS bit for bit (pow() may
-- differ by one ulp between glibc and musl; that only matters exactly on an integer boundary).
--
-- Items follow GAME_DESIGN §8 and DECISIONS L7 (security P5-09), not TFS's droploot.lua (which skips no-vocation
-- players): the backpack slot and EVERY container in any slot (equipment[slot].isContainer, e.g. a bag in a hand)
-- are always lost with their contents; every other occupied slot is lost with equipmentLossChance (default 0.15),
-- rolled with rng:int(1, 10000) in slot order.
-- Blessings are ignored unless opts.blessingsEnabled (default false; the glue enables them for vocation characters,
-- wave B W4). With n >= 1 blessings: -8 % loss each, and item loss follows BLESSED_ITEM_LOSS (the U29 blessing ladder:
-- every container, the backpack included, rolls at the container chance, everything else at the equipment chance).
-- Amulet of loss (B4, real 8.60: TibiaWiki 2010 "Amulet of Loss"/"Death", TFS droploot.lua): worn in the necklace slot
-- (p.equipment[NECKLACE].itemId == 2173) it protects every item and is consumed (lostSlots = { NECKLACE }, roll
-- "amulet", plan.amuletOfLoss = true; no item roll is made). Exp, skill and mana loss are unchanged and blessings
-- still reduce them; the glue consumes the blessings as on any penalty ("you will lose both the AoL and the
-- blessings"). It works for every character, like real Tibia (TFS's droploot.lua skips vocation None entirely, which
-- TibiaWeb doesn't). opts.amuletOfLoss = false switches it off. Red/black skulls don't exist here.
local fixed = require("tibiaweb.fixed")

local M = {}

M.SKILL_BASE = { [0] = 50, [1] = 50, [2] = 50, [3] = 50, [4] = 30, [5] = 100, [6] = 20 }
M.MINIMUM_SKILL_LEVEL = 10
M.SLOT = { HEAD = 1, NECKLACE = 2, BACKPACK = 3, ARMOR = 4, RIGHT = 5, LEFT = 6, LEGS = 7, FEET = 8, RING = 9,
  AMMO = 10 }
M.DEFAULTS = { deathLosePercent = -1, equipmentLossChance = 0.15, blessingsEnabled = false, backpackAlwaysLost = true,
  containersAlwaysLost = true, amuletOfLoss = true }
-- The blessing ladder (DECISIONS U29, amends L60 (3) / L60a; docs/ECONOMY.md §5.1): each blessing count cuts the base
-- item-loss chance by a share, so blessings never remove a death's item loss completely. Base = the 0-blessing rule:
-- containers (the backpack included) 100 %, each other item equipmentLossChance (15 %).
M.BLESSING_CUT = { 0.20, 0.40, 0.60, 0.70, 0.80 }

-- { [n] = { container, equipment } } for n = 1..5 from the base chances, computed in basis points (exact: 1500 bp x
-- (1 - 0.70) = 450 bp = 4.5 %). Only a worn amulet of loss saves every item.
function M.blessedItemLoss(containerBase, equipmentBase)
  local out = {}
  local cBase, eBase = fixed.toBp(containerBase), fixed.toBp(equipmentBase)
  for n, cut in ipairs(M.BLESSING_CUT) do
    local keep = fixed.ONE - fixed.toBp(cut)
    out[n] = { container = ((cBase * keep + fixed.ONE // 2) // fixed.ONE) / fixed.ONE,
      equipment = ((eBase * keep + fixed.ONE // 2) // fixed.ONE) / fixed.ONE }
  end
  return out
end
-- 1..5 blessings: containers 80 / 60 / 40 / 30 / 20 %, each other item 12 / 9 / 6 / 4.5 / 3 %.
M.BLESSED_ITEM_LOSS = M.blessedItemLoss(1, M.DEFAULTS.equipmentLossChance)
M.AMULET_OF_LOSS = 2173

local function isCount(v) return math.type(v) == "integer" and v >= 0 end

function M.expForLevel(lv)
  return ((((lv - 6) * lv + 17) * lv - 12) // 6) * 100
end

-- Player::getBasisPointLevel / 100 for exp: percent (0..99) of progress through the current level.
function M.levelPercent(level, experience)
  local curr, nextExp = M.expForLevel(level), M.expForLevel(level + 1)
  if nextExp <= curr then return 0 end
  local bp = math.floor(((experience - curr) * 10000.0) / (nextExp - curr))
  if bp > 10000 or bp < 0 then bp = 0 end
  return bp // 100
end

function M.reqSkillTries(skill, level, multiplier)
  return math.floor(M.SKILL_BASE[skill] * multiplier ^ (level - (M.MINIMUM_SKILL_LEVEL + 1)))
end

function M.reqMana(magLevel, multiplier)
  if magLevel == 0 then return 0 end
  return math.floor(1600 * multiplier ^ (magLevel - 1))
end

local function opt(opts, key)
  local v = opts and opts[key]
  if v == nil then v = M.DEFAULTS[key] end
  return v
end

local function blessingsUsed(p, opts)
  if not opt(opts, "blessingsEnabled") then return 0 end
  return p.blessings or 0
end

-- True when the amulet of loss is worn (necklace slot).
function M.wearsAmuletOfLoss(p)
  local neck = p.equipment and p.equipment[M.SLOT.NECKLACE]
  return neck ~= nil and neck.itemId == M.AMULET_OF_LOSS
end

-- The loss fraction f (0.1 = 10%), as Player::getLostPercent.
function M.lossFraction(p, opts)
  local blessings = blessingsUsed(p, opts)
  local configured = opt(opts, "deathLosePercent")
  if configured ~= -1 then
    if p.promoted then configured = configured - 3 end
    configured = configured - blessings
    return math.max(0, configured) / 100.0
  end
  local lossPercent
  if p.level >= 25 then
    local lp = p.levelPercent or M.levelPercent(p.level, p.experience)
    local t = p.level + (lp / 100.0)
    lossPercent = ((t + 50) * 50 * ((t * t) - (5 * t) + 8)) / p.experience
  else
    lossPercent = 10
  end
  local reduction = 0
  if p.promoted then reduction = reduction + 30 end
  reduction = reduction + blessings * 8
  return lossPercent * (1 - (reduction / 100.0)) / 100.0
end

local function validate(p)
  if math.type(p.level) ~= "integer" or p.level < 1 then error("penalty: level must be a positive integer", 3) end
  if not isCount(p.experience) then error("penalty: experience must be a non-negative integer", 3) end
  if not isCount(p.magLevel or 0) then error("penalty: magLevel must be a non-negative integer", 3) end
  if not isCount(p.manaSpent or 0) then error("penalty: manaSpent must be a non-negative integer", 3) end
  for id, s in pairs(p.skills or {}) do
    if M.SKILL_BASE[id] == nil then error(("penalty: unknown skill id %s (expected 0..6)"):format(tostring(id)), 3) end
    if math.type(s.level) ~= "integer" or s.level < M.MINIMUM_SKILL_LEVEL then
      error(("penalty: skills[%d].level must be an integer >= 10"):format(id), 3)
    end
    if not isCount(s.tries) then error(("penalty: skills[%d].tries must be a non-negative integer"):format(id), 3) end
    local mult = (p.skillMultipliers or {})[id]
    if type(mult) ~= "number" or mult <= 0 then
      error(("penalty: skillMultipliers[%d] must be a positive number"):format(id), 3)
    end
  end
  for slot in pairs(p.equipment or {}) do
    if math.type(slot) ~= "integer" or slot < 1 or slot > 10 then
      error(("penalty: unknown slot %s (expected 1..10)"):format(tostring(slot)), 3)
    end
  end
end

local function skillLoss(id, s, mult, f)
  local sum = 0
  for c = M.MINIMUM_SKILL_LEVEL + 1, s.level do sum = sum + M.reqSkillTries(id, c, mult) end
  sum = sum + s.tries
  local removed = math.floor(sum * f)
  -- Player::removeSkillTries
  local level, tries, count = s.level, s.tries, removed
  while count > tries do
    count = count - tries
    if level <= M.MINIMUM_SKILL_LEVEL then
      level, tries, count = M.MINIMUM_SKILL_LEVEL, 0, 0
      break
    end
    tries = M.reqSkillTries(id, level, mult)
    level = level - 1
  end
  tries = math.max(0, tries - count)
  return { tries = removed, newLevel = level, newTries = tries }
end

local function manaLoss(p, f)
  local ml, spent, mult = p.magLevel or 0, p.manaSpent or 0, p.manaMultiplier or 1
  local sum = 0
  for i = 1, ml do sum = sum + M.reqMana(i, mult) end
  local amount = math.floor((sum + spent) * f)
  -- Player::removeManaSpent
  local left = amount
  while left > spent and ml > 0 do
    left = left - spent
    spent = M.reqMana(ml, mult)
    ml = ml - 1
  end
  spent = math.max(0, spent - left)
  return { amount = amount, newMagLevel = ml, newManaSpent = spent }
end

-- p = { level, experience, vocationId, promoted, blessings, levelPercent?, magLevel, manaSpent, manaMultiplier,
--       skills = { [id] = {level, tries} }, skillMultipliers = { [id] = mult }, equipment = { [slot] = item } }
-- Returns { lossFraction, expLoss, newLevel, newExperience, manaLoss = {...}, skillLoss = { [id] = {...} },
--           lostSlots = { slot... (ascending) }, slotRolls = { [slot] = roll | "always" | "amulet" }, blessingsUsed,
--           amuletOfLoss = true | nil, backpackLost (W2-05: from lostSlots, true when the backpack slot is lost) }
function M.compute(p, rng, opts)
  validate(p)
  local f = M.lossFraction(p, opts)

  local expLoss = math.floor(p.experience * f)
  if not (p.vocationId == 0 or p.level > 7) then expLoss = 0 end
  local newExp = math.max(0, p.experience - expLoss)
  local newLevel = p.level
  while newLevel > 1 and newExp < M.expForLevel(newLevel) do newLevel = newLevel - 1 end

  local skills = {}
  for id, s in pairs(p.skills or {}) do
    skills[id] = skillLoss(id, s, p.skillMultipliers[id], f)
  end

  local blessed = M.BLESSED_ITEM_LOSS[math.min(blessingsUsed(p, opts), 5)]
  local chanceBp = fixed.toBp(opt(opts, "equipmentLossChance"))
  local backpackAlways = opt(opts, "backpackAlwaysLost")
  local containersAlways = opt(opts, "containersAlwaysLost")
  local lost, rolls = {}, {}
  local equipment = p.equipment or {}
  local amulet = opt(opts, "amuletOfLoss") and M.wearsAmuletOfLoss(p)
  -- W2-05: the amulet skips the item loop; `equipment` itself stays untouched (a merge that reads it after the loop,
  -- e.g. 0.11.1's free bag, must see the saved backpack)
  if amulet then
    lost[1], rolls[M.SLOT.NECKLACE] = M.SLOT.NECKLACE, "amulet"
  end
  for slot = 1, 10 do
    if amulet then -- luacheck: ignore 542 (every item is protected)
    elseif equipment[slot] ~= nil and blessed then
      -- W4: the real 8.60 table; the backpack and any other container roll at the container chance
      local isContainer = slot == M.SLOT.BACKPACK or equipment[slot].isContainer
      local r = rng:int(1, fixed.ONE)
      rolls[slot] = r
      if r <= fixed.toBp(isContainer and blessed.container or blessed.equipment) then lost[#lost + 1] = slot end
    elseif equipment[slot] ~= nil then
      if (slot == M.SLOT.BACKPACK and backpackAlways) or (equipment[slot].isContainer and containersAlways) then
        rolls[slot] = "always"
        lost[#lost + 1] = slot
      else
        local r = rng:int(1, fixed.ONE)
        rolls[slot] = r
        if r <= chanceBp then lost[#lost + 1] = slot end
      end
    end
  end

  -- W2-05: backpackLost from the lost slots only (a worn amulet of loss keeps the backpack: not lost, no free bag)
  local backpackLost = false
  for _, slot in ipairs(lost) do
    if slot == M.SLOT.BACKPACK then backpackLost = true end
  end
  return {
    lossFraction = f,
    expLoss = expLoss,
    newLevel = newLevel,
    newExperience = newExp,
    manaLoss = manaLoss(p, f),
    skillLoss = skills,
    lostSlots = lost,
    slotRolls = rolls,
    blessingsUsed = blessingsUsed(p, opts),
    amuletOfLoss = amulet or nil,
    backpackLost = backpackLost,
    -- hotfix 0.11.1 (DECISIONS L37): the backpack slot is empty after the penalty (lost now or already empty), so
    -- the glue puts a free plain bag there (tibiaweb.freebag)
    freeBag = backpackLost or equipment[M.SLOT.BACKPACK] == nil,
  }
end

return M
