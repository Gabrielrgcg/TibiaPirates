import {LandGeometry,LandWorld} from '../src/land-world.mjs';
import {sanitizeInput} from '../src/naval-core.mjs';
import test from 'node:test';import assert from 'node:assert/strict';
import {tagLandSurfaces} from '../src/land-surface-items.mjs';
import {landFloorHeight} from '../src/land-surfaces.mjs';

test('source items split merged floors by identity without moving geometry or binding stair landings',()=>{
 const floor=landFloorHeight(7),roof=landFloorHeight(6,true),data={surfaces:[[4,5,3,2,floor,0,0,0,0,7],[4,5,.25,1,floor,0,0,0,0,7],[4,5,1,1,roof,0,.35,.35,0,6]],solids:[],doors:[]},tiles=Uint16Array.from([4,5,7,100,0,5,5,7,101,0,6,5,7,101,0,4,6,7,100,0,5,6,7,101,0,6,6,7,101,0,4,5,6,102,1]),result=tagLandSurfaces(data,tiles);
 assert.equal(result.surfaces.length,4);assert.deepEqual(result.surfaceItems,[100,101,0,102]);assert.equal(result.surfaces[0][3],2);assert.equal(result.surfaces[1][2],2);assert.deepEqual(result.surfaces[2],data.surfaces[1]);assert.deepEqual(result.surfaces[3],data.surfaces[2]);assert.equal(data.surfaces.length,3);assert.equal(tagLandSurfaces(result,tiles),result);
});
test('placement indexing leaves unaffected storeys intact and still counts overlapping source items',()=>{
 const lower=[0,0,32,32,landFloorHeight(8),0,0,0,0,8],top=[4,5,1,1,landFloorHeight(7),0,0,0,0,7];
 const parts=tagLandSurfaces({surfaces:[lower,top,[...top]]},[4,5,7,12,0,4,5,7,34,0],{activeItems:new Set([34])});
 assert.strictEqual(parts.surfaces[0],lower);
 assert.deepEqual(parts.surfaceItems,[0,0,34]);assert.deepEqual(parts.surfaceOrigins,[0,1,2]);
});

test('overlapping ground and overlay tiles keep separate native item identities',()=>{
 const h=landFloorHeight(7),floor=[4,5,1,1,h,0,0,0,0,7],result=tagLandSurfaces({surfaces:[floor,[...floor]],solids:[],doors:[]},[4,5,7,100,0,4,5,7,101,0]);assert.deepEqual(result.surfaceItems,[100,101]);
});

test('separated tile edits skip intervening surfaces before stair checks',()=>{
 const h=landFloorHeight(7),middle=[4,4,12,12,h,0,0,0,0,7],edge=[31,31,1,1,h,0,0,0,0,7];
 const checked=[];
 const parts=tagLandSurfaces({surfaces:[middle,edge]},[0,0,7,34,0,31,31,7,12,0,31,31,7,34,0],{
  activeItems:new Set([34]),fixedSurface:r=>{checked.push(r);return false;}
 });
 assert.deepEqual(checked,[edge]);assert.strictEqual(parts.surfaces[0],middle);
 assert.deepEqual(parts.surfaceItems,[0,0]);
});


test('click-to-walk accepts authoritative tile fragments and rejects forged surface identities',()=>{
 const target={x:10.5,y:5.5,surfaceId:'0:0/7/p2'};assert.deepEqual(sanitizeInput({landTarget:target}).landTarget,target);for(const surfaceId of ['0:0/7/p2/extra','../7/p2','0:0/-1/p2','0:0/7/p-2','0:0/7/p'+ '1'.repeat(80)])assert.equal(sanitizeInput({landTarget:{...target,surfaceId}}).landTarget,null);
});

