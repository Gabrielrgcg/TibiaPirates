export const CONTROLS_KEY='pirates.world.controls.v1',ACTIONS_KEY='pirates.world.actions.v1';
const common={interact:['KeyF'],secondary:['KeyG'],attackClosest:['Tab'],nextTarget:[],previousTarget:['Shift+Tab'],attack:['KeyX'],chase:['KeyR'],camera:['KeyC'],map:['KeyM'],backpack:['KeyB'],character:['KeyI'],skills:['KeyK'],spells:['KeyP'],quests:['KeyJ'],vessel:['KeyV'],chat:['Enter'],escape:['Escape'],run:['ShiftLeft','ShiftRight'],jump:['Space'],dive:['KeyZ']};
export const DIRECTION_ACTIONS=Object.freeze(['north','south','east','west','northWest','northEast','southWest','southEast']);
const held=new Set([...DIRECTION_ACTIONS,'turnLeft','turnRight','run','jump','dive']);
const slotKeys=Array.from({length:12},(_,i)=>['Digit'+((i+1)%10),'Minus','Equal'][i<10?0:i-9]);
export const ACTION_LABELS={north:'Forward / north',south:'Backward / south',west:'Strafe left / west',east:'Strafe right / east',northWest:'Northwest',northEast:'Northeast',southWest:'Southwest',southEast:'Southeast',turnLeft:'Turn left',turnRight:'Turn right',interact:'Interact / leave station',secondary:'Station action',attackClosest:'Attack closest hostile',nextTarget:'Next hostile',previousTarget:'Previous hostile',attack:'Start / stop attack',chase:'Stand / chase',camera:'Change view',map:'World map',backpack:'Backpack',character:'Character',skills:'Skills',spells:'Spells',quests:'Quests',vessel:'Vessel',chat:'Chat',escape:'Cancel / menu',run:'Run',jump:'Jump / swim up',dive:'Swim down'};
export function defaultControls(){
 const p45={...structuredClone(common),north:['KeyW','ArrowUp','Numpad8'],south:['KeyS','ArrowDown','Numpad2'],west:['KeyA','ArrowLeft','Numpad4'],east:['KeyD','ArrowRight','Numpad6'],northWest:['Numpad7'],northEast:['Numpad9'],southWest:['Numpad1'],southEast:['Numpad3']};
 const third={...structuredClone(common),north:['KeyW','ArrowUp'],south:['KeyS','ArrowDown'],west:['KeyA'],east:['KeyD'],turnLeft:['KeyQ','ArrowLeft'],turnRight:['KeyE','ArrowRight']};
 for(let i=1;i<=12;i++){p45['slot'+i]=['F'+i];third['slot'+i]=[slotKeys[i-1],'F'+i];}
 return {version:2,p45,third,sensitivity:1,invertY:false};
}
export function readControls(raw){
 try{const v=typeof raw==='string'?JSON.parse(raw):raw,d=defaultControls();if(![1,2].includes(v?.version))return d;
  const saved=structuredClone(v);
  if(saved.version===1){
   for(const mode of ['p45','third']){
    const profile=saved[mode];
    if(!Array.isArray(profile?.nextTarget))return d;
    const usesDefault=profile.nextTarget.includes('Tab');
    profile.attackClosest=usesDefault?['Tab']:[];
    if(usesDefault)profile.nextTarget=profile.nextTarget.filter(code=>code!=='Tab');
   }
  }
  for(const mode of ['p45','third']){
   const profile=saved[mode];
   if(!profile||Object.keys(profile).some(k=>!Object.hasOwn(d[mode],k)))return d;
   if(!Object.hasOwn(profile,'dive')){
    const taken=Object.values(profile).some(keys=>Array.isArray(keys)&&keys.includes('KeyZ'));
    profile.dive=taken?[]:['KeyZ'];
   }
   const seen=new Set();
   for(const action of Object.keys(d[mode])){
    const codes=profile[action];
    if(!Array.isArray(codes)||codes.length>8||codes.some(c=>typeof c!=='string'||c.length>60||!c||seen.has(c)))return d;
    codes.forEach(c=>seen.add(c));
   }
   d[mode]=profile;
  }
  d.sensitivity=Number.isFinite(v.sensitivity)?Math.max(.1,Math.min(4,v.sensitivity)):1;d.invertY=v.invertY===true;return d;
 }catch{return defaultControls();}
}
export function keyChord(e){const parts=[];if(e.ctrlKey)parts.push('Ctrl');if(e.altKey)parts.push('Alt');if(e.metaKey)parts.push('Meta');if(e.shiftKey&&e.code!=='ShiftLeft'&&e.code!=='ShiftRight')parts.push('Shift');return [...parts,e.code].join('+');}
export function bindingAction(config,mode,e){
 if(e.typing)return null;const chord=keyChord(e),profile=config[mode];
 let action=Object.keys(profile).find(a=>profile[a].includes(chord));
 if(!action&&!e.ctrlKey&&!e.altKey&&!e.metaKey)action=Object.keys(profile).find(a=>profile[a].includes(e.code));
 if(!action&&mode==='p45'&&e.ctrlKey&&!e.altKey&&!e.metaKey)action=DIRECTION_ACTIONS.find(a=>profile[a]?.includes(e.code));
 return action&&(!e.repeat||held.has(action))?action:null;
}
export function rebind(config,mode,action,chord){
 if(!Object.hasOwn(config[mode]??{},action))throw Error('Unknown control.');
 if(typeof chord!=='string'||chord.length>60)throw Error('Invalid key.');
 const other=Object.keys(config[mode]).find(a=>a!==action&&config[mode][a].includes(chord));if(chord&&other)throw Error('Key already assigned to '+(ACTION_LABELS[other]??other)+'.');
 const next=structuredClone(config);next[mode][action]=chord?[chord]:[];return next;
}
export function heldMovement(config,mode,keys,{both=false}={}){
 const profile=config[mode],pressed=part=>part==='Ctrl'?keys.has('ControlLeft')||keys.has('ControlRight'):part==='Shift'?keys.has('ShiftLeft')||keys.has('ShiftRight'):part==='Alt'?keys.has('AltLeft')||keys.has('AltRight'):part==='Meta'?keys.has('MetaLeft')||keys.has('MetaRight'):keys.has(part),has=a=>(profile[a]??[]).some(code=>code.split('+').every(pressed));
 let forward=Number(has('north')||has('northWest')||has('northEast')||both)-Number(has('south')||has('southWest')||has('southEast'));
 let right=Number(has('east')||has('northEast')||has('southEast'))-Number(has('west')||has('northWest')||has('southWest'));
 let face=null;const control=keys.has('ControlLeft')||keys.has('ControlRight');if(mode==='p45'&&control&&(forward||right)){face=Math.atan2(forward,right);forward=right=0;}
 const length=Math.max(1,Math.hypot(forward,right));return {forward:forward/length,right:right/length,face,turn:Number(has('turnRight'))-Number(has('turnLeft')),run:has('run'),jump:has('jump'),...(has('dive')?{dive:true}:{})};
}
export function migrateActions(saved,legacy={}){
 try{if(typeof saved==='string')saved=JSON.parse(saved);if(typeof legacy==='string')legacy=JSON.parse(legacy);if(Array.isArray(saved)&&saved.length===12)return saved.map(validAction);return Array.from({length:12},(_,i)=>validAction(legacy?.['f'+(i+1)]));}catch{return Array(12).fill(null);}
}
export function validAction(v){
 if(!v||typeof v!=='object')return null;
 if(typeof v.text==='string')return v.text.trim()&&v.text.length<=220&&!/[\u0000-\u001f\u007f]/.test(v.text)?{text:v.text,send:v.send===true}:null;
 const mode=['self','target','crosshair'].includes(v.mode)?{mode:v.mode}:{};
 if(typeof v.spell==='string'&&v.spell.length>0&&v.spell.length<=100)return {spell:v.spell,...mode};
 return (typeof v.type==='string'&&v.type.length>0&&v.type.length<=100||Number.isSafeInteger(v.type)&&v.type>0)?{type:v.type,...mode}:null;
}
export function escapeAction({drag=false,useWith=false,window=false,attacking=false,routing=false}={}){return drag||useWith?'cancel-gesture':window?'close-window':attacking||routing?'cancel-actions':'menu';}
export const bindingLabel=(c,mode,action)=>(c[mode][action]??[]).map(k=>k.replace(/Key|Digit/g,'').replace('Arrow','')).join(' / ')||'Unbound';
