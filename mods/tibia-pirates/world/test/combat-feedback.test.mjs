import test from 'node:test';
import assert from 'node:assert/strict';
import {hitPresentation,healthColor,updateCreatureLabels} from '../web/combat-feedback.mjs';
import {combatMessage} from '../web/classic-hud.mjs';
import {WorldVisuals} from '../web/visuals.mjs';

test('a walking player keeps the same name and HP anchor between snapshots',()=>{
 const actor={id:'player',name:'Lig',worldPosition:{x:30,y:20,z:1},hp:90,maxHp:100};
 const label={dataset:{},style:{setProperty(){}},remove(){}},labels=new Map([[actor.id,label]]);
 const renderer={width:200,height:200,landClient:{},crewAnchors:new Map()};
 const picker={renderer,point:p=>p,creatureSprite:()=>({}),spriteScale:()=>1};
 for(const x of [40,40.25,40.5,40.75]){
  renderer.crewAnchors.set(actor.id,{world:actor.worldPosition,foot:{x,y:100},scale:1});
  updateCreatureLabels(labels,null,[actor],picker,actor.worldPosition);
  assert.equal(parseFloat(label.style.left),x);assert.equal(parseFloat(label.style.top),68);
  assert.equal(label.dataset.health,'90');
 }
});

test('damage and mana share one continuous rise even when no new frame or packet arrives',t=>{
 const point={x:0,y:0,z:1},event={id:1,time:10,amount:5,mana:4,type:'rpg-hit',...point};
 const state={time:10.25,events:[event],crew:[{id:'self',worldPosition:point}]},animations=[];
 const element=()=>({style:{},append(...children){this.children=children;},remove(){this.removed=true;},
  animate(keys,options){const animation={keys,options,node:this};animations.push(animation);return animation;}});
 const documentBefore=globalThis.document;globalThis.document={createElement:element};
 t.after(()=>{if(documentBefore)globalThis.document=documentBefore;else delete globalThis.document;});
 const renderer={selected:'self',crewAnchors:new Map(),canvas:{parentElement:element()},project:()=>({x:10,y:10}),landClient:{}};
 const visuals=Object.assign(Object.create(WorldVisuals.prototype),{renderer,hits:new Map(),lastHit:0,combatFrames:{prepare:async()=>[]}});
 visuals.feedback(state,1250);visuals.feedback(state,1344);
 assert.equal(animations.length,1);const [rise]=animations;
 assert.equal(rise.startTime,1000);assert.equal(rise.options.duration,1000);
 assert.equal(rise.keys.at(-1).transform,'translateY(-48px)');
 assert.deepEqual(rise.node.children.map(n=>n.textContent),['5','4']);
 const label=visuals.hits.get(1).label;visuals.feedback(state,2000);
 assert.ok(label.removed);assert.equal(visuals.hits.size,0);
});

test('troll hits use blood, shielding uses a puff and armor uses the block spark',()=>{
 assert.deepEqual(hitPresentation({amount:5}),{effect:1,color:'#ff0000',text:'5'});
 assert.equal(hitPresentation({amount:0,block:'defense'}).effect,3);
 assert.equal(hitPresentation({amount:0,block:'armor'}).effect,4);
 assert.equal(hitPresentation({amount:0,block:'armor'}).text,'');
 assert.equal(healthColor(5,10),'#a1a100');
});

test('mana shield reports both server losses, and a bystander receives no personal message',()=>{
 const event={actorId:'self',source:'a troll',element:'physical',mana:4,amount:1};
 assert.equal(combatMessage(event,'self'),'You lose 4 mana due to an attack by a troll. You lose 1 hitpoint due to an attack by a troll.');
 assert.equal(combatMessage(event,'other'),'');
});

test('a surface swimmer cannot see the name of a bear beneath the seabed',()=>{
 const p={x:302.5,y:353.5,z:-.65},actor={id:'bear',name:'Bear',hp:80,maxHp:80};
 const labels=new Map([['bear',{remove(){},dataset:{},style:{setProperty(){}}}]]);
 const renderer={width:200,height:200,perspectiveActive:true,floorVisibility:{floor:7},landClient:{},
  perspective:{camera:{},caveSeabed:{covers:()=>true}},crewAnchors:new Map([['bear',{world:p,foot:{x:100,y:100},scale:1}]])};
 updateCreatureLabels(labels,null,[actor],{renderer},{...p,z:-.075});
 assert.equal(labels.size,0);
});

test('unchanged name-label sight reuses the ray and tracks movement, blockers and sector residency',()=>{
 const origin={x:0,y:0,z:1},p={x:3,y:0,z:1},actor={id:'npc',name:'Keeper'},geometry={collisionRevision:1,placementEpoch:1};
 let rays=0;
 const world={geometry,doors:new Map(),ray(){rays++;return false;}};
 const renderer={width:200,height:200,landClient:{world},crewAnchors:new Map([['npc',{world:p,foot:{x:100,y:100},scale:1}]])};
 const labels=new Map([['npc',{dataset:{},style:{},remove(){}}]]),draw=()=>updateCreatureLabels(labels,null,[actor],{renderer},origin);
 draw();draw();assert.equal(rays,1);
 for(const change of [()=>p.x+=.01,()=>origin.z+=.01,()=>geometry.collisionRevision++,()=>world.doors=new Map(),()=>world.mechanismState={revision:1},()=>geometry.itemCollisionState={revision:1,interest:'harbor'},()=>geometry.itemCollisionState={revision:1,interest:'street'}]){
  const before=rays;change();draw();draw();assert.equal(rays,before+1);
 }
});
