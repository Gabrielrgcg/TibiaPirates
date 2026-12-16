import test from 'node:test';
import assert from 'node:assert/strict';
import {mainlandTerrainTiles} from '../scripts/mainland-selection.mjs';

test('structural and collision exports include the bank water halo without admitting unrelated land',()=>{
 const tiles=Array.from({length:5},(_,x)=>({x,y:0,z:7,items:[{id:x?493:106}]})),other={x:1,y:1,z:7,items:[{id:106}]},below={x:1,y:0,z:8,items:[{id:493}]};
 const selected=mainlandTerrainTiles([...tiles,other,below],{member:t=>t===tiles[0]},new Map([[106,{name:'grass'}],[493,{name:'water'}]]));
 assert.deepEqual(selected,tiles.slice(0,3));
});


test('authored bank reach extends only native surface water coverage',()=>{
 const tiles=Array.from({length:10},(_,x)=>({x,y:0,z:7,items:[{id:x?493:106}]})),other={x:1,y:1,z:7,items:[{id:106}]};
 assert.deepEqual(mainlandTerrainTiles([...tiles,other],{member:t=>t===tiles[0]},new Map([[106,{name:'grass'}],[493,{name:'water'}]]),4),tiles.slice(0,5));
});
