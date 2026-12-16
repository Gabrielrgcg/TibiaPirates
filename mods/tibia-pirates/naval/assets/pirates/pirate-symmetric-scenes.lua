-- Neutral bind anatomy uses X for left/right, +Y for forward and Z for up.
-- Paired anatomy is constructed from one side, never independently screen-fitted.
return function(m)
 local S,pc=m.Surface,app.pixelColor
 local C={skin={235,177,113},shadow={165,103,58},brown={119,70,32},tan={189,125,61},
  dark={63,38,22},black={31,29,28},coat={57,43,65},fold={91,77,99},red={178,39,30},
  gold={236,184,43},steel={169,180,182},white={241,237,220},green={49,94,43},
  leaf={104,148,67},forest={23,51,28},teal={28,119,126},edge={23,58,62},bone={233,217,172}}
 local specs={}
 for _,id in ipairs({'cutthroat','corsair','buccaneer','marauder','quartermaster'}) do
  local fat,cap,gunner,runner,bony=id=='cutthroat',id=='corsair',id=='buccaneer',id=='marauder',id=='quartermaster'
  local scene={version=2,parts={},groups={},mirrors={},textures={}}
  local bindings,pairs,anatomy={}, {}, {}
  local group,bone
  local function G(name,b)
   group=id..'-g'..(#scene.groups+1);bone=b
   scene.groups[#scene.groups+1]={id=group,name=name}
  end
  local function P(name,kind,x,y,z,sx,sy,sz,c)
   local p=S.part(kind,#scene.parts+1);p.id=id..'-p'..(#scene.parts+1)
   p.name,p.group,p.x,p.y,p.z,p.sx,p.sy,p.sz=name,group,x,y,z,sx,sy,sz
   local rgb=C[c];p.color=pc.rgba(rgb[1],rgb[2],rgb[3],255)
   scene.parts[#scene.parts+1]=p;bindings[p.id]=bone;return p
  end
  local function E(n,x,y,z,sx,sy,sz,c) return P(n,'Sphere',x,y,z,sx,sy,sz,c) end
  local function Q(n,x,y,z,sx,sy,sz,c) return P(n,'Cube',x,y,z,sx,sy,sz,c) end
  local function R(n,a,b,w,c,depth)
   local dx,dy,dz=b[1]-a[1],b[2]-a[2],b[3]-a[3];local len=math.sqrt(dx*dx+dy*dy+dz*dz)
   local p=P(n,'Cylinder',(a[1]+b[1])/2,(a[2]+b[2])/2,(a[3]+b[3])/2,w,depth or w,len,c)
   p.ry=math.deg(math.acos(dz/len))%360;p.rz=math.deg(math.atan(dy,dx))%360;return p
  end
  local function mirrorPair(a,b,label) pairs[#pairs+1]={a=a.id,b=b.id,label=label} end
  local shoulder=fat and 10.5 or cap and 8 or 7
  local hip=fat and 4.8 or 3.5
  local landmarks={head={0,0,33},torso={0,0,24},waist={0,0,16},arms={},legs={}}
  for i,s in ipairs({-1,1}) do
   landmarks.arms[i]={{s*shoulder,0,28},{s*(shoulder+2),.5,22},{s*(shoulder+3),1,17}}
   landmarks.legs[i]={{s*hip,0,14},{s*(hip+.4),.7,8},{s*(hip+.8),0,2}}
  end
  -- Head, face and hat are centered. Eyes remain below the raised brim.
  G(bony and 'Skull and visible neck' or 'Head and visible neck','Head')
  bone='neck';P('Neck','Cylinder',0,0,28.7,fat and 6 or 3.8,4,5,bony and 'bone' or 'skin');bone='Head'
  E(bony and 'Skull cranium' or fat and 'Full round face' or 'Head',0,0,33,fat and 10 or 8,7.5,9,bony and 'bone' or 'skin')
  Q('Jaw',0,1.3,29.9,bony and 5.4 or 6.7,5,2.9,bony and 'bone' or 'skin')
  E(bony and 'Nose cavity' or 'Nose',0,4,32.1,1.5,1.6,2,bony and 'black' or 'skin')
  for _,s in ipairs({-1,1}) do
   E(bony and 'Dark eye socket' or 'Visible eye',s*1.8,3.5,33.5,bony and 2.5 or 1.2,.8,bony and 2.5 or .9,'black')
   if not bony then E('Ear',s*4,0,32.4,1.7,2,2.7,'skin') end
  end
  Q(bony and 'Teeth shadow' or 'Mouth',0,4,30.1,bony and 4.7 or 2.6,.6,.65,bony and 'dark' or 'shadow')
  if bony then for x=-2,2 do Q('Skull tooth',x*.85,4.4,30.2,.6,.5,1,'white') end end
  if runner then
   G('Red bandana','Head');E('Wrapped bandana',0,-.2,36,9,8,5,'red')
   P('Bandana folded edge','Cylinder',0,0,34.7,9,8,1.5,'red')
   E('Rear bandana knot',0,-4,34,2,2.5,2,'red')
   for _,s in ipairs({-1,1}) do R('Bandana tail',{s*.6,-4.3,34},{s*2,-5.3,30},1.5,'red') end
  else
   G('Symmetric folded pirate hat','Head')
   E('Hat crown',0,-.5,38,cap and 13 or 10,8,7,cap and 'forest' or 'brown')
   local p=Q('Continuous folded brim',0,-.5,37,cap and 18 or 15,9,5,cap and 'forest' or 'brown')
   p.loft={axis='X',sections={
    {t=-.5,left=-.25,right=.25,bottom=.15,top=.5,bevel=.08,crown=0},
    {t=-.18,left=-.5,right=.5,bottom=-.5,top=-.1,bevel=.08,crown=0},
    {t=.18,left=-.5,right=.5,bottom=-.5,top=-.1,bevel=.08,crown=0},
    {t=.5,left=-.25,right=.25,bottom=.15,top=.5,bevel=.08,crown=0}}}
   for _,s in ipairs({-1,1}) do R('Raised front brim binding',{0,4,36.5},{s*(cap and 8.6 or 7),2.3,39},.9,cap and 'gold' or 'tan') end
   if cap then E('Short white captain feather',0,-1,42,2,1.5,7,'white') end
   if bony then
    P('Turquoise skull band','Cylinder',0,0,34,9.2,8.4,1.8,'teal')
    for _,s in ipairs({-1,1}) do R('Turquoise band tie',{s*.5,-4,34},{s*1.8,-5,30.5},1.3,'teal') end
   end
  end
  G('Torso and clothing','Spine01')
  if bony then
   Q('Open vest back',0,-3,24,11,1.8,12,'forest')
   for _,s in ipairs({-1,1}) do
    Q('Open green vest front',s*4.8,1,24,2.7,6,12,'green')
    R('Vest front edging',{s*3.3,4.1,18.5},{s*3.3,4.1,29.5},.8,'leaf')
    for z=21,28,2.3 do R('Exposed rib',{s*.5,3,z},{s*3.6,.8,z+.4},1,'bone') end
   end
   R('Breastbone',{0,3,21},{0,3,28},1.1,'bone')
   R('Visible spine',{0,-1,17},{0,-1,29},1.4,'bone')
  else
   local color=fat and 'black' or cap and 'coat' or gunner and 'green' or 'teal'
   E('Compact clothed chest',0,0,25,fat and 18 or cap and 14 or 12,fat and 11 or 8,13,color)
   E(fat and 'Large round clothed pot belly' or 'Clothed abdomen',0,fat and 2.7 or .2,20,
    fat and 22 or cap and 12 or 11,fat and 17 or 8,fat and 17 or 12,color)
   if fat then
    E('Open neckline',0,4.5,28,7,2.5,5,'skin')
    for _,s in ipairs({-1,1}) do R('Brown leather lapel',{s*4,5.2,29},{s*1,7,25},1.7,'brown') end
   elseif cap then
    local shirt=Q('Cream shirt neckline',0,4,28,5,1.8,5,'white')
    shirt.loft={axis='Z',sections={{t=-.5,left=-.08,right=.08,bottom=-.5,top=.5,bevel=0,crown=0},
     {t=.5,left=-.5,right=.5,bottom=-.5,top=.5,bevel=0,crown=0}}}
    for _,s in ipairs({-1,1}) do
     R('Gold lapel braid',{s*5.5,4.2,29},{s*2,4.8,22},.9,'gold')
     G('Long coat skirt','Hips')
     local p=Q('Flared coat tail',s*4,-.4,13,7,8,14,'coat')
     p.loft={axis='Z',sections={{t=-.5,left=-.5,right=.5,bottom=-.5,top=.5,bevel=.15,crown=0},
      {t=.5,left=-.4,right=.4,bottom=-.42,top=.42,bevel=.12,crown=0}}}
     Q('Red coat hem',s*4,-.4,6.5,7.1,8.1,1.4,'red')
     R('Gold coat front edge',{s*.8,3.7,7},{s*.8,3.7,19},.8,'gold')
     bone='Spine01'
    end
    for z=20,26,3 do R('Brass coat fastener',{-1.5,4.6,z},{1.5,4.6,z},1.1,'gold') end
   elseif gunner then
    E('Off-white neck cloth',0,0,28.8,6,6,2.2,'white')
    E('Neck cloth knot',0,4.3,27,2,1.4,2,'white')
    R('Diagonal brown baldric',{-4.8,3.8,29},{4,4.3,18},1.7,'brown')
   else
    E('Dark neckline edging',0,.2,29,6.7,6,1.1,'edge')
    Q('Small gray back fitting',0,-4.4,27,5,2,3,'steel')
   end
  end
  G('Belt and hip garment','Hips')
  P('Wide brown belt','Cylinder',0,fat and 2.7 or 0,16,fat and 22.4 or 12,fat and 16 or 8,2.4,'brown')
  Q('Brass buckle',0,fat and 11 or 4.5,16,3,1,2.8,'gold')
  Q('Buckle inset',0,fat and 11.6 or 5.1,16,1.5,.5,1.2,'dark')
  if bony then E('Red sash',0,0,14,12,8,4,'red') end
  if runner then for _,s in ipairs({-1,1}) do Q('Gray reinforced hip panel',s*3.2,1,13.8,5.8,8,5,'steel') end end
  -- Side is used for skeleton names, and also supplies exact mirrored limb geometry.
  local anatomicalParts={}
  for i,s in ipairs({-1,1}) do
   local side=s==1 and 'Left' or 'Right';local ids={}
   local start=#scene.parts
   local a=landmarks.arms[i];local h=a[3];local w=bony and 1.7 or fat and 5.4 or 3.6
   G(side..' anatomical arm',side..'Arm')
   E('Shoulder joint',a[1][1],a[1][2],a[1][3],w+1,w+1,w+1,bony and 'bone' or cap and 'coat' or gunner and 'green' or 'skin')
   R('Upper arm',a[1],a[2],w,bony and 'bone' or cap and 'coat' or 'skin')
   if gunner then R('Green short sleeve',a[1],{a[1][1]+s*.8,.25,25.3},w+1.2,'green') end
   bone=side..'ForeArm';E('Elbow joint',a[2][1],a[2][2],a[2][3],w,w,w,bony and 'bone' or cap and 'coat' or 'skin')
   R('Forearm',a[2],h,w*.8,bony and 'bone' or cap and 'coat' or 'skin')
   if not bony then E('Wrist cuff',h[1],h[2],h[3]+.8,w+.2,3,2,(fat or gunner) and 'red' or cap and 'brown' or 'dark') end
   bone=side..'Hand'
   E('Palm',h[1],1.2,15.9,bony and 2.5 or 3.1,2,3,bony and 'bone' or cap and 'dark' or 'skin')
   for finger=1,4 do
    local x=h[1]+s*(finger-2.5)*.65
    R('Finger '..finger,{x,1.5,15.1},{x,1.9,13.3+math.abs(finger-2.5)*.25},bony and .48 or .6,bony and 'bone' or cap and 'dark' or 'skin')
   end
   R('Opposed thumb',{h[1]-s*1.3,1.3,16.2},{h[1]-s*1.9,2.1,14.9},bony and .6 or .8,bony and 'bone' or cap and 'dark' or 'skin')
   G(side..' anatomical leg',side..'UpLeg');local l=landmarks.legs[i]
   if gunner then E('Puffy striped breeches thigh',(l[1][1]+l[2][1])/2,0,11.1,7.5,7.5,9,'white')
   else R('Thigh',l[1],l[2],bony and 1.9 or fat and 6.4 or 4.8,bony and 'bone' or 'dark') end
   if gunner then
    for _,dy in ipairs({-2.9,2.9}) do
     for _,dx in ipairs({-1.5,1.5}) do
      local sign=dy>0 and 1 or -1
      R('Red breeches stripe top',{l[1][1]+s*dx,sign*2,14.8},{(l[1][1]+l[2][1])/2+s*dx,sign*3.5,11},1.5,'red')
      R('Red breeches stripe lower',{(l[1][1]+l[2][1])/2+s*dx,sign*3.5,11},{l[2][1]+s*dx,sign*2.2,7.5},1.5,'red')
     end
    end
    for _,dx in ipairs({-1,1}) do
     R('Red breeches side stripe top',{l[1][1]+s*dx*2,0,14.8},{(l[1][1]+l[2][1])/2+s*dx*3.6,0,11},1.5,'red')
     R('Red breeches side stripe lower',{(l[1][1]+l[2][1])/2+s*dx*3.6,0,11},{l[2][1]+s*dx*2.2,0,7.5},1.5,'red')
    end
   elseif bony then E('Torn red breeches leg',l[1][1],0,12.8,4.5,6,5,'red') end
   bone=side..'Leg';E('Knee joint',l[2][1],l[2][2],l[2][3],bony and 2.5 or 4,bony and 2.5 or 4,bony and 2.5 or 4,bony and 'bone' or 'dark')
   R('Shin',l[2],l[3],bony and 1.4 or 3.5,bony and 'bone' or 'dark')
   if fat then E('Gray reinforced knee panel',l[2][1],2.6,8.5,4.5,1.4,4,'steel') end
   bone=side..'Foot';P('Boot shaft','Cylinder',l[3][1],-.2,3.6,4.2,4,4,'brown')
   P('Folded boot cuff','Cylinder',l[3][1],-.2,5.5,4.8,4.7,1.5,'dark')
   E('Boot toe',l[3][1],1.1,1.9,4.6,6,2.8,'dark')
   for j=start+1,#scene.parts do ids[#ids+1]=scene.parts[j] end
   anatomicalParts[i]=ids
  end
  assert(#anatomicalParts[1]==#anatomicalParts[2])
  for i,a in ipairs(anatomicalParts[1]) do mirrorPair(a,anatomicalParts[2][i],a.name) end
  if fat or cap then for i,s in ipairs({-1,1}) do
   local side=s==1 and 'Left' or 'Right';G(fat and 'Studded shoulder harness' or 'Red gold epaulettes',side..'Arm')
   E(fat and 'Leather shoulder pad' or 'Gold epaulette',s*shoulder,0,29.4,fat and 7 or 7.6,6,2.4,fat and 'dark' or 'gold')
   if cap then E('Red epaulette top',s*shoulder,0,30.4,5.8,4.6,1.5,'red') end
   for j=-1,1 do E(fat and 'Silver harness stud' or 'Epaulette gold fringe',s*shoulder+j*1.8,2.3,cap and 27.8 or 30.3,1.3,1.3,cap and 3.5 or 1.5,fat and 'steel' or 'gold') end
  end end
  for i,s in ipairs({-1,1}) do
   local side=s==1 and 'Left' or 'Right';local h=landmarks.arms[i][3];local x=h[1]
   if cap or bony then
    G(side..' boarding blade',side..'Hand')
    R('Leather blade grip',{x,1.6,16.3},{x,1.6,13.6},1.2,'brown')
    R('Brass blade guard',{x-2,1.6,13.6},{x+2,1.6,13.6},1,'gold')
    R('Broad silver blade',{x,1.6,13.4},{x+s*1.2,1.6,bony and 6.5 or 3.5},bony and 2 or 2.4,'steel',.8)
   elseif gunner and i==1 then
    G('Single flintlock',side..'Hand')
    R('Wood pistol grip',{x,1.5,16},{x,1.6,13},1.7,'brown')
    R('Dark flintlock barrel',{x,2.3,14.6},{x,3.5,9.3},1.6,'black')
    E('Brass pistol lock',x,2.8,14,1.4,1,1.4,'gold')
   elseif runner and i==1 then
    G('Boarding pick',side..'Hand')
    R('Wooden pick shaft',{x,2.6,1},{x,2.6,33},1.6,'brown')
    R('Narrow hooked pick head',{x,2.6,33},{x-4,2.6,31},1.5,'steel')
    R('Pick hook tip',{x-4,2.6,31},{x-4.5,2.6,29.5},1,'steel')
   end
  end
  local valid,why=S.scene(scene);assert(valid,id..' / '..#scene.parts..' / '..tostring(why))
  specs[#specs+1]={id=id,name='Pirate '..id,scene=valid,landmarks=landmarks,origin={0,0},
   landmarksSpace='world',partBones=bindings,symmetryPairs=pairs,
   clothingReference=id..'-front-side.png',anatomy=anatomy}
 end
 return specs
end
