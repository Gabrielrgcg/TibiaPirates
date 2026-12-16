import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {nativeSpriteSource} from '../../local/native-model-source.mjs';

test('native structural sources retain full tile layout, displacement, first frame and exact RGBA',()=>{
 const red=new Uint8Array(4096),blue=new Uint8Array(4096);for(let i=0;i<4096;i+=4){red.set([210,20,10,255],i);blue.set([15,25,215,255],i);}
 const type={id:918,width:2,height:1,layers:1,patternX:1,patternY:1,patternZ:1,phases:1,flags:0,sprites:[1,2],displacement:[8,4]},sprites=new Map([[1,red],[2,blue]]),result=nativeSpriteSource({itemId:918,clientId:918,name:'mountain',type,sprites});
 assert.equal(result.id,918);assert.equal(result.image.width,64);assert.equal(result.image.height,32);assert.deepEqual(result.nativeOrigin,{x:-40,y:-4});const bytes=Buffer.alloc(64*32*4);for(let y=0;y<32;y++){bytes.set(blue.subarray(y*128,(y+1)*128),y*256);bytes.set(red.subarray(y*128,(y+1)*128),y*256+128);}assert.equal(result.referenceSha256,createHash('sha256').update(bytes).digest('hex'));assert.equal(result.frame,0);
 assert.throws(()=>nativeSpriteSource({itemId:918,clientId:918,name:'mountain',type:{...type,sprites:[0,0]},sprites}),/sprite/i);
});
