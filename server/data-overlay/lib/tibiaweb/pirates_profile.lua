local M={};M.__index=M
function M.new(cfg) return setmetatable({cfg=cfg},M) end
function M:get(pid)
  local cfg=self.cfg
  local old=cfg.read(pid,cfg.now()+20)
  if old then return old end
  local p=assert(cfg.identity(pid),"Select your captain first.")
  local token=cfg.token()
  assert(type(token)=="string" and #token==64 and not token:find("[^a-f0-9]"),"Invalid profile ticket.")
  cfg.write(pid,token,cfg.now()+90,p)
  return token
end
return M