test('roof collision preserves transparent notches in merged slabs and after an editor offset',()=>{
 const base=landFloorHeight(6,true),mask=Array(32).fill(0xff000000);
 mask[8]=0xf0000000;
 const g=new LandGeometry({version:1,revision:'b'.repeat(64),size:32,chunks:[[0,0,0,1]],width:32,height:32});
 g.install('0:0',{surfaces:[[4,4,2,1,base,0,0,0,0,6]],solids:[],doors:[],surfaceTiles:[4,4,6,941,1,5,4,6,920,1],roofCoverage:{tiles:[4,4,6,0],masks:[mask]}});
 const land=new LandWorld(g),hit=(x,y)=>land.ray({x,y,z:base+.5},{x,y,z:base-.5});
 assert(!hit(4.25,4.5));assert(hit(4.8,4.5));assert(!hit(4.8,4+23.5/32));assert(hit(5.25,4.5));
 g.setPlacements({version:1,entries:{'tile:941':[0,-1,0]}});
 assert(!hit(4.25,3.5));assert(hit(4.8,3.5));assert(!hit(4.8,4.5));
});

test('bridge edge supports the visible plank across a tile seam and releases the actor over its cutout',()=>{
 const floor=6,z=landFloorHeight(floor),shape=Array(32).fill(0xff800000);
 const g=new LandGeometry({version:1,revision:'b'.repeat(64),size:32,chunks:[[0,0,0,1]],width:32,height:32});
 g.install('0:0',{surfaces:[[4,4,1,2,z,0,0,0,0,floor]],solids:[],doors:[],surfaceTiles:[4,4,6,436,0,4,5,6,436,0],floorCoverage:{tiles:[4,4,6,0,4,5,6,0],masks:[shape]}});
 const world=new LandWorld(g),start={x:4.85,y:4.25,z,floor};
 const along=world.move(start,{x:0,y:1},.5,2);
 assert.equal(along.support?.floor,floor);
 assert(Math.abs(along.point.y-5.25)<1e-8);
 const edge=world.move(along.point,{x:-1,y:0},.2,2);
 assert.equal(edge.support,null);
 assert.equal(world.support({...start,x:4.7}),null);
 g.setPlacements({version:1,entries:{'tile:436':[0,1,0]}});
 assert.equal(world.support({...start,y:6.5})?.floor,floor);
 assert.equal(world.support({...start,x:4.7,y:6.5}),null);
});

test('sector export gives bridge and roof their own native masks while ordinary floor backs a stacked plank',async t=>{
 const {mkdtemp,writeFile,rm}=await import('node:fs/promises');
 const {join}=await import('node:path'),{tmpdir}=await import('node:os');
 const {PNG}=await import('pngjs'),{landSurfaceItems}=await import('../../local/land-surface-items.mjs');
 const directory=await mkdtemp(join(tmpdir(),'bridge-coverage-'));
 t.after(()=>rm(directory,{force:true,recursive:true}));
 const revision='a'.repeat(64),atlas=new PNG({width:68,height:34});
 for(let y=1;y<=32;y++)for(let x=1;x<=32;x++){
  if(x>23)atlas.data[4*(y*atlas.width+x)+3]=255;
  if(y<=8)atlas.data[4*(y*atlas.width+34+x)+3]=255;
 }
 const slab=(x,model,material,id)=>[x,0,6,model,material,id,0,0,0,0];
 const records=[slab(1,22,0,436),slab(1,23,1,928),slab(2,22,0,436),slab(2,22,1,405),slab(3,22,0,430)];
 await Promise.all([
  writeFile(join(directory,'manifest.json'),JSON.stringify({worldRegions:[{filename:'world.json',revision,atlas:'atlas.png'}]})),
  writeFile(join(directory,'profile.json'),'{}'),
  writeFile(join(directory,'world.json'),JSON.stringify({revision,origin:{x:0,y:2},materials:[[0],[1]],chunks:[{records}]})),
  writeFile(join(directory,'atlas.png'),PNG.sync.write(atlas))
 ]);
 const sector=landSurfaceItems(directory).withSectorGeometry('0:0',{});
 assert.deepEqual(sector.floorCoverage.tiles,[1,1,6,0]);
 assert.deepEqual(sector.floorCoverage.masks,[Array(32).fill(0xff800000)]);
 assert.deepEqual(sector.roofCoverage.tiles,[1,1,6,0]);
 assert.deepEqual(sector.roofCoverage.masks,[Array.from({length:32},(_,i)=>i<8?0xffffffff:0)]);
});
