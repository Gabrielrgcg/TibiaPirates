import test from 'node:test';
import assert from 'node:assert/strict';
import {defaultControls,readControls,bindingAction,rebind,heldMovement,migrateActions,escapeAction} from '../web/controls.mjs';
import {PointerGesture} from '../web/gestures.mjs';
test('Ctrl-facing follows rebound directions and consumes numpad browser shortcuts',()=>{const c=rebind(defaultControls(),'p45','north','KeyH');assert.equal(bindingAction(c,'p45',{code:'KeyH',ctrlKey:true}),'north');assert.equal(bindingAction(c,'p45',{code:'Numpad9',ctrlKey:true}),'northEast');assert.equal(bindingAction(c,'third',{code:'KeyW',ctrlKey:true}),null);});

test('profiles distinguish movement, facing, chat and action keys without browser repeats',()=>{
 const c=defaultControls();
 assert.equal(bindingAction(c,'p45',{code:'KeyF'}),'interact');
 assert.equal(bindingAction(c,'third',{code:'KeyE'}),'turnRight');
 assert.equal(bindingAction(c,'third',{code:'Digit1'}),'slot1');
 assert.equal(bindingAction(c,'p45',{code:'F12'}),'slot12');
 assert.equal(bindingAction(c,'third',{code:'KeyC',repeat:true}),null);
 assert.equal(bindingAction(c,'third',{code:'KeyF',typing:true}),null);
 const diagonal=heldMovement(c,'p45',new Set(['KeyW','KeyD']));
 assert(Math.abs(Math.hypot(diagonal.forward,diagonal.right)-1)<1e-9);
 assert.equal(heldMovement(c,'p45',new Set(['ArrowUp','ControlLeft'])).face,Math.PI/2);
 assert.equal(heldMovement(c,'third',new Set(['KeyE'])).turn,1);
 assert.equal(heldMovement(c,'third',new Set(),{both:true}).forward,1);
});
test('bindings are separately editable, reject conflicts and recover malformed preferences',()=>{
 const c=defaultControls();assert.throws(()=>rebind(c,'third','interact','KeyW'),/already/);
 const changed=rebind(c,'third','interact','KeyH');assert.equal(bindingAction(changed,'third',{code:'KeyH'}),'interact');
 const shifted=rebind(c,'third','north','Shift+KeyH');assert.equal(heldMovement(shifted,'third',new Set(['ShiftLeft','KeyH'])).forward,1);
 assert.equal(bindingAction(changed,'p45',{code:'KeyF'}),'interact');
 assert.deepEqual(readControls('{broken'),defaultControls());
 assert.deepEqual(readControls(JSON.stringify(changed)),changed);
 assert.equal(migrateActions(null,{f2:{type:2666},f12:{spell:'light'}})[11].spell,'light');
 assert.equal(escapeAction({drag:true,window:true,attacking:true}),'cancel-gesture');
 assert.equal(escapeAction({window:true,attacking:true}),'close-window');
 assert.equal(escapeAction({attacking:true}),'cancel-actions');
 assert.equal(escapeAction({}),'menu');
});
test('hotkeys retain bounded chat and targeting modes without accepting malformed saved actions',()=>{
 const values=Array(12).fill(null);values[0]={text:'Hello',send:true};values[1]={type:2120,mode:'crosshair'};values[2]={text:'x'.repeat(221),send:true};const result=migrateActions(values);assert.deepEqual(result[0],{text:'Hello',send:true});assert.equal(result[1].mode,'crosshair');assert.equal(result[2],null);
});
test('pointer clicks dispatch on release, movement crosses five CSS pixels and both-button gestures consume clicks',()=>{
 const g=new PointerGesture();assert.equal(g.down({button:2,x:10,y:10,mode:'third',hit:{kind:'creature',id:'rat'}}),null);
 assert.equal(g.move({x:14,y:10}).kind,'pending');
 assert.equal(g.up({button:2,x:14,y:10}).kind,'click');
 g.down({button:2,x:10,y:10,mode:'third'});assert.equal(g.move({x:15,y:10}).kind,'camera');assert.equal(g.up({button:2,x:15,y:10}).kind,'end');
 g.down({button:0,x:10,y:10,mode:'third',hit:{kind:'item',movable:true}});assert.equal(g.move({x:16,y:10}).kind,'item-drag');assert.equal(g.up({button:0,x:16,y:10}).kind,'drop');
 g.down({button:0,x:10,y:10,mode:'third'});assert.equal(g.down({button:2,x:10,y:10,mode:'third'}).kind,'both');assert.equal(g.both,true);assert.equal(g.up({button:2,x:10,y:10}).kind,'end');assert.equal(g.up({button:0,x:10,y:10}).kind,'end');
 g.down({button:0,x:10,y:10,mode:'p45'});assert.equal(g.down({button:2,x:10,y:10,mode:'p45'}).kind,'look');g.cancel();assert.equal(g.active,false);
 g.down({button:0,x:10,y:10,mode:'third'});assert.equal(g.syncButtons(3,{x:10,y:10})[0].kind,'both');assert.equal(g.both,true);g.syncButtons(1,{x:10,y:10});assert.equal(g.both,false);assert.equal(g.up({button:0,x:10,y:10}).kind,'end');
});
test('P45 world drags never rotate; 3D item drags win over left camera orbit',()=>{
 const g=new PointerGesture();g.down({button:2,x:0,y:0,mode:'p45'});assert.equal(g.move({x:30,y:30}).kind,'consumed');assert.equal(g.up({button:2,x:30,y:30}).kind,'end');
 g.down({button:0,x:0,y:0,mode:'third',hit:{movable:false}});const action=g.move({x:8,y:0});assert.equal(action.kind,'camera');assert.equal(action.turnCharacter,false);
});
import {WorldControls,interactionTarget} from '../web/game-controls.mjs';
test('the map binding closes the chart while movement is disabled',()=>{let closed=0;const c=Object.create(WorldControls.prototype);Object.assign(c,{renderer:{perspectiveActive:false,overview:true},root:{querySelectorAll:()=>[],querySelector:()=>null},config:defaultControls(),enabled:()=>false,chart:()=>closed++});c.keyDown({code:'KeyM',target:{closest:()=>false},preventDefault(){}});assert.equal(closed,1);});
test('turning in place cancels routing before sending the explicit facing input',()=>{let prevented=false;const sent=[],c=Object.create(WorldControls.prototype);Object.assign(c,{renderer:{perspectiveActive:false,walker:{cancelRoute(){}}},root:{querySelectorAll:()=>[],querySelector:()=>null},keys:new Set(['ControlLeft']),config:rebind(defaultControls(),'p45','north','KeyH'),enabled:()=>true,send:input=>sent.push(input)});c.keyDown({code:'KeyH',ctrlKey:true,target:{closest:()=>false},preventDefault(){prevented=true;}});assert(prevented);assert.equal(sent[0].cancelWalk,true);assert.equal(heldMovement(c.config,'p45',c.keys).face,Math.PI/2);});
test('a rebound cancel key closes the top dialog before gameplay input',()=>{let closed=false,focused=false;const c=Object.create(WorldControls.prototype),dialog={close(){closed=true;}};Object.assign(c,{renderer:{perspectiveActive:false},config:rebind(defaultControls(),'p45','escape','KeyH'),root:{querySelectorAll:()=>[dialog],querySelector:()=>dialog},canvas:{focus(){focused=true;}}});c.keyDown({code:'KeyH',target:{closest:()=>false},preventDefault(){}});assert.equal(closed,true);assert.equal(focused,true);});
test('inspect and Use With share actor, item and vessel-surface identities',()=>{const item={kind:'item',id:'map:one',uid:'root',location:{kind:'world',objectId:'map:one'}};assert.deepEqual(interactionTarget(item),item);assert.deepEqual(interactionTarget({kind:'surface',point:{x:1,y:2,z:.85},location:{kind:'ground',shipId:'ship',local:{x:0,y:0,z:.85}}}),{kind:'surface',point:{x:1,y:2,z:.85},shipId:'ship',local:{x:0,y:0,z:.85}});assert.deepEqual(interactionTarget({kind:'creature',id:'rat'}),{kind:'creature',id:'rat'});assert.equal(interactionTarget(null),null);});
test('actual click dispatch honours both profiles, modifiers, Battle rows and Use With',async()=>{
 const calls=[],c=Object.create(WorldControls.prototype),target={kind:'creature',id:'rat',point:{x:1,y:2,z:3}},surface={kind:'surface',point:{x:1,y:2,z:3,surfaceId:'floor'}};Object.assign(c,{renderer:{perspectiveActive:false,landClient:{world:{}},walker:{}},definitions:new Map(),getActor:()=>({terrainSupport:true}),getState:()=>({ships:[]}),primary:async h=>calls.push(['primary',h?.id]),inspect:async h=>calls.push(['look',h.id]),select:async h=>calls.push(['select',h?.id??null]),contextMenu:h=>calls.push(['menu',h.id]),send:h=>calls.push(['walk',h.landTarget]),dispatch:async h=>{calls.push(['command',h]);return {ok:true};}});
 await c.click({hit:target,button:2});assert.equal(calls.at(-1)[0],'primary');await c.click({hit:target,button:2,ctrlKey:true});assert.equal(calls.at(-1)[0],'menu');await c.click({hit:target,button:0,shiftKey:true});assert.equal(calls.at(-1)[0],'look');
 await c.click({hit:surface,button:0});assert.equal(calls.at(-1)[0],'walk');await c.click({hit:{...target,ui:'battle'},button:0});assert.equal(calls.at(-1)[0],'primary');c.renderer.perspectiveActive=true;await c.click({hit:target,button:0});assert.deepEqual(calls.at(-1),['select','rat']);await c.click({hit:surface,button:0});assert.deepEqual(calls.at(-1),['select',null]);await c.click({hit:{...target,ui:'battle'},button:0});assert.deepEqual(calls.at(-1),['select','rat']);
 c.useWith={uid:'rope'};await c.click({hit:target,button:0});assert.equal(calls.at(-1)[1].action,'use-with');assert.equal(calls.at(-1)[1].uid,'rope');assert.equal(c.useWith,null);
});

