from PIL import Image, ImageDraw, ImageFont
from pathlib import Path
import math, json, zipfile
root=Path(__file__).resolve().parents[4]
output=root/'build'/'kraken-tentacles'
font_path='segoeui.ttf'
try:
 title=ImageFont.truetype(font_path,24);small=ImageFont.truetype(font_path,15)
except OSError:
 title=small=ImageFont.load_default()
W,H=820,460
sequence=[]
sequence_durations=[]
for clip in ['idle','attack']:
 files=sorted((output/'frames'/('spiral-'+clip)).glob('*.png'))
 assert files,'Run the native Surface Creator export first.'
 frames=[]
 for index,file in enumerate(files):
  duration=2.4 if clip=='idle' else 1.8
  t=index*duration/(len(files) if clip=='idle' else len(files)-1)
  im=Image.new('RGB',(W,H),'#143540');d=ImageDraw.Draw(im)
  d.text((28,22),'KRAKEN TENTACLE / '+('IDLE RATTLE' if clip=='idle' else 'DIRECTIONAL SNAP'),font=title,fill='#e8d0e7')
  d.text((28,58),'Surface Creator geometry / Tibia P45 / original Kraken palette',font=small,fill='#90b3bd')
  for row in range(7):
   y=110+row*45
   pts=[(x,y+math.sin(x*.025+row+t)*2) for x in range(0,W,8)]
   d.line(pts,fill='#28505a',width=1)
  d.ellipse((174,320,260,351),outline='#5b8c92',width=1)
  source=Image.open(file).convert('RGBA').resize((1152,1152),Image.Resampling.NEAREST)
  im.paste(source,(220-576,330-576),source)
  d=ImageDraw.Draw(im)
  if clip=='attack' and 1.08<=t<=1.75:
   age=t-1.08
   for x in [430,575,720]:
    radius=12+age*90
    d.ellipse((x-radius,330-radius*.22,x+radius,330+radius*.22),outline='#b3e2de',width=2)
    for i in range(8):
     a=i*2.399;xx=x+math.cos(a)*age*100;yy=330+math.sin(a)*age*20-math.sin(age/.7*math.pi)*(24+i%3*12)
     d.rectangle((xx,yy,xx+2,yy+5),fill='#d7f0eb')
  d.text((28,H-40),'28 bend segments / two sucker rows / planted root / rotatable through 360 degrees',font=small,fill='#90b3bd')
  frames.append(im)
 durations=[round((i+1)*duration/len(frames)*100)*10-round(i*duration/len(frames)*100)*10 for i in range(len(frames))]
 path=output/f'kraken-tentacle-{clip}.gif'
 frames[0].save(path,save_all=True,append_images=frames[1:],duration=durations,loop=0,disposal=2,optimize=False)
 sequence.extend(frames)
 sequence_durations.extend(durations)
 print(path)
sequence[0].save(output/'kraken-tentacle-demo.gif',save_all=True,append_images=sequence[1:],duration=sequence_durations,loop=0,disposal=2,optimize=False)
# Side-by-side still at an identical model-unit scale.
lineup=Image.new('RGB',(1440,560),'#143540');d=ImageDraw.Draw(lineup)
d.text((28,20),'THREE KRAKEN TENTACLES / TIBIA P45',font=title,fill='#e8d0e7')
for i,(variant,label) in enumerate([('spiral','Spiral crown'),('serpent','Serpent rise'),('hook','Hooked lash')]):
 source=Image.open(output/'frames'/f'{variant}-idle'/'001.png').convert('RGBA').resize((1536,1536),Image.Resampling.NEAREST)
 lineup.paste(source,(i*480+350-768,440-768),source)
 d.ellipse((i*480+310,430,i*480+390,453),outline='#5b8c92')
 d.text((i*480+36,494),label,font=title,fill='#e0d2df')
lineup.save(output/'tentacle-lineup.png',optimize=True)
manifest=json.loads((root/'mods/tibia-pirates/fishing/assets/kraken-tentacles/manifest.json').read_text())
assert len(manifest['models'])==3
native=json.loads((output/'native-validation.json').read_text())
assert native['recipes']==3 and native['sourceFrames']==24 and native['animationFrames']==156
archive=output/'kraken-tentacles.zip'
with zipfile.ZipFile(archive,'w',compression=zipfile.ZIP_DEFLATED,compresslevel=9) as pack:
 for file in sorted((output/'native').glob('*.aseprite')):pack.write(file,'native/'+file.name)
 for file in sorted((root/'mods/tibia-pirates/fishing/assets/kraken-tentacles').glob('*')):
  if file.is_file():pack.write(file,'models/'+file.name)
 for file in sorted(output.glob('*-poses.json')):pack.write(file,'animations/'+file.name)
 for name in ['kraken-tentacle-idle.gif','kraken-tentacle-attack.gif','kraken-tentacle-demo.gif','tentacle-lineup.png']:
  pack.write(output/name,'previews/'+name)
 for name in ['tentacle-animation.mjs','tentacle-preview.mjs']:
  source=(root/'mods/tibia-pirates/fishing/src'/name).read_text(encoding='utf-8')
  pack.writestr('rig/'+name,source.replace('../../naval/src/surface-chain.mjs','./surface-chain.mjs'))
 pack.write(root/'mods/tibia-pirates/naval/src/surface-chain.mjs','rig/surface-chain.mjs')
 pack.write(output/'native-validation.json','validation.json')
 for name in ['animator-preview.jpg','verification.json']:
  if (output/name).is_file():pack.write(output/name,'review/'+name)
 pack.write(root/'mods/tibia-pirates/fishing/assets/kraken-tentacles/README.md','README.md')
with zipfile.ZipFile(archive) as pack:
 assert pack.testzip() is None
 assert len([p for p in pack.namelist() if p.endswith('.aseprite')])==9
print(str(archive)+' / nine native files verified')
