-- Opt-in native check: isolated game directory and request paths are supplied by the verifier.
local function read(path) local f=assert(io.open(path,'rb'));local s=f:read('*a');f:close();return s end
local config=json.decode(read(assert(app.params.config)))
local nativeDialog=Dialog
_G.Dialog=function(spec)
  local d={data={},widgets={},bounds=Rectangle(0,0,900,650),closed=false}
  setmetatable(d,{__index=function(self,key)
    return function(_,value)
      if key=='close' then self.closed=true;return self end
      if type(value)=='table' and value.id then
        if key~='modify' then self.widgets[value.id]=value end
        self.data[value.id]=value.option or value.text or value.value or value.selected
      end
      return self
    end
  end});return d
end
local launcher=assert(dofile(assert(app.params.launcher)))
local api=assert(launcher.open());local source=read(config.models[1].path)
local m=dofile(app.fs.joinPath(config.extension,'bootstrap.lua')){path=config.extension,preferences={}}.modules
local before=m.Surface.copy(api.editor.scene)
local pixelsBefore=m.Surface.render(before,api.editor.options,0,128,128).image
pixelsBefore:saveAs(app.fs.joinPath(config.directory,'before.png'))
assert(api.editor:edit(function() return m.SurfaceRig.rotate(api.editor.scene,'LeftArm','Y',15) end))
assert(api.editor:edit(function() return m.SurfaceRig.move(api.editor.scene,'RightHand',{x=1,y=0,z=0}) end))
assert(not m.Surface.equal(before,api.editor.scene))
local pixelsAfter=m.Surface.render(api.editor.scene,api.editor.options,0,128,128).image
assert(not pixelsBefore:isEqual(pixelsAfter),'Edited pose did not change rendered pixels')
pixelsAfter:saveAs(app.fs.joinPath(config.directory,'after.png'))
api.dialog.widgets.rigApply.onclick()
assert(api.appliedScene,'Apply did not report success: '..tostring(api.dialog.data.rigStatus))
assert(api.dialog.closed)
local saved=assert(m.SurfaceLibrary.read(config.models[1].path))
assert(m.Surface.equal(saved.scene,api.editor.scene),'Saved pose differs from edited pose')
assert(read(config.models[1].path)~=source)
local reopened=assert(launcher.open())
assert(m.Surface.equal(saved.scene,reopened.editor.scene),'Reopened pose was lost')
_G.Dialog=nativeDialog
print('GAME_MODEL_EDITOR_NATIVE_PASSED / rotated arm / moved hand / Apply / disk save / reopen')
