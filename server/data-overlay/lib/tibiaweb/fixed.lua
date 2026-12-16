-- tibiaweb.fixed: basis-point (1/10000) integer arithmetic for reward math.
--
-- Factors from task data arrive as decimals (0.25, 3.0). They are converted once with toBp
-- (round half up), and every product is then computed exactly in integers and floored once.
-- This keeps results identical on every platform and makes rounding explicit and testable.
local M = {}

M.ONE = 10000

-- Decimal factor -> integer basis points, rounding half up (0.15 -> 1500, 0.00005 -> 1).
function M.toBp(x)
  if type(x) ~= "number" or x < 0 or x ~= x then
    error("fixed: expected a non-negative number", 2)
  end
  return math.floor(x * M.ONE + 0.5)
end

function M.fromBp(bp)
  return bp / M.ONE
end

-- floor(value * bp1/10000 * bp2/10000 * ...), computed exactly in 64-bit integers.
-- Raises on overflow instead of wrapping (value * product of bp must stay below 2^63; up to four factors).
function M.scale(value, ...)
  if math.type(value) ~= "integer" or value < 0 then
    error("fixed: value must be a non-negative integer", 2)
  end
  local n = select("#", ...)
  if n > 4 then error("fixed: at most 4 factors", 2) end
  local num, den = value, 1
  for i = 1, n do
    local bp = select(i, ...)
    if math.type(bp) ~= "integer" or bp < 0 then error("fixed: factors must be non-negative integer bp", 2) end
    if bp ~= 0 and num > math.maxinteger // bp then error("fixed: overflow", 2) end
    num = num * bp
    den = den * M.ONE
  end
  return num // den
end

return M
