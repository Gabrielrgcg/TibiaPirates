-- Use the existing Surface Creator engine and workflow to generate editable native sources.
-- Aseprite --batch --script-param surfaceRoot=<extension repo> --script-param jobs=<jobs.json> --script export-kraken-tentacles.lua
local root=assert(app.params.surfaceRoot,'Pass the Surface Creator root')
local extension=app.fs.joinPath(root,'extension')
local m=dofile(app.fs.joinPath(extension,'bootstrap.lua'))({path=extension,preferences={}}).modules
local S,Op=m.Surface,m.SurfaceOperation
local function read(path)
 local f=assert(io.open(path,'rb'));local data=m.Presets.decode(f:read('*a'));f:close();return data
end
local jobs=read(assert(app.params.jobs))
local output=jobs.output
app.fs.makeAllDirectories(app.fs.joinPath(output,'native'))
app.fs.makeAllDirectories(app.fs.joinPath(output,'frames'))
local report={sourceFrames=0,animationFrames=0,recipes=0,variants={}}
for _,job in ipairs(jobs.jobs) do
 local recipe=read(job.source)
 local scene=assert(S.scene(recipe.scene))
 local o=assert(S.options(recipe.options,recipe.width,recipe.height))
 local sprite=Sprite(recipe.width,recipe.height,ColorMode.RGB);app.sprite=sprite
 local raw=S.copy(o);raw.scene=scene
 local result,why=Op.generate(sprite,raw);assert(result,why)
 assert(#result.clippedFrames==0,job.id..' source clips')
 sprite:deleteLayer(sprite.layers[1])
 sprite.properties.kraken_tentacle=json.encode({version=1,rig=recipe.rig,source=recipe,animator='mods/tibia-pirates/fishing/web/tentacles.html'})
 local file=app.fs.joinPath(output,'native',job.id..'-editable.aseprite')
 sprite:saveAs(file);sprite:close()
 sprite=assert(app.open(file))
 local savedRecipe=assert(m.Workflow.recipe(sprite.layers[1]));assert(S.equal(savedRecipe.options.scene,scene),'Source recipe changed')
 for f,entry in ipairs(result.outputs) do
  local image=Image(sprite.spec);image:drawSprite(sprite,f)
  assert(image:isEqual(entry.image),'Saved source pixels changed')
  local replay=S.frame(savedRecipe.options.scene,savedRecipe.options,f,sprite.width,sprite.height)
  assert(image:isEqual(replay.image) and not replay.clipped,'Source replay changed')
  report.sourceFrames=report.sourceFrames+1
 end
 assert(json.decode(sprite.properties.kraken_tentacle).rig.variant==job.id)
 report.recipes=report.recipes+1;sprite:close()
 local data=read(job.poses)
 for _,clip in ipairs({'idle','attack'}) do
  local track=data.tracks[clip];local images={}
  local path=app.fs.joinPath(output,'frames',job.id..'-'..clip);app.fs.makeAllDirectories(path)
  sprite=Sprite(recipe.width,recipe.height,ColorMode.RGB)
  sprite.layers[1].name='Articulated '..clip..' / 12 fps / east'
  for i,frame in ipairs(track.frames) do
   local posed=assert(S.scene(frame.model.scene))
   local render=S.render(posed,o,0,recipe.width,recipe.height)
   assert(not render.clipped and not render.image:isEmpty(),job.id..' '..clip..' '..i..' invalid')
   if i>1 then sprite:newEmptyFrame() end
   sprite:newCel(sprite.layers[1],i,render.image,Point(0,0))
   sprite.frames[i].duration=track.duration/(track.loop and #track.frames or #track.frames-1)
   render.image:saveAs(app.fs.joinPath(path,string.format('%03d.png',i)))
   images[i]=render.image
  end
  sprite:newTag(1,#track.frames).name=clip
  sprite.properties.kraken_tentacle=json.encode({version=1,rig=recipe.rig,source=recipe,clip=clip,duration=track.duration,impact=track.impact,
   frames=#track.frames,heading=0,animator='mods/tibia-pirates/fishing/web/tentacles.html'})
  local native=app.fs.joinPath(output,'native',job.id..'-'..clip..'.aseprite')
  sprite:saveAs(native);sprite:close()
  sprite=assert(app.open(native));assert(#sprite.frames==#track.frames)
  for f,image in ipairs(images) do
   local saved=Image(sprite.spec);saved:drawSprite(sprite,f)
   assert(saved:isEqual(image),'Saved animation changed: '..job.id..' '..clip..' '..f)
   report.animationFrames=report.animationFrames+1
  end
  assert(json.decode(sprite.properties.kraken_tentacle).clip==clip)
  sprite:close()
  print('TENTACLE_EXPORT '..job.id..' '..clip..' / '..#track.frames..' native frames verified');io.flush()
 end
 report.variants[#report.variants+1]=job.id
end
local f=assert(io.open(app.fs.joinPath(output,'native-validation.json'),'wb'));f:write(json.encode(report));f:close()
print('TENTACLE_NATIVE_PASS / '..report.sourceFrames..' source views / '..report.animationFrames..' animation frames / '..report.recipes..' editable recipes')
