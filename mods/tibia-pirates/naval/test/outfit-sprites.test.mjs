import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {OutfitSpritePainter,outfitDirection} from '../src/outfit-sprites.mjs';
import {parseDat,SpriteFile,TibiaSprites,outfitColor} from '../vendor/tibiaweb/tibia-sprites.mjs';
test('native P45 uses the exact outfit colors, addons, facings and bounded cached frames',async()=>{
 const requests=[],sprites={walkFrames:()=>3,outfit:async o=>{requests.push(o);return {width:64,height:64,data:new Uint8ClampedArray(64*64*4)};}},images=[];
 const painter=new OutfitSpritePainter({sprites,makeCanvas:()=>({width:128,height:128,getContext:()=>({putImageData(){}})}),cacheLimit:2});
 const actor={id:'a',facing:0,character:{outfit:{looktype:128,head:78,body:68,legs:58,feet:38,addons:2}}};
 await painter.prepare(actor,0);assert.equal(requests[0].looktype,128);assert.equal(requests[0].head,78);assert.equal(requests[0].addons,2);assert.equal(requests[0].dir,1);
 const ctx={save(){},restore(){},drawImage(...args){images.push(args);},globalAlpha:1};assert.equal(painter.draw(ctx,actor,80,80,1,0,1),true);assert.equal(images.length,1);
 const changed=structuredClone(actor);changed.character.outfit.body=94;await painter.prepare(changed,0);assert.equal(requests[1].body,94);await painter.prepare({...changed,moving:true},200);assert.ok(requests[2].phase>0);assert.equal(painter.frames.size,2);
 assert.deepEqual([0,Math.PI/2,Math.PI,-Math.PI/2].map(outfitDirection),[1,0,3,2]);painter.dispose();assert.equal(painter.frames.size,0);
});

test('world headings map to native facings across wrapped angles and diagonal boundaries',()=>{
 const step=Math.PI/2,epsilon=1e-8;
 for(let turns=-3;turns<=3;turns++)for(const [quadrant,dir] of [1,0,3,2].entries()){
  const angle=quadrant*step+turns*2*Math.PI;
  assert.equal(outfitDirection(angle),dir);
  assert.equal(outfitDirection(angle-step/2+epsilon),dir);
  assert.equal(outfitDirection(angle+step/2-epsilon),dir);
  assert.equal(outfitDirection(angle+step/2+epsilon),[0,3,2,1][quadrant]);
 }
});

const referencePath=new URL('../../../../lobby/src/sprites/tibia-sprites.js',import.meta.url);
const datPath=new URL('../../../../assets/client/860/Tibia.dat',import.meta.url),sprPath=new URL('../../../../assets/client/860/Tibia.spr',import.meta.url);
test('installed male and female Citizen pixels animate, face, recolor and compose every addon', {skip:!existsSync(referencePath)||!existsSync(datPath)||!existsSync(sprPath)},async()=>{
 const {TibiaSprites:LobbySprites,outfitColor:lobbyOutfitColor}=await import(referencePath);
 const datBytes=readFileSync(datPath),dat=parseDat(datBytes.buffer.slice(datBytes.byteOffset,datBytes.byteOffset+datBytes.length)),all=readFileSync(sprPath);
 const spr=await new SpriteFile({async range(start,end){return new Uint8Array(all.buffer,all.byteOffset+start,Math.min(end,all.length)-start);}}).open();
 const decoder=TibiaSprites.from(dat,spr),reference=LobbySprites.from(dat,spr),hash=px=>createHash('sha256').update(px).digest('hex');
 const sprites={walkFrames:id=>decoder.walkFrames(id),async outfit(o){const {px,W,H}=await decoder.outfitPixels(o);return {data:px,width:W,height:H};}};
 const painter=new OutfitSpritePainter({sprites,makeCanvas:()=>{const image={};image.getContext=()=>({putImageData(pixels){image.pixels=pixels;}});return image;}});
 try{for(const looktype of [128,136]){
  assert.equal(decoder.walkFrames(looktype),2);assert.equal(dat.outfits.get(looktype).patternZ,1);
  const outfit={looktype,head:78,body:68,legs:58,feet:38},facingHashes=[];
  for(const [facing,dir]of [[0,1],[Math.PI/2,0],[Math.PI,3],[-Math.PI/2,2]]){
   const actor={id:'citizen',character:{outfit},facing},idle=await painter.prepare(actor,0),first=await painter.prepare({...actor,moving:true},0),second=await painter.prepare({...actor,moving:true},100);
   assert.ok(idle.key.endsWith(':'+dir+':0'));assert.ok(first.key.endsWith(':'+dir+':1'));assert.ok(second.key.endsWith(':'+dir+':2'));
   const phases=await Promise.all([0,1,2].map(phase=>decoder.outfitPixels({...outfit,dir,phase})));assert.equal(new Set(phases.map(p=>hash(p.px))).size,3);
   for(const [i,frame]of [idle,first,second].entries())assert.equal(hash(frame.image.pixels.data),hash(phases[i].px));
   facingHashes.push(hash(phases[0].px));
   for(const addons of [0,1,2,3]){
    const base=await decoder.outfitPixels({...outfit,dir,addons}),neutral=await decoder.outfitPixels({...outfit,head:0,body:0,legs:0,feet:0,dir,addons});
    assert.deepEqual(base,await reference.outfitPixels({...outfit,dir,addons}));
    assert.ok(base.px.some((v,i)=>i%4===3&&v));
    for(const region of ['head','body','legs','feet']){
     const colored=await decoder.outfitPixels({...outfit,head:0,body:0,legs:0,feet:0,[region]:94,dir,addons});
     assert.notEqual(hash(colored.px),hash(neutral.px),looktype+' '+dir+' addon '+addons+' '+region);
     for(let i=3;i<base.px.length;i+=4)assert.equal(colored.px[i],neutral.px[i]);
    }
   }
   const addonHashes=await Promise.all([0,1,2,3].map(async addons=>hash((await decoder.outfitPixels({...outfit,dir,addons})).px)));assert.equal(new Set(addonHashes).size,4);
  }
  assert.equal(new Set(facingHashes).size,4);
 }}finally{painter.dispose();}
 for(let color=0;color<133;color++)assert.deepEqual(outfitColor(color),lobbyOutfitColor(color));
});
