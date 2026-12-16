-- Run with Aseprite --batch --script-param surface=<LigAse surface.module>
-- --script-param output=<assets/oars> --script create-oars.lua
-- Uses the installed Surface Creator renderer; never edits its personal library.
local Surface = dofile(assert(app.params.surface, 'Pass the Surface Creator module path'))
local output = assert(app.params.output, 'Pass an output directory')
app.fs.makeAllDirectories(output)
local models = {}
local function packed(r, g, b) return app.pixelColor.rgba(r, g, b, 255) end
local wood, grain = packed(151, 98, 49), packed(189, 136, 73)
local dark, iron = packed(91, 57, 33), packed(63, 74, 73)
for _, size in ipairs({'small', 'large'}) do
  local handle, blade, width = 28, 68, 9
  if size == 'large' then handle, blade, width = 38, 94, 12 end
  local parts = {}
  local function part(kind, name, group, x, y, z, sx, sy, sz, color, ry)
    parts[#parts + 1] = {id='part-' .. (#parts + 1), kind=kind, name=name, group=group,
      x=x, y=y, z=z, sx=sx, sy=sy, sz=sz, rx=0, ry=ry or 0, rz=0, color=color}
  end
  part('Cylinder', 'Ash shaft', 'oar', (blade-handle-17)/2, 0, 0, 3.1, 3.1, blade+handle-17, wood, 90)
  part('Cylinder', 'Hand grip', 'oar', -handle+5, 0, 0, 4.4, 4.4, 10, dark, 90)
  part('Sphere', 'Grip cap', 'oar', -handle, 0, 0, 4.5, 4.5, 4.5, grain)
  part('Cube', 'Blade', 'oar', blade-13, 0, 0, 26, width, 2.8, wood)
  part('Sphere', 'Blade tip', 'oar', blade, 0, 0, 5, width, 2.8, wood)
  part('Cube', 'Blade spine', 'oar', blade-14, 0, 1.55, 24, 1.5, .5, grain)
  for _, y in ipairs({-width*.3, width*.3}) do
    part('Cube', 'Blade grain', 'oar', blade-13, y, 1.45, 22, .5, .3, dark)
  end
  part('Cylinder', 'Leather sleeve', 'oar', 0, 0, 0, 4.5, 4.5, 8, dark, 90)
  part('Cube', 'Rowlock foot', 'rowlock', 0, 0, -12, 10, 9, 3, iron)
  for _, y in ipairs({-4, 4}) do
    part('Cube', 'Rowlock cheek', 'rowlock', 0, y, -5, 3, 2, 14, iron)
    part('Sphere', 'Rowlock pin', 'rowlock', 0, y, 1, 4, 3, 4, grain)
  end
  local scene = assert(Surface.scene({version=2, parts=parts, mirrors={},
    groups={{id='oar', name='Moving oar', pivot={x=0, y=0, z=0}}, {id='rowlock', name='Fixed rail pivot', pivot={x=0, y=0, z=0}}}}))
  local options = assert(Surface.options({camera='Tibia oblique', axis='Z', x=128, y=128,
    rx=0, ry=24, rz=0, scale=1, shade=36, outline=true, frameCount=1,
    resultName='Oar ' .. size}, 256, 256))
  local model = {width=256, height=256, scene=scene, options=options}
  models['oar-' .. size] = model
  local sprite = Sprite(256, 256, ColorMode.RGB)
  sprite.layers[1].name = 'Surface Creator oar ' .. size
  sprite:newCel(sprite.layers[1], 1, Surface.render(scene, options, 0, 256, 256).image, Point(0, 0))
  sprite:saveAs(app.fs.joinPath(output, 'oar-' .. size .. '.aseprite'))
  sprite:saveCopyAs(app.fs.joinPath(output, 'oar-' .. size .. '.png'))
  local recipe = {version=1, tool='surface-model', name='Oar ' .. size, scene=scene, options=options}
  local file = assert(io.open(app.fs.joinPath(output, 'oar-' .. size .. '-model.json'), 'w'))
  file:write(json.encode(recipe)); file:close()
  sprite:close()
end
local file = assert(io.open(app.fs.joinPath(output, 'models.json'), 'w'))
file:write(json.encode(models)); file:close()
print('Created two original Surface Creator oars, single-frame Aseprite sources and editable recipes.')