test('panel gestures never orbit or steer the world camera',()=>{const g=new PointerGesture();g.down({button:2,x:0,y:0,mode:'third',camera:false});assert.equal(g.move({x:20,y:0}).kind,'consumed');g.up({button:2,x:20,y:0});g.down({button:0,x:0,y:0,mode:'third',camera:false});g.down({button:2,x:0,y:0,mode:'third'});assert.equal(g.both,false);assert.equal(g.move({x:20,y:0}).kind,'consumed');});
import {WorldPicker} from '../web/picking.mjs';import {makeShip,shipObjects} from '../../naval/src/naval-core.mjs';
test('sprite picking refreshes reused CPU canvases only when their completed pose changes',()=>{let reads=0,alpha=255;const image={width:1,height:1,getContext:()=>({getImageData:()=>{reads++;return {data:new Uint8Array([0,0,0,alpha])};}})},picker=new WorldPicker({}),first={};assert.equal(picker.opaque(image,0,0,first),true);alpha=0;assert.equal(picker.opaque(image,0,0,first),true);assert.equal(reads,1);assert.equal(picker.opaque(image,0,0,{}),false);assert.equal(reads,2);});
test('foreground native pixels block actor selection while transparent holes preserve it',()=>{
 const image={width:32,height:32,getContext:()=>({getImageData:()=>({data:new Uint8Array(4096).fill(255)})})},manifest={origin:{x:0,y:0},drawOrder:{}},renderer={perspectiveActive:false,unit:32,camera:{zoom:1},project:()=>({x:0,y:0}),unproject:()=>({x:0,y:0}),landClient:{},nativeCoastView:{manifest},nativeFloorItems:[{floor:7,nativeOrder:{x:1,y:0,phase:0},covers:()=>true}]},appearance={native:{latest:new Map([['rat',{image,x:16,y:16}]])},sprites:{latest:new Map()}};
 const picker=new WorldPicker(renderer,{appearance});picker.entries=[{id:'rat',kind:'creature',point:{x:0,y:0,z:1.205}}];picker.actor={worldPosition:{x:0,y:0,z:1.205}};picker.surfaceAt=()=>({x:0,y:0,z:1.205});assert.equal(picker.pick(0,0).kind,'surface');renderer.nativeFloorItems[0].covers=()=>false;picker.cache=null;assert.equal(picker.pick(0,0).id,'rat');
});
test('P45 picks prepare only pointed item art and never select an unloaded actor',()=>{const prepared=[],image={width:32,height:32,getContext:()=>({getImageData:()=>({data:new Uint8Array(4096).fill(255)})})},types=new Map([[1,{width:1,height:1}],[2,{width:1,height:1}]]),renderer={perspectiveActive:false,unit:32,camera:{zoom:1},project:(x,y)=>({x,y}),unproject:()=>({x:0,y:0}),landClient:{}},picker=new WorldPicker(renderer,{appearance:{native:{latest:new Map(),sprites:{dat:{items:types}}},sprites:{latest:new Map()},raster:{x:80,y:80}},visuals:{images:new Map([[1,image]]),prepare:art=>prepared.push(art)}});picker.entries=[{id:'pointed-item',kind:'item',art:1,point:{x:0,y:0,z:0}},{id:'distant-item',kind:'item',art:2,point:{x:100,y:100,z:0}},{id:'unloaded-actor',kind:'creature',point:{x:0,y:0,z:0}}];picker.actor={worldPosition:{x:0,y:0,z:0}};picker.surfaceAt=()=>({x:0,y:0,z:0});assert.equal(picker.pick(0,0)?.id,'pointed-item');assert.deepEqual(prepared,[1]);});
test('native sprite elevation does not hide a reachable item on the same source floor',()=>{const p={x:0,y:0,z:1.205},picker=new WorldPicker({landClient:{},floorVisibility:{first:7,last:7,range:[7,7]}});picker.actor={id:'self',worldPosition:p,terrainSupport:'floor'};picker.state={npcs:[],monsters:[],crew:[],objects:[],loot:[],ships:[],worldItems:[{id:'map:stack',count:1,position:p,visualElevation:1.5,source:{floor:7}}]};assert.equal(picker.candidates().find(i=>i.id==='map:stack')?.point.z,2.705);});
test('ship surface picking returns the deck elevation and local destination in both cameras',()=>{const ship=makeShip('azure'),renderer={landClient:{world:{}},unproject:()=>({x:ship.x,y:ship.y}),perspectiveActive:false,perspective:{deckPoint:(_x,_y,z)=>({x:ship.x,y:ship.y,z})}},picker=new WorldPicker(renderer);picker.state={ships:[ship]};picker.actor={activeShipId:ship.id,terrainSupport:null,local:{x:0,y:0,z:.85}};const p45=picker.surfaceAt(0,0);assert.equal(p45.z,.85);assert(Number.isFinite(p45.shipLocal.x));renderer.perspectiveActive=true;const third=picker.surfaceAt(0,0);assert.equal(third.z,.85);assert.equal(third.shipLocal.x,0);});
test('P45 deck clicks dispatch ship-local routes instead of world coordinates',async()=>{const ship=makeShip('azure'),sent=[],c=Object.create(WorldControls.prototype);Object.assign(c,{renderer:{perspectiveActive:false},getActor:()=>({activeShipId:ship.id,terrainSupport:null}),getState:()=>({ships:[ship]}),send:input=>sent.push(input)});await c.click({button:0,hit:{kind:'surface',point:{x:ship.x+1,y:ship.y,z:.85,shipLocal:{x:1,y:0,z:.85}}}});assert.equal(sent[0].walkToX,1);assert.equal(sent[0].walkToY,0);});

