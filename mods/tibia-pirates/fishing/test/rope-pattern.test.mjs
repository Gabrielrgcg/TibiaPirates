import test from 'node:test';
import assert from 'node:assert/strict';
import {ROPE_PATTERNS,ropePattern,ropePixels,RopeRibbonBuffer} from '../src/rope-pattern.mjs';
import {FishingExpedition} from '../src/simulation.mjs';
import {SternNetVisuals} from '../src/stern-net-visuals.mjs';
test('three tiny seamless rope tiles have distinct widths and original braid shading',()=>{
 assert.deepEqual(ROPE_PATTERNS.map(p=>[p.width,p.height]),[[8,4],[8,6],[8,8]]);
 for(const p of ROPE_PATTERNS){const bytes=ropePixels(p);assert.equal(bytes.length,p.width*p.height*4);assert.ok(new Set(bytes).size>6);for(let y=0;y<p.height;y++)assert.equal(bytes[(y*p.width)*4+3],bytes[(y*p.width+7)*4+3]);}
 assert.equal(ropePattern('mesh'),ROPE_PATTERNS[0]);assert.equal(ropePattern('weight'),ROPE_PATTERNS[1]);assert.equal(ropePattern('rope'),ROPE_PATTERNS[2]);
});
test('guide distance carries through knots and resets at each independent strand',()=>{
 const w=new FishingExpedition({seed:42}),s=w.ships[0];w.sternNets.deploy(s);const v=new SternNetVisuals(),lines=v.geometry(s,0);
 assert.equal(lines[0].distance,0);assert.ok(lines[1].distance>0);assert.equal(lines[6].distance,0);
 for(let i=1;i<lines.length;i++)if(lines[i-1].b===lines[i].a)assert.ok(Math.abs(lines[i].distance-lines[i-1].distance-Math.hypot(lines[i-1].b.x-lines[i-1].a.x,lines[i-1].b.y-lines[i-1].a.y,lines[i-1].b.z-lines[i-1].a.z))<1e-8);
});
test('ribbons follow the guide, keep world widths and reuse bounded storage',()=>{
 const b=new RopeRibbonBuffer(2),positions=b.positions,uv=b.uv,opacity=b.opacity;
 const l={a:{x:0,y:0,z:0},b:{x:2,y:0,z:0},kind:'rope',distance:.5};b.add(l,{x:1,y:2,z:4},[1,1,1],.6,.3);assert.equal(b.count,1);
 assert.ok(Math.abs(Math.hypot(...positions.slice(0,3).map((v,i)=>v-positions[3+i]))-ROPE_PATTERNS[2].metres)<1e-6);
 assert.ok(Math.abs(uv[0]-.5/ROPE_PATTERNS[2].repeat)<1e-6);assert.ok(Math.abs(uv[4]-uv[0]-2/ROPE_PATTERNS[2].repeat)<1e-6);assert.equal(opacity[0],Math.fround(.6));assert.equal(opacity[2],Math.fround(.3));
 b.add(l,{x:1,y:0,z:0},[1,1,1],1,1);assert.ok(positions.every(Number.isFinite));assert.equal(b.add(l,{x:1,y:2,z:4},[1,1,1],1,1),false);
 b.reset();assert.equal(b.count,0);assert.equal(b.positions,positions);assert.equal(b.uv,uv);
 b.add({...l,b:l.a},{x:0,y:0,z:4},[1,1,1],1,1);assert.equal(b.count,0);
});
