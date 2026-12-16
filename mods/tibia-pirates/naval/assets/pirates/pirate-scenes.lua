-- Native-pixel modeling units, one world unit per output pixel. Camera stays P45.
-- Landmarks describe the two supplied poses, not two independently fitted scales.
return function(m)
 local S,pc=m.Surface,app.pixelColor
 local specs={}
 local C={skin={235,177,113},skinDark={165,103,58},skinLight={255,212,148},
  brown={119,70,32},tan={189,125,61},darkBrown={63,38,22},black={27,25,24},
  coat={48,41,58},fold={91,77,99},red={202,40,27},redDark={113,25,24},
  gold={244,191,40},steel={179,189,190},white={241,241,220},green={52,112,51},
  greenLight={112,172,81},greenDark={25,62,31},teal={25,133,139},tealDark={18,73,80},
  bone={233,217,172},boneDark={129,108,70},cream={229,219,190},eye={56,207,178}}
 local function build(spec,facing,data)
  local scene={version=2,parts={},groups={},mirrors={},textures={}}
  local B={};local group;local front=facing=='S'
  local origin={data.head[1]+data.head[3]/2,data.head[2]+data.head[3]/2}
  function B.xyz(q)
   local u,v,z=q[1]-origin[1],q[2]-origin[2],q[3]
   return {x=(front and -1 or 1)*(u+z/2),y=(front and 1 or -1)*(v+z/2),z=z}
  end
  function B.group(name,pivot)
   group=spec.id..'-g'..(#scene.groups+1)
   scene.groups[#scene.groups+1]={id=group,name=name,pivot=pivot and B.xyz(pivot)}
  end
  function B.part(name,kind,p,sx,sy,sz,color)
   local c=C[color] or color;local a=S.part(kind,#scene.parts+1)
   a.id=spec.id..'-p'..(#scene.parts+1);a.group=group;a.name=name
   a.x,a.y,a.z=p.x,p.y,p.z;a.sx,a.sy,a.sz=sx,sy,sz;a.color=pc.rgba(c[1],c[2],c[3],255)
   scene.parts[#scene.parts+1]=a;return a
  end
  function B.at(name,kind,q,sx,sy,sz,color) return B.part(name,kind,B.xyz(q),sx,sy,sz,color) end
  function B.ball(name,q,sx,sy,sz,color) return B.at(name,'Sphere',q,sx,sy,sz,color) end
  function B.box(name,q,sx,sy,sz,color) return B.at(name,'Cube',q,sx,sy,sz,color) end
  function B.localPart(name,kind,base,dx,dy,dz,sx,sy,sz,color)
   local p=B.xyz(base);p.x=p.x+dx;p.y=p.y+dy;p.z=p.z+dz
   return B.part(name,kind,p,sx,sy,sz,color)
  end
  function B.rodWorld(name,a,b,w,color,kind,depth)
   local dx,dy,dz=b.x-a.x,b.y-a.y,b.z-a.z;local length=math.sqrt(dx*dx+dy*dy+dz*dz)
   local p=B.part(name,kind or 'Cylinder',{x=(a.x+b.x)/2,y=(a.y+b.y)/2,z=(a.z+b.z)/2},w,depth or w,length,color)
   p.ry=math.deg(math.acos(dz/length));p.rz=math.deg(math.atan(dy,dx));return p
  end
  function B.rod(name,a,b,w,color,kind,depth) return B.rodWorld(name,B.xyz(a),B.xyz(b),w,color,kind,depth) end
  function B.lineLocal(name,base,a,b,w,color)
   local p=B.xyz(base)
   return B.rodWorld(name,{x=p.x+a[1],y=p.y+a[2],z=p.z+a[3]},
    {x=p.x+b[1],y=p.y+b[2],z=p.z+b[3]},w,color)
  end
  function B.taper(name,q,sx,sy,sz,color,low,high)
   local a=B.box(name,q,sx,sy,sz,color)
   a.loft={axis='Z',sections={
    {t=-.5,left=-low/2,right=low/2,bottom=-.5,top=.5,bevel=.16,crown=0},
    {t=.5,left=-high/2,right=high/2,bottom=-.5,top=.5,bevel=.16,crown=0}}}
   return a
  end
  function B.head(skeleton)
   local h=data.head
   if skeleton and front then h={h[1],h[2]-2,h[3]} end
   B.group(skeleton and 'Skull / turquoise band / neck bones' or 'Head / visible face / neck',h)
   B.localPart('Neck','Cylinder',h,0,0,-5,4.5,4.5,6,skeleton and 'bone' or 'skinDark')
   B.ball(skeleton and 'Skull cranium' or 'Broad head',h,9,8.5,10,skeleton and 'bone' or 'skin')
   B.localPart('Jaw','Cube',h,0,2,-3.4,7,6,3.5,skeleton and 'bone' or 'skin')
   if skeleton then
    for _,s in ipairs({-1,1}) do
     B.localPart('Dark eye socket','Sphere',h,s*2,3.9,1,2.5,1.5,3,'black')
     B.localPart('Cheekbone','Sphere',h,s*3.5,3.2,-1.4,2.6,2.6,2.5,'bone')
    end
    B.localPart('Turquoise eye band','Cube',h,0,4.7,1,8.5,1,1.7,'eye')
    B.localPart('Nose cavity','Sphere',h,0,4.3,-1.4,1.7,1,2,'black')
    B.localPart('Teeth shadow','Cube',h,0,5,-3.7,5.5,.6,1.4,'boneDark')
    for i=-1,1 do B.localPart('Skull teeth','Cube',h,i*1.7,5.4,-3.5,1.1,.7,1.5,'white') end
   else
    B.localPart('Nose highlight','Sphere',h,0,4.6,-.6,2.3,2.3,2.8,'skinLight')
    for _,s in ipairs({-1,1}) do
     B.localPart('Ear','Sphere',h,s*4.2,0,-.5,2,2.5,3,'skin')
     B.localPart('Shaded brow','Cube',h,s*2,4,1.8,2.4,.8,1.1,'darkBrown')
    end
    B.localPart('Mouth','Cube',h,0,5,-3,2.8,.7,.8,'skinDark')
   end
  end
  function B.hat(captain)
   local h=data.head;local width=captain and 20 or 11.5
   local color=captain and 'greenDark' or 'brown';local trim=captain and 'gold' or 'tan'
   B.group('Hat / solid folded brim / raised crown',h)
   local base=B.xyz(h);base.x=base.x-1.2;base.y=base.y-(spec.id=='quartermaster' and front and 3 or 1);base.z=base.z+5
   local brim=B.part('Continuous folded hat brim','Cube',base,width,captain and 11 or 8,5,color)
   brim.loft={axis='X',sections={
    {t=-.5,left=-.3,right=.3,bottom=.08,top=.42,bevel=.12,crown=0},
    {t=-.2,left=-.5,right=.5,bottom=-.45,top=-.1,bevel=.1,crown=0},
    {t=.2,left=-.5,right=.5,bottom=-.45,top=-.1,bevel=.1,crown=0},
    {t=.5,left=-.3,right=.3,bottom=.12,top=.5,bevel=.12,crown=0}}}
   local crown=B.localPart('Raised tapered hat crown','Cube',h,-1,spec.id=='quartermaster' and front and -3 or -1,7,captain and 13 or 8,7,9,color)
   crown.loft={axis='Z',sections={
    {t=-.5,left=-.5,right=.5,bottom=-.5,top=.5,bevel=.18,crown=0},
    {t=.5,left=-.24,right=.24,bottom=-.3,top=.3,bevel=.1,crown=0}}}
   for _,side in ipairs({-1,1}) do
    B.lineLocal('Raised brim edge binding',h,{-width/2-1.2,side*2.5,7},
     {-width*.2-1.2,side*4-1,4.4},captain and 1.2 or .8,trim)
    B.lineLocal('Raised brim edge binding',h,{-width*.2-1.2,side*4-1,4.4},
     {width*.2-1.2,side*4-1,4.4},captain and 1.2 or .8,trim)
    B.lineLocal('Raised brim edge binding',h,{width*.2-1.2,side*4-1,4.4},
     {width/2-1.2,side*2.5,7.4},captain and 1.2 or .8,trim)
   end
   if captain then
    B.localPart('White captain plume','Sphere',h,-3,-1,front and 18 or 14,4,2.5,16,'white')
    B.localPart('Feather crown tip','Sphere',h,-4,-1,front and 25 or 21,2.7,2,5,'white')
   else
    B.localPart('Crown leather highlight','Sphere',h,-1,-1,9,3.5,4,1.7,'tan')
   end
  end
  function B.bandana()
   local h=data.head;B.group('Red wrapped bandana and tied ends',h)
   B.localPart('Bandana crown','Sphere',h,0,-.5,3.5,10,9,7,'red')
   B.localPart('Folded bandana edge','Cylinder',h,0,0,1.5,10,9,2,'redDark')
   B.localPart('Bandana highlight fold','Sphere',h,-2,0,5,6,6,2,'red')
   B.localPart('Rear knot','Sphere',h,0,-5,1,3,3,3,'redDark')
   B.lineLocal('Hanging bandana tail',h,{1,-5,1},{3,-6,-4},2,'red')
  end
  function B.belt(width,depth,sash)
   B.group('Belt / buckle / waist cloth',data.waist)
   if sash then B.ball('Red waist sash',data.waist,width+1,depth+1,4,'red') end
   B.at('Wide leather belt','Cylinder',data.waist,width,depth,2.3,'darkBrown')
   B.localPart('Brass belt buckle','Cube',data.waist,0,depth/2+.7,0,3.5,1.3,2.8,'gold')
   B.localPart('Buckle dark inset','Cube',data.waist,0,depth/2+1.5,0,1.5,.5,1.2,'darkBrown')
   if sash then B.localPart('Hanging red sash','Cube',data.waist,2,3,-4,3,2,6,'redDark') end
  end
  function B.legs(skeleton,stripes)
   B.group(skeleton and 'Leg bones and boot remnants' or 'Bent legs / breeches / boots',data.waist)
   for i,leg in ipairs(data.legs) do
    local hip,knee=leg[1],leg[2];local foot={leg[3][1],leg[3][2]-1,leg[3][3]};local c=stripes and 'cream' or 'darkBrown'
    if skeleton then
     B.rod('Exposed femur',hip,knee,2.3,'bone')
     B.ball('Bony knee',knee,3,3,3,'bone')
     B.rod('Tibia',knee,foot,1.8,'bone')
    else
     B.rod('Full breeches thigh',hip,knee,spec.id=='cutthroat' and 6.2 or 7.2,c)
     B.ball('Bent knee',knee,5.5,5.5,5.5,c)
     B.rod('Trouser calf',knee,foot,4.3,c)
     if stripes then
      local a,b=B.xyz(hip),B.xyz(knee)
      for _,s in ipairs({-1,1}) do
       B.rodWorld('Off-white breeches panel',{x=a.x+s*1.8,y=a.y+3.6,z=a.z},
        {x=b.x+s*1.8,y=b.y+3.6,z=b.z},1.8,'red')
       B.rodWorld('Rear breeches panel',{x=a.x+s*1.8,y=a.y-3.6,z=a.z},
        {x=b.x+s*1.8,y=b.y-3.6,z=b.z},1.8,'red')
      end
     end
    end
    B.localPart('Boot shaft','Cylinder',foot,0,-.6,1.5,4.4,4.5,4,spec.id=='cutthroat' and 'black' or 'brown')
    B.localPart('Folded boot cuff','Cylinder',foot,0,-.6,3.5,5,5,1.4,spec.id=='cutthroat' and 'darkBrown' or 'tan')
    B.localPart('Boot toe','Sphere',foot,0,0,0,4.8,5,2.6,spec.id=='cutthroat' and 'black' or 'darkBrown')
   end
  end
  function B.arm(name,a,sleeve,skeleton,heavy)
   local shoulder,elbow,hand=a[1],a[2],a[3]
   local width=skeleton and 2.2 or heavy and 6.2 or 4.6
   local color=skeleton and 'bone' or 'skin'
   B.group(name,shoulder)
   B.ball('Shoulder muscle',shoulder,width+1,width+1,width+1,sleeve or color)
   B.rod('Upper arm',shoulder,elbow,width,color)
   if sleeve then
    local p,q=B.xyz(shoulder),B.xyz(elbow)
    B.rodWorld('Cloth short sleeve',p,{x=(p.x+q.x)/2,y=(p.y+q.y)/2,z=(p.z+q.z)/2},width+1.5,sleeve)
   end
   B.ball('Bent elbow',elbow,width,width,width,color)
   B.rod('Forearm',elbow,hand,width*.8,color)
   if skeleton then
    local p,q=B.xyz(elbow),B.xyz(hand)
    B.rodWorld('Separate forearm bone',{x=p.x+1.5,y=p.y,z=p.z},{x=q.x+1.5,y=q.y,z=q.z},1,'bone')
   end
   local cuff={};local along=spec.id=='cutthroat' and .55 or .22
   for j=1,3 do cuff[j]=hand[j]*(1-along)+elbow[j]*along end
   B.ball('Wrist cuff',cuff,width*.8,3.5,3.5,spec.id=='cutthroat' and 'red' or 'brown')
   B.localPart('Hand and knuckles','Sphere',hand,0,1,-.5,skeleton and 3 or width*.85,3.5,3.5,color)
  end
  function B.sword(name,hand,tip,wide)
   B.group(name,hand)
   local a,b=B.xyz(hand),B.xyz(tip)
   local dx,dy,dz=b.x-a.x,b.y-a.y,b.z-a.z
   local start={x=a.x+dx*.12,y=a.y+dy*.12,z=a.z+dz*.12}
   B.rodWorld('Leather sword grip',{x=a.x-dx*.1,y=a.y-dy*.1,z=a.z-dz*.1},start,2,'brown')
   B.rodWorld('Brass crossguard',{x=a.x-3,y=a.y,z=a.z},{x=a.x+3,y=a.y,z=a.z},1.6,'gold')
   B.rodWorld('Broad steel blade',start,b,wide and 3.2 or 2.8,'steel','Cube',1.9)
   B.rodWorld('Bright steel cutting edge',{x=start.x+.8,y=start.y-.2,z=start.z},{x=b.x+.8,y=b.y-.2,z=b.z},1.1,'white')
  end
  B.head(spec.id=='quartermaster')
  if spec.id=='marauder' then B.bandana() else B.hat(spec.id=='corsair') end
  B.legs(spec.id=='quartermaster',spec.id=='buccaneer')
  B.group('Torso and clothing',data.torso)
  if spec.id=='quartermaster' then
   B.localPart('Green vest back','Cube',data.torso,0,-3.5,0,11.5,2.2,12,'greenDark')
   for _,s in ipairs({-1,1}) do
    B.localPart('Open green vest panel','Cube',data.torso,s*5,0,0,3.2,8,14,'green')
    for z=-4,4,3 do
     B.lineLocal('Exposed curved rib',data.torso,{s*.8,4,z},{s*4.8,1,z+.6},1.6,'bone')
    end
   end
   B.lineLocal('Breastbone',data.torso,{0,4,-4},{0,4,5},1.4,'bone')
   for z=4,7,3 do B.localPart('Back vertebra','Cube',data.torso,0,-5,z,2.2,1.5,1.6,'bone') end
  else
   local color=spec.id=='cutthroat' and 'black' or spec.id=='corsair' and 'coat' or spec.id=='buccaneer' and 'green' or 'teal'
   local width=spec.id=='cutthroat' and 16 or spec.id=='corsair' and 16 or spec.id=='buccaneer' and 13 or 12
   local depth=spec.id=='cutthroat' and 10.5 or spec.id=='buccaneer' and 8 or spec.id=='marauder' and 8.5 or 10.5
   B.taper('Broad compact torso',data.torso,width,depth,spec.id=='marauder' and 13 or spec.id=='buccaneer' and 12 or 15,color,.82,1)
   if spec.id=='cutthroat' then
    for _,s in ipairs({-1,1}) do
     B.localPart('Exposed chest','Sphere',data.torso,s*3,5,3.8,5.8,3.8,5.5,'skin')
     B.localPart('Leather lapel','Cube',data.torso,s*5.5,6.2,1.4,2.4,1.7,9,'brown')
    end
   elseif spec.id=='corsair' then
    B.group('Long coat / red hem / brass fasteners',data.waist)
    B.taper('Long coat red lining',data.tail,front and 15 or 18,front and 10 or 12,14,'redDark',1,.78)
    B.localPart('Charcoal coat skirt','Cube',data.tail,0,0,.9,front and 14 or 17,front and 10.5 or 12.5,13,'coat')
    for _,s in ipairs({-1,1}) do
     B.lineLocal('Gold coat braid',data.torso,{s*4,6,-7},{s*6,6,6},1.1,'gold')
     for z=-4,5,3 do B.localPart('Gold coat button','Sphere',data.torso,s*2,6.2,z,1.5,1.1,1.5,'gold') end
     B.lineLocal('Long coat fold',data.tail,{s*4,-6.8,-5},{s*3,-6.8,6},1.4,'fold')
    end
    B.lineLocal('Curved back seam / left',data.torso,{-7,-5.8,3},{0,-6,-1},1.2,'fold')
    B.lineLocal('Curved back seam / right',data.torso,{0,-6,-1},{7,-5.8,3},1.2,'fold')
   elseif spec.id=='buccaneer' then
    B.localPart('White neck cloth','Sphere',data.head,0,0,-5,7,7,2.2,'cream')
    B.lineLocal('Diagonal leather baldric',data.torso,{-5,5.7,6},{4,5.7,-6},2,'brown')
   else
    B.localPart('Reinforced gray hip garment','Sphere',data.waist,0,0,-2,13,9,7,'steel')
    B.localPart('Small back equipment fitting','Cube',data.torso,0,-6,4,5,2.5,3.5,'steel')
    B.localPart('Dark back fitting strap','Cube',data.torso,0,-6.8,2.5,6,1,1.2,'black')
   end
  end
  B.belt(spec.id=='cutthroat' and 16 or 14,10,spec.id=='quartermaster')
  for i,a in ipairs(data.arms) do
   B.arm(i==1 and 'Left arm and hand' or 'Right arm and hand',a,spec.id=='buccaneer' and 'greenLight' or nil,
    spec.id=='quartermaster',spec.id=='cutthroat')
  end
  if spec.id=='cutthroat' then
   B.group('Studded leather shoulder harness',data.torso)
   for i,a in ipairs(data.arms) do
    B.ball('Shoulder leather pad',a[1],7,7,3,'darkBrown')
    local q=B.xyz(a[1])
    for j=-1,1 do B.part('Steel shoulder stud','Sphere',{x=q.x+j*2,y=q.y-.5,z=q.z+2},1.8,1.8,2.5,'white') end
   end
   local collar={{-4,-3,-5},{-3,-4,-7},{0,-5,-8},{3,-4,-7},{4,-3,-5}}
   for i,q in ipairs(collar) do
    B.localPart('Bright stud on curved neck harness','Sphere',data.head,q[1],q[2],q[3],1.7,1.7,2.2,'white')
    if i>1 then B.lineLocal('Curved leather neck harness',data.head,collar[i-1],q,2.4,'black') end
   end
   B.lineLocal('Gold belt edge',data.waist,{-6,6,-1},{6,6,-1},1.3,'gold')
   for _,leg in ipairs(data.legs) do
    B.ball('Pale reinforced thigh panel',{leg[1][1]+1,leg[1][2]+2,leg[1][3]+1},4.8,2,5,'steel')
   end
  elseif spec.id=='corsair' then
   B.group('Red and gold epaulettes',data.torso)
   for _,a in ipairs(data.arms) do
    B.ball('Epaulette brass rim',a[1],8.5,7,3,'gold')
    B.localPart('Epaulette red top','Sphere',a[1],0,0,1.1,6.5,5.2,2.5,'red')
    B.lineLocal('Epaulette hanging gold fringe',a[1],{-3,3,0},{3,3,-1},1.5,'gold')
   end
   for i,tip in ipairs(data.tips) do B.sword(i==1 and 'Left long cutlass' or 'Right long cutlass',data.arms[i][3],tip,true) end
  elseif spec.id=='quartermaster' then
   for i,tip in ipairs(data.tips) do B.sword(i==1 and 'Left short boarding blade' or 'Right short boarding blade',data.arms[i][3],tip,false) end
  elseif spec.id=='buccaneer' then
   B.group('Single flintlock firearm',data.arms[2][3])
   local h=data.gun[1];local tip=data.gun[2]
   B.rod('Wooden firearm stock',h,tip,3.5,'brown')
   B.rod('Dark steel barrel',{h[1],h[2]-.8,h[3]+1.1},{tip[1],tip[2]-.8,tip[3]+1.1},2.1,'black')
   B.ball('Steel muzzle band',tip,2.7,2.7,2.7,'steel')
   B.ball('Dark muzzle opening',{tip[1]+.5,tip[2],tip[3]+.2},1.8,1.8,1.8,'black')
  else
   B.group('Wooden boarding pick with narrow hooked steel head',data.arms[1][3])
   local a,b=data.pole[1],data.pole[2]
   B.rod('Weathered wooden shaft',a,b,2.2,'tan')
   local hook=data.hook
   for i=1,#hook-1 do B.rod('Narrow hooked steel head',hook[i],hook[i+1],2.1,'steel') end
   B.rod('Bright pick edge',hook[1],hook[2],1,'white')
  end
  for _,p in ipairs(scene.parts) do p.rx=p.rx%360;p.ry=p.ry%360;p.rz=p.rz%360 end
  local valid,why=S.scene(scene);assert(valid,spec.id..' '..facing..': '..tostring(why)..' / '..#scene.parts)
  return valid
 end
 local definitions={
  {id='cutthroat',name='Pirate Cutthroat',S={head={9,10,33},torso={16,14,23},waist={16,19,16},
   legs={{{13,21,14},{13,24,8},{16,27,2}},{{21,21,14},{25,24,8},{28,27,2}}},
   arms={{{10,12,28},{5,14,23},{4,15,18}},{{19,8,29},{25,11,24},{28,15,19}}}},
   N={head={12,8,33},torso={16,18,23},waist={18,22,16},
   legs={{{16,23,14},{17,26,8},{18,28,2}},{{23,23,14},{27,25,8},{29,28,2}}},
   arms={{{8,16,28},{8,20,23},{11,22,18}},{{21,15,29},{25,19,24},{27,22,19}}}}},
  {id='corsair',name='Pirate Corsair',S={head={14,16,34},torso={22,23,24},waist={23,28,16},tail={25,29,10},
   legs={{{22,29,14},{24,32,8},{27,34,2}},{{29,29,14},{31,32,8},{33,35,2}}},
   arms={{{17,18,30},{13,21,24},{10,23,18}},{{27,12,30},{30,18,24},{33,22,19}}},tips={{13,43,0},{35,36,4}}},
   N={head={17,17,34},torso={25,24,24},waist={26,29,16},tail={26,29,10},
   legs={{{23,30,14},{26,34,8},{28,36,2}},{{30,30,14},{33,34,8},{35,36,2}}},
   arms={{{18,21,30},{17,23,25},{19,25,22}},{{28,17,30},{33,20,25},{35,23,22}}},tips={{10,5,48},{37,2,54}}}},
  {id='buccaneer',name='Pirate Buccaneer',S={head={9,10,31},torso={17,15,22},waist={17,21,15},
   legs={{{15,22,13},{15,25,8},{18,29,2}},{{23,23,13},{25,26,8},{29,29,2}}},
   arms={{{11,13,26},{9,17,22},{14,19,18}},{{20,10,27},{25,13,22},{28,15,19}}},gun={{25,15,20},{29,15,21}}},
   N={head={19,8,31},torso={24,17,22},waist={25,22,15},
   legs={{{24,24,13},{24,26,8},{27,29,2}},{{32,24,13},{35,26,8},{38,29,2}}},
   arms={{{17,16,26},{12,15,22},{8,12,19}},{{29,14,27},{33,18,22},{35,21,19}}},gun={{9,12,20},{2,8,24}}}},
  {id='marauder',name='Pirate Marauder',S={head={21,9,30},torso={30,13,21},waist={31,19,14},
   legs={{{30,21,12},{32,24,7},{33,29,2}},{{37,21,12},{40,24,7},{42,29,2}}},
   arms={{{26,8,26},{23,12,22},{16,18,17}},{{34,10,26},{39,13,22},{39,17,17}}},
   pole={{4,6,34},{26,28,3}},hook={{4,2,40},{3,5,34},{2,12,28},{5,14,27}}},
   N={head={9,22,30},torso={17,31,21},waist={20,36,14},
   legs={{{18,37,12},{19,40,7},{19,43,2}},{{26,37,12},{29,39,7},{30,43,2}}},
   arms={{{12,27,26},{16,28,22},{19,27,17}},{{20,25,26},{22,22,22},{23,19,19}}},
   pole={{10,10,38},{32,30,5}},hook={{11,2,54},{9,3,49},{8,9,39},{11,9,38}}}},
  {id='quartermaster',name='Pirate Quartermaster',S={head={19,12,32},torso={25,17,23},waist={29,23,16},
   legs={{{27,25,14},{30,29,8},{32,35,2}},{{35,25,14},{39,29,8},{43,35,2}}},
   arms={{{20,13,28},{16,18,23},{11,21,18}},{{29,12,28},{35,17,23},{36,23,18}}},tips={{2,13,31},{28,15,31}}},
   N={head={21,8,32},torso={25,20,23},waist={28,25,16},
   legs={{{26,27,14},{29,31,8},{31,35,2}},{{34,27,14},{39,30,8},{42,34,2}}},
   arms={{{20,16,28},{15,15,23},{10,11,21}},{{30,15,28},{34,14,23},{36,11,21}}},tips={{2,2,37},{28,2,37}}}},
 }
 for _,d in ipairs(definitions) do
  local spec={id=d.id,name=d.name,poses={}}
  for _,facing in ipairs({'S','N'}) do spec.poses[facing]={scene=build(spec,facing,d[facing]),landmarks=S.copy(d[facing]),origin={d[facing].head[1]+d[facing].head[3]/2,d[facing].head[2]+d[facing].head[3]/2}} end
  specs[#specs+1]=spec
 end
 return specs
end
