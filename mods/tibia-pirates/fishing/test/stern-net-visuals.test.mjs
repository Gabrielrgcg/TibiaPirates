import test from 'node:test';
import assert from 'node:assert/strict';
import {FishingExpedition} from '../src/simulation.mjs';
import {localToWorld} from '../../naval/src/naval-core.mjs';
import {SternNetVisuals,NET_VISUALS} from '../src/stern-net-visuals.mjs';

function fixture(){const w=new FishingExpedition({seed:42}),s=w.ships[0];w.sternNets.deploy(s);s.current={x:0,y:0};return {w,s,n:s.sternNet,visuals:new SternNetVisuals()};}
const rope=(lines,side=0)=>lines.filter(l=>l.kind==='rope').slice(side*NET_VISUALS.ropeSegments,(side+1)*NET_VISUALS.ropeSegments);
const coordinates=lines=>lines.flatMap(l=>[l.a.x,l.a.y,l.a.z,l.b.x,l.b.y,l.b.z]);

test('slack ropes curve between exact attachments and straighten under tension',()=>{
 const {s,n,visuals}=fixture();n.ropes.forEach(r=>{r.length+=2;r.tension=0;});
 const lines=visuals.geometry(s,0),r=rope(lines),mount=localToWorld(s,n.ropes[0].mount);
 assert.equal(r.length,6);assert.equal(r[0].a.x,mount.x);assert.equal(r[0].a.y,mount.y);assert.equal(r.at(-1).b.y,n.y-6);
 const straight=(r[0].a.z+r.at(-1).b.z)/2,sag=straight-r[2].b.z;assert.ok(sag>.3);
 n.ropes.forEach(r=>r.tension=r.breakingForce);const taut=rope(visuals.geometry(s,0));assert.ok(straight-taut[2].b.z<sag*.1);
});
test('net has curved weighted borders and connected knots, with bounded current billow',()=>{
 const {s,n,visuals}=fixture();s.current={x:-3,y:1};n.vx=2;
 const lines=visuals.geometry(s,2),weights=lines.filter(l=>l.kind==='weight');assert.ok(weights[2].b.z<weights[0].a.z);
 assert.ok(lines.filter(l=>l.kind==='mesh').some(l=>Math.abs(l.a.x-n.x)>.1));
 for(const l of lines.filter(l=>l.kind!=='rope'))for(const p of [l.a,l.b])assert.ok(Math.abs(p.x-n.x)<=NET_VISUALS.maxBillow+1e-9);
 const mesh=lines.filter(l=>l.kind==='mesh');assert.equal(mesh[0].b,mesh[1].a,'adjacent knots share one point');
});
test('three water samples animate the float line, freeze with time and do not edit simulation',()=>{
 const {s,visuals}=fixture();let calls=0;const sea=()=>{calls++;return .2;},before=JSON.stringify(s);
 const lines=visuals.geometry(s,3,{sea});assert.equal(calls,3);
 assert.equal(rope(lines).at(-1).b.z,.2);assert.equal(rope(lines).at(-1).b.waterZ,.2);
 for(const l of lines)for(const p of [l.a,l.b])assert.ok(Number.isFinite(p.waterZ));
 const frozen=coordinates(lines);assert.deepEqual(coordinates(visuals.geometry(s,3,{sea})),frozen);assert.equal(JSON.stringify(s),before);
});
test('interpolation smooths position, yaw and rope loads without blending deployment changes',()=>{
 const {s,n,visuals}=fixture(),previous=structuredClone(n);previous.x-=4;previous.heading=-.2;previous.ropes.forEach(r=>r.tension=0);n.heading=.2;n.ropes.forEach(r=>r.tension=r.breakingForce);
 const r=rope(visuals.geometry(s,0,{previous,alpha:.5}));assert.ok(Math.abs(r.at(-1).b.x-(n.x-2))<1e-8);
 assert.equal(r[0].ratio,.5);previous.phase='stowed';assert.ok(Math.abs(rope(visuals.geometry(s,0,{previous,alpha:.5})).at(-1).b.x-(n.x+Math.sin(.2)*6))<1e-8);
});
test('geometry storage is reused, bounded to five ships and released when they leave',()=>{
 const {s,visuals}=fixture(),first=visuals.geometry(s,0),point=first[0].a,knots=first.find(l=>l.kind==='mesh').a;
 for(let i=0;i<1000;i++){assert.equal(visuals.geometry({...s},i/60),first);assert.equal(first[0].a,point);assert.equal(first.find(l=>l.kind==='mesh').a,knots);}
 assert.ok(first.length<=132);assert.equal(visuals.size,1);
 for(let i=0;i<12;i++){visuals.geometry({...s,id:'view-'+i},0);assert.ok(visuals.size<=5);}visuals.retain([]);assert.equal(visuals.size,0);
});

test('broken nets release their drawing pool and stationary drums reuse their points',()=>{
 const {s,n,visuals}=fixture();visuals.geometry(s,0);const drums=visuals.stations(s),p=drums[0].a;visuals.stations({...s,x:s.x+1});assert.equal(drums[0].a,p);
 n.phase='broken';assert.equal(visuals.geometry(s,1).length,0);assert.equal(visuals.stats.nets,0);visuals.dispose();assert.equal(visuals.size,0);
});

test('spatial wave heights move the same knots continuously without detaching the ropes',()=>{
 const {s,visuals}=fixture();let phase=0;const sea=p=>Math.sin(phase+p.y*.1)*.2;
 const lines=visuals.geometry(s,0,{sea}),z=rope(lines).at(-1).b.z;phase=.1;visuals.geometry(s,.1,{sea});
 assert.ok(Math.abs(rope(lines).at(-1).b.z-z)>0);assert.ok(Math.abs(rope(lines).at(-1).b.z-z)<.03);
 assert.equal(rope(lines).at(-1).b.z,lines.find(l=>l.kind==='mesh').a.z);
});
