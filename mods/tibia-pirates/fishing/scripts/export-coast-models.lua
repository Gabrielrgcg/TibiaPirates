-- Batch: Aseprite --batch --script-param ligase=<extension repo> --script-param output=<private models folder> --script <this file>
local root=assert(app.params.ligase,'Pass the Liga Extent reference checkout with ligase=')
local output=assert(app.params.output,'Pass the ignored private models directory with output=')
print('ASEPRITE_VERSION '..tostring(app.version))
local path=app.fs.joinPath(root,'extension')
-- Load the Surface Creator modules directly; unrelated editor tools are not needed by this exporter.
local function module(name) return dofile(app.fs.joinPath(path,name..'.lua')) end
local m={ImageUtils=module('image_utils'),FrameSelection=module('frame_selection'),Presets=module('presets'),Surface=module('surface')}
m.Workflow=module('workflow')(m.ImageUtils,m.FrameSelection,m.Presets)
m.Surface.details=module('surface_details');m.Surface.loft=module('surface_loft')
m.SurfaceOperation=module('surface_operation')(m)
m.WallTransform=module('wall_transform');m.WallSet=module('wall_set')(m)
local function read(file)
 local f=assert(io.open(app.fs.joinPath(output,file),'rb'));local text=f:read('*a');f:close();return m.Presets.decode(text)
end
local index=read('index.json')
for _,id in ipairs(index.models) do
 local definition=read(id..'.json')
 local scene,err=m.Surface.scene(definition.scene);assert(scene,id..': '..tostring(err))
 local options=m.Surface.copy(definition.options);options.scene=scene
 local sprite=Sprite(128,128,ColorMode.RGB);app.sprite=sprite
 local result=assert(m.SurfaceOperation.generate(sprite,options));assert(#result.clippedFrames==0,id..' clipped')
 sprite:deleteLayer(sprite.layers[1]);app.layer=result.layer
 local file=app.fs.joinPath(output,id..'.aseprite');sprite:saveAs(file)
 result.outputs[1].image:saveAs(app.fs.joinPath(output,id..'.png'));sprite:close()
 sprite=assert(app.open(file));local recipe=assert(m.Workflow.recipe(sprite.layers[1]))
 assert(recipe.tool=='surface' and m.Surface.equal(recipe.options.scene,scene),id..' lost editable geometry')
 local rendered=m.Surface.render(scene,assert(m.Surface.options(recipe.options,128,128)),0,128,128).image
 local saved=Image(sprite.spec);saved:drawSprite(sprite,1);assert(saved.bytes==rendered.bytes,id..' differs on reopen')
 sprite:close();print('MODEL_VERIFIED '..id)
end
for _,name in ipairs({'stone-wall','framework-wall','brick-wall'}) do
 local source=assert(app.open(app.fs.joinPath(output,name..'-textures.png')))
 local image=Image(source.spec);image:drawSprite(source,1);source:close()
 local sheet=m.WallSet.textureSheet(image);local file=app.fs.joinPath(output,name..'-textures.aseprite')
 sheet:saveAs(file);sheet:close();sheet=assert(app.open(file))
 assert(sheet.properties[m.WallSet.property].role=='textures')
 local restored=assert(m.WallSet.textures(sheet));assert(restored.ready and restored.image.bytes==image.bytes)
 sheet:close();print('WALL_TEXTURES_VERIFIED '..name)
end
print('COAST_MODELS_PASSED '..#index.models)
