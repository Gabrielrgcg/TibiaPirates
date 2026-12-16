-- Native Model Editor / Surface Creator export, using only original repo recipes.
local Surface=dofile(assert(app.params.surface,'Pass the installed surface.lua path'))
local Presets=dofile(app.fs.joinPath(app.fs.filePath(app.params.surface),'presets.lua'))
local output=assert(app.params.output,'Pass an output directory')
local file=assert(io.open(app.params.input,'rb'))
local models=Presets.decode(file:read('*a'));file:close()
app.fs.makeAllDirectories(output)
for id,model in pairs(models) do
  local scene=assert(Surface.scene(model.scene))
  local options=assert(Surface.options(model.options,model.width,model.height))
  local sprite=Sprite(model.width,model.height,ColorMode.RGB)
  sprite.layers[1].name='Original shoal / '..id
  sprite:newCel(sprite.layers[1],1,Surface.render(scene,options,0,model.width,model.height).image,Point(0,0))
  sprite:saveAs(app.fs.joinPath(output,id..'.aseprite'))
  sprite:saveCopyAs(app.fs.joinPath(output,id..'.png'))
  local recipe=assert(io.open(app.fs.joinPath(output,id..'-model.json'),'w'))
  recipe:write(json.encode({version=1,tool='surface-model',name=id,scene=scene,options=options}));recipe:close()
  sprite:close()
  print('Model Editor exported '..id)
end
