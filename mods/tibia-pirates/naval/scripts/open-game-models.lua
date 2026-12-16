local configFile=assert(app.params.config,'Missing game model editor config')
local function read(path)
  local f=assert(io.open(path,'rb'));local bytes=f:read('*a');f:close();return bytes
end
local raw=json.decode(read(configFile));local path=raw.extension
local m=dofile(app.fs.joinPath(path,'bootstrap.lua')){path=path,preferences={}}.modules
local config=m.Presets.decode(read(configFile))
local P=m.Presets
local function quote(value)
  assert(not value:find('["%%!&|<>%^\r\n]'),'Unsupported character in local editor path')
  return '"'..value..'"'
end
local labels,byName={},{}
for _,model in ipairs(config.models) do labels[#labels+1]=model.name;byName[model.name]=model end
local sprite=Sprite(128,128,ColorMode.RGB);app.sprite=sprite
local picker=Dialog{title='Local game models / Idle poses'}
local function openModel()
  local model=byName[picker.data.gameModel]
  local item,why=m.SurfaceLibrary.read(model.path);if not item then app.alert(why);return end
  -- Each reopen reads the current revision, including edits from another editor.
  local provenance=P.decode(read(app.fs.joinPath(config.directory,'provenance.json')))
  model.sourceSha256=provenance.files[model.id..'-rigged.glb'].sourceModelSha256
  picker:modify{id='gameOpen',enabled=false}
  local api
  api=m.SurfaceRigUI.show(picker,{name=item.name,scene=item.scene,options=item.options,width=128,height=128},function(scene,options)
    local record={version=1,tool='surface-model',name=item.name,scene=scene,options=options}
    local ok,err=P.writeData(config.request,{heroId=model.id,expectedSourceSha256=model.sourceSha256,model=record})
    if not ok then return false,err end
    local command=quote(config.node)..' '..quote(config.exporter)..' apply '..quote(config.request)..' '..quote(config.directory)
    if package.config:sub(1,1)=='\\' then command='"'..command..'"' end
    local ran,success=pcall(os.execute,command)
    if not ran then return false,tostring(success) end
    local result=P.decode(read(config.request..'.result.json'))
    if not success or result.state~='saved' then return false,result.message end
    model.sourceSha256=result.sourceSha256
    picker:modify{id='gameStatus',text=model.name..' saved. Reload the game to see the pose.'}
    return true
  end,function() picker:modify{id='gameOpen',enabled=true} end)
  return api
end
picker:combobox{id='gameModel',label='Game model:',options=labels,option='Pirate Corsair'}
  :newrow():label{text='Active local game files / connected limbs and gear'}
  :newrow():button{id='gameOpen',text='Edit model & rig',onclick=openModel}
  :button{text='Close',onclick=function() picker:close() end}
  :newrow():label{id='gameStatus',text='Apply saves the editable model and the game GLB, with backups.'}
picker:show{wait=false}
if app.params.noAutoOpen~='true' then openModel() end
return {dialog=picker,open=openModel}
