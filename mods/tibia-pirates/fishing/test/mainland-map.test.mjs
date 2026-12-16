import test from 'node:test';import assert from 'node:assert/strict';import {connectedLand,connectedLandmasses,selectUnderground,includeCoastalWater} from '../src/mainland-map.mjs';
test('mainland selection follows connected surface and leaves offshore islands separate',()=>{
 const grid=new Uint8Array([1,1,0,0,1, 0,1,1,0,1, 0,0,1,0,0]),result=connectedLand(grid,5,3,0);assert.equal(result.count,5);assert.deepEqual(result.bounds,{minX:0,minY:0,maxX:2,maxY:2});assert.equal(result.included[4],0);assert.equal(result.included[9],0);assert.throws(()=>connectedLand(grid,5,3,3));
});

test('cave selection follows each floor beyond the coast and retains wall borders without joining islands through solid earth',()=>{
 const w=7,h=3,surface=new Uint8Array(w*h),present=new Uint16Array(w*h),open=new Uint16Array(w*h);surface[7]=surface[8]=1;
 for(const i of [7,8,9,10,12,13]){present[i]|=1<<8;open[i]|=1<<8;}
 present[11]|=1<<8;present[1]|=1<<8;present[8]|=(1<<15)|(1<<14);open[8]|=1<<15;
 const selected=selectUnderground(surface,present,open,w,h);
 assert.ok(selected[10]&(1<<8),'connected tunnel extends beyond surface footprint');assert.ok(selected[11]&(1<<8),'solid wall at tunnel edge is retained');assert.equal(selected[12]&(1<<8),0,'unrelated cave is not joined through solid earth');assert.ok(selected[8]&(1<<15),'deepest floor below selected land is included');assert.ok(selected[1]&(1<<8),'ceiling/wall border survives trimming');
 assert.ok(selected[8]&(1<<14),'opaque ceilings above deep caves are retained');
});
test('explicit town seeds include Rookgaard beside mainland without filling the sea or other islands',()=>{
 const mask=new Uint8Array([1,1,0,0,1,0,1, 0,1,0,0,1,0,0]);
 const result=connectedLandmasses(mask,7,2,[0,4,1]);assert.equal(result.count,5);assert.equal(result.included[6],0);assert.equal(result.included[3],0);assert.deepEqual(result.bounds,{minX:0,minY:0,maxX:4,maxY:1});
});

test('coastal water decoration coverage preserves the independent boat coastline and cave mask',()=>{
 const surface=new Uint8Array(25);surface[12]=1;const open=new Uint16Array(25).fill(1<<7),selected=new Uint16Array(25);selected[0]=1<<15;const before=surface.slice();includeCoastalWater(selected,surface,open,5,5,1);assert.equal(selected.filter(v=>v&(1<<7)).length,9);assert.equal(selected[0],1<<15);assert.deepEqual(surface,before);assert.equal(selected[4],0);
});
