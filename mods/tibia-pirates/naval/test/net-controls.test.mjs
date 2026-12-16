import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mountMouseLook} from '../src/mouse-look.mjs';
import {mountHeroControls} from '../src/hero-controls.mjs';

test('selecting a net never casts; only one left canvas click casts at its current aim',t=>{
 class Node extends EventTarget{style={};closest(){return null;}querySelector(){return null;}append(){}remove(){}focus(){}getBoundingClientRect(){return {left:50,top:20};}}
 const original=new Map(),document=new Node(),canvas=new Node(),root=new Node(),window=new Node();document.documentElement=new Node();document.createElement=()=>new Node();
 for(const [key,value]of Object.entries({document,window})){original.set(key,Object.getOwnPropertyDescriptor(globalThis,key));Object.defineProperty(globalThis,key,{configurable:true,value});}
 t.after(()=>{for(const [key,value]of original)if(value)Object.defineProperty(globalThis,key,value);else delete globalThis[key];});
 let selected=3,enabled=true,modal=false,basic=0,utilityBlocked=false;document.querySelector=()=>modal?{}:null;
 const actor={heroId:'corsair',heroLoadout:{itemId:'net'},abilities:{netCharges:10}},renderer={selectedItemSlot:()=>selected,width:1000,height:700,aimAt:(x,y)=>({x,y,z:0})};
 const controls=mountHeroControls({root,canvas,renderer,actor:()=>actor,aim:()=>({x:1,y:2,z:0}),send(){},enabled:()=>enabled,utilityBlocked:()=>utilityBlocked});t.after(()=>controls.dispose());
 controls.activate(3);assert.ok(!controls.fields().utility,'selection must not spend a net');
 canvas.addEventListener('pointerdown',()=>basic++);
 const click=button=>{const e=new Event('pointerdown',{cancelable:true});Object.assign(e,{button,clientX:150,clientY:220});canvas.dispatchEvent(e);return controls.fields();};
 const cast=click(0);assert.equal(cast.utility,true);assert.equal(cast.gestureCancel,false);assert.equal(cast.aimX,100);assert.equal(cast.aimY,200);assert.equal(basic,0,'a net click cannot also swing the sword');assert.ok(!controls.fields().utility,'holding the mouse cannot auto-repeat casts');
 assert.ok(!click(2).utility);selected=1;assert.ok(!click(0).utility);selected=3;modal=true;assert.ok(!click(0).utility);modal=false;enabled=false;assert.ok(!click(0).utility);
 enabled=true;actor.abilities.netCharges=0;const before=basic;assert.ok(!click(0).utility);assert.equal(basic,before,'empty net cannot fall back to melee');
 actor.abilities.netCharges=10;renderer.cameraController={mode:'third'};const centered=click(0);assert.equal(centered.aimX,500);assert.equal(centered.aimY,350);
 actor.stationId='net-port';assert.ok(renderer.netPreviewBlocked());const hauled=click(0);assert.equal(hauled.utility,undefined,'stern station click must pass through to hauling');actor.stationId=null;
 actor.stationId='harpoon-port';utilityBlocked=true;assert.ok(renderer.netPreviewBlocked());assert.equal(click(0).utility,undefined,'mounted work must take precedence over a selected handheld net');utilityBlocked=false;actor.stationId=null;
 actor.heroLoadout.itemId='hammer';controls.activate(3);assert.ok(!controls.fields().utility,'hammer selection sends no action pulse');const repair=click(0);assert.equal(repair.hammer,true);assert.equal(repair.utility,undefined);assert.ok(!controls.fields().hammer,'repair requires a new click');
 const key=value=>{const e=new Event('keydown',{cancelable:true});Object.assign(e,{key:value,repeat:false});document.documentElement.dispatchEvent(e);};
 key(' ');assert.equal(controls.fields().jump,true);key('m');const cancelled=controls.fields();assert.equal(cancelled.jump,false);assert.equal(cancelled.gestureCancel,true);
 renderer.overview=true;key(' ');assert.equal(controls.fields().jump,false,'chart input cannot start a new jump');
});

test('losing pointer lock releases held traversal exactly once',t=>{
 class Node extends EventTarget{style={};setAttribute(){}querySelector(){return null;}append(){}remove(){}}
 const original=new Map(),document=new Node(),window=new Node(),canvas=new Node(),root=new Node();document.createElement=()=>new Node();for(const [key,value]of Object.entries({document,window})){original.set(key,Object.getOwnPropertyDescriptor(globalThis,key));Object.defineProperty(globalThis,key,{configurable:true,value});}t.after(()=>{for(const [key,value]of original)if(value)Object.defineProperty(globalThis,key,value);else delete globalThis[key];});
 let released=0;const mouse=mountMouseLook({root,canvas,renderer:{cameraController:{mode:'third'}},enabled:()=>true,releaseControls:()=>released++});document.pointerLockElement=canvas;document.dispatchEvent(new Event('pointerlockchange'));document.pointerLockElement=null;document.dispatchEvent(new Event('pointerlockchange'));document.dispatchEvent(new Event('pointerlockchange'));assert.equal(released,1);mouse.dispose();
});