test('occupied cannon clicks use the cursor in either camera and a camera drag never fires',async()=>{
 const ship=makeShip('azure'),cannon=shipObjects(ship).find(o=>o.kind==='cannon'),sent=[],c=Object.create(WorldControls.prototype),hit={kind:'surface',point:{x:0,y:0,z:0}};
 Object.assign(c,{renderer:{perspectiveActive:false,aimAt:(x,y)=>({x,y,z:0})},getActor:()=>({activeShipId:ship.id,stationId:cannon.id}),getState:()=>({ships:[ship]}),dispatch:async command=>sent.push(command)});
 for(const third of [false,true]){c.renderer.perspectiveActive=third;await c.click({button:0,hit,canvas:true,x:130,y:270});assert.deepEqual(sent.at(-1),{action:'cannon-fire',weaponId:cannon.id,aim:{x:130,y:270,z:0}});}
 const gesture=new PointerGesture();gesture.down({button:0,x:130,y:270,mode:'third',hit});assert.equal(gesture.move({x:140,y:270}).kind,'camera');assert.equal(gesture.up({button:0,x:140,y:270}).kind,'end');assert.equal(sent.length,2);
});

test('P45 picking retains redraw ownership from a corpse whose pixels are not under the pointer',()=>{const image={width:32,height:32,getContext:()=>({getImageData:()=>({data:new Uint8Array(4096).fill(255)})})},r={perspectiveActive:false,unit:32,camera:{zoom:1},project:()=>({x:0,y:0}),unproject:()=>({x:0,y:0}),landClient:{},nativeCoastView:{manifest:{origin:{x:0,y:0},drawOrder:{}}},nativeFloorItems:[{floor:7,nativeOrder:{x:1,y:0,phase:0},covers:()=>true}],nativeRedraws:[{floor:7,nativeOrder:{x:1,y:1,phase:0,redraw:[2,2]}}]},picker=new WorldPicker(r,{appearance:{native:{latest:new Map([['rat',{image,x:16,y:16}]])},sprites:{latest:new Map()}}});picker.entries=[{id:'rat',kind:'creature',point:{x:0,y:0,z:1.205}}];picker.actor={worldPosition:{x:0,y:0,z:1.205}};picker.surfaceAt=()=>({x:0,y:0,z:1.205});assert.equal(picker.pick(0,0).id,'rat');});

