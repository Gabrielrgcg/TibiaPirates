-- Aseprite --batch --script-param surface=<Surface Creator module>
-- --script-param root=<assets/damage> --script export-damage.lua
local Surface = dofile(assert(app.params.surface, 'Pass the installed Surface Creator module'))
local root = assert(app.params.root, 'Pass the damage asset directory')
local file = assert(io.open(app.fs.joinPath(root, 'fractures.json'), 'r'))
local bundle = json.decode(file:read('*a')); file:close()
app.fs.makeAllDirectories(app.fs.joinPath(root, 'sources'))
local function export(key, entry, broken)
  local model = entry.model
  local parts = {}
  for _, p in ipairs(model.scene.parts) do
    if not broken or p.remnant then
      local clean = {}; for k,v in pairs(p) do if k ~= 'material' and k ~= 'remnant' then clean[k] = v end end
      parts[#parts + 1] = clean
    end
  end
  if #parts == 0 then return end
  local groups = {}
  for _,g in ipairs(model.scene.groups) do groups[#groups+1]={id=g.id,name=g.name,pivot={x=0,y=0,z=0}} end
  local rawOptions = {}; for k,v in pairs(model.options) do rawOptions[k]=v end
  local scene = assert(Surface.scene({version=2, parts=parts, mirrors={}, groups=groups}))
  local options = assert(Surface.options(rawOptions, model.width, model.height))
  local sprite = Sprite(model.width, model.height, ColorMode.RGB)
  sprite.layers[1].name = broken and 'Broken remnants' or 'Prepared fracture solids'
  sprite:newCel(sprite.layers[1], 1, Surface.render(scene, options, 0, model.width, model.height).image, Point(0, 0))
  if key == 'cannon-piercing' and not broken then
    local folder = sprite:newGroup(); folder.name = 'Prepared fracture pieces'; folder.isVisible = false
    for _,fragment in ipairs(entry.fragments) do
      local selected = {}
      for _,index in ipairs(fragment.parts) do
        local clean = {}
        for k,v in pairs(model.scene.parts[index+1]) do
          if k ~= 'material' and k ~= 'remnant' then clean[k]=v end
        end
        selected[#selected+1] = clean
      end
      local cutScene = assert(Surface.scene({version=2,parts=selected,mirrors={},groups=groups}))
      local layer = sprite:newLayer(); layer.parent=folder; layer.name=fragment.id
      sprite:newCel(layer,1,Surface.render(cutScene,options,0,model.width,model.height).image,Point(0,0))
    end
  end
  if not broken then
    sprite:saveAs(app.fs.joinPath(root, 'sources', key .. '.aseprite'))
    local source = assert(io.open(app.fs.joinPath(root, 'sources', key .. '-model.json'), 'w'))
    source:write(json.encode({version=1, tool='surface-model', name=key, scene=scene, options=options})); source:close()
  end
  if key == 'cannon-piercing' then
    sprite:saveCopyAs(app.fs.joinPath(root, broken and 'cannon-piercing-broken.png' or 'cannon-piercing.png'))
    if not broken then
      local layer = sprite:newLayer(); layer.name = 'Damage cracks'
      local image = Image(model.width, model.height, ColorMode.RGB)
      for i=0,7 do image:drawPixel(120+i,151+math.floor(i/2),app.pixelColor.rgba(49,31,21,255)) end
      sprite:newCel(layer,1,image,Point(0,0))
      sprite:saveCopyAs(app.fs.joinPath(root, 'cannon-piercing-damaged.png'))
    end
  end
  sprite:close()
end
local keys={};for key in pairs(bundle.models)do keys[#keys+1]=key end;table.sort(keys)
for _,key in ipairs(keys)do
  if not app.params.model or app.params.model==key then
    export(key,bundle.models[key],false);print('Authored '..key)
  end
end
export('cannon-piercing',bundle.models['cannon-piercing'],true)
print('Surface Creator damage sources complete: '..#keys)
