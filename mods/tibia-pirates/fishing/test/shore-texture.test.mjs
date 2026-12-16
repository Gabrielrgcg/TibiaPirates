import test from 'node:test';import assert from 'node:assert/strict';import{shoreFacePixels}from'../src/shore-texture.mjs';
import {oceanShorePixels,oceanSandTile} from '../src/ocean-sand.mjs';
import {mapShoreArtwork} from '../scripts/map-shore-artwork.mjs';
test('bank projection keeps original earth colors and leaves painted water off the slope',()=>{
 const p=new Uint8Array(8*8*4);for(let i=0;i<64;i++)p.set([0,15,190,255],i*4);for(let x=0;x<8;x++){p.set([110,70,30,255],(6*8+x)*4);p.set([60,40,20,255],(7*8+x)*4);}const before=p.slice(),face=shoreFacePixels(p,8);
 assert.deepEqual(p,before);for(let i=0;i<face.length;i+=4)assert([110,60].includes(face[i])&&face[i+2]<40&&face[i+3]===255);assert.equal(face[0],110);assert.equal(face.at(-4),60);
});
test('empty water art is rejected while neutral rock and snow remain terrain',()=>{
 const p=new Uint8Array(4*4*4);for(let i=0;i<16;i++)p.set([0,15,190,255],i*4);assert.throws(()=>shoreFacePixels(p,4),/no terrain/);p.set([210,210,220,255],0);const face=shoreFacePixels(p,4);assert.equal(face[0],210);assert(face.every((v,i)=>i%4!==3||v===255));
});
test('a narrow vertical bank retains both native coordinates and individual source texels',()=>{
 const n=32,p=new Uint8Array(n*n*4);for(let i=0;i<n*n;i++)p.set([0,15,190,255],i*4);
 for(let y=0;y<n;y++)for(let x=28;x<n;x++)p.set([80+y,30+x,8,255],(y*n+x)*4);
 const face=shoreFacePixels(p);
 for(let y=0;y<n;y++)for(let x=28;x<n;x++)assert.deepEqual(face.subarray((y*n+x)*4,(y*n+x+1)*4),p.subarray((y*n+x)*4,(y*n+x+1)*4));
});
test('mapped shoreline keeps its native corner and only the exposed edge over world-aligned sand',()=>{
 const paint=new Uint8Array(4096),brown=[112,77,41,255],sea=[10,37,192,255];
 paint.set(brown,0);paint.set(sea,4);paint.set(brown,8);
 const sand=oceanSandTile(-2,5),edge=oceanShorePixels(paint,sand,(u,v)=>u<2/32);
 assert.deepEqual([...edge.slice(0,4)],brown);
 assert.deepEqual(edge.slice(4),sand.slice(4));
 assert.deepEqual(oceanShorePixels(new Uint8Array(4096),sand),sand);
 assert.deepEqual(sand,oceanSandTile(1,2));
 assert.notDeepEqual(sand,oceanSandTile(-2,4));
});
test('coast exporter uses the placed directional sprite, native pattern and stack at each original map coordinate',()=>{
 const origin={x:100,y:100};
 const entries=[[1,'grass',1],[4644,'shallow water',2],[4645,'shallow water',2],[4608,'water',1],[5,'wooden floor',1]];
 const catalog=new Map(entries.map(([id,name,flags])=>[id,{name,flags}]));
 const mapping=new Map(entries.map(([id])=>[id,id]));
 const types=new Map(entries.map(([id,,flags])=>[id,{id,flags,width:1,height:1,layers:1,phases:1,patternX:2,patternY:2,patternZ:1,sprites:[0,1,2,3].map(i=>id*4+i)}]));
 const tile=(x,y,...items)=>({x,y,z:7,items:items.map(id=>({id}))});
 const tiles=[tile(101,103,1,4645),tile(102,103,1,4644),tile(103,103,4608),tile(101,104,1,4644,5)];
 const edges=mapShoreArtwork(tiles,types,mapping,catalog,origin);
 assert.deepEqual([...edges.keys()],['1:3','2:3']);
 assert.deepEqual(edges.get('1:3').draws.map(d=>d.sprite),[7,4645*4+3]);
 assert.deepEqual(edges.get('2:3').draws.map(d=>d.sprite),[6,4644*4+2]);
 for(const {draws} of edges.values())assert(draws.every(d=>d.x===0&&d.y===0));
});