test('the chat key focuses message text rather than the prepended private-recipient field',()=>{const focused=[],c=Object.create(WorldControls.prototype);Object.assign(c,{config:defaultControls(),renderer:{perspectiveActive:false},root:{querySelectorAll:()=>[],querySelector:s=>s==='dialog[open]'?null:{focus:()=>focused.push(s)}},enabled:()=>true,keys:new Set()});c.keyDown({code:'Enter',target:{},preventDefault(){}});assert.deepEqual(focused,['#world-chat-input']);});

test('3D item sprites refresh their existing texture when the native phase image changes',async()=>{const {WorldVisuals}=await import('../web/visuals.mjs'),THREE=await import('../../naval/vendor/three/three.module.min.js'),point={x:0,y:0,z:1.205},view={scene:new THREE.Scene(),programs:{}},renderer={selected:'self',perspective:view,landClient:{},floorVisibility:{first:7,last:7}},visuals=new WorldVisuals(renderer,{}),state={crew:[{id:'self',worldPosition:point}],objects:[{id:'lamp',art:1,point}],worldItems:[],loot:[],fields:[],events:[],self:{conditions:[],items:[]},mechanisms:{revision:0,surfaces:[]}};visuals.prepare=()=>{};const first={width:32,height:32},second={width:32,height:32};try{visuals.images.set(1,first);visuals.update(state);const texture=visuals.textures.get(1),version=texture.version;visuals.images.set(1,second);visuals.update(state);assert.equal(visuals.textures.get(1),texture);assert.equal(texture.image,second);assert(texture.version>version);}finally{visuals.dispose();}});
test('dive binding preserves previous controls and a custom Z assignment',()=>{
 const original=defaultControls();delete original.p45.dive;delete original.third.dive;original.p45.interact=['KeyZ'];
 const config=readControls(original);assert.deepEqual(config.p45.dive,[]);assert.deepEqual(config.p45.interact,['KeyZ']);
 assert.deepEqual(config.third.dive,['KeyZ']);assert(heldMovement(config,'third',new Set(['KeyZ'])).dive);
});
