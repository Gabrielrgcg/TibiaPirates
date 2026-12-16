import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {ShipWarsMatch,applyShipLayout} from '../src/simulation.mjs';
import {FishingExpedition} from '../../fishing/src/simulation.mjs';
import {FishingCompetition} from '../../fishing/src/competition.mjs';
import {prepareSnapshot,SnapshotDecoder} from '../src/snapshot-codec.mjs';
import {SnapshotWriter} from '../src/snapshot-writer.mjs';
import {snapshotMetadata} from '../src/snapshot-metadata.mjs';
import {constructionHull} from '../src/ship-construction.mjs';
import {defaultLayout} from '../src/ship-classes.mjs';
import {personalSnapshot} from '../src/personal-spotting.mjs';

const layout=()=>({...defaultLayout(),version:2,classId:'custom',...constructionHull(29,11,'two-deck')});
for(const Type of [ShipWarsMatch,FishingExpedition,FishingCompetition])test(`${Type.name} broadcasts reuse detached layout and component revisions without freezing ordinary snapshots`,()=>{
 const world=new Type({bots:false}),ship=world.ships[0];applyShipLayout(ship,layout(),1);
 const first=world.snapshot({immutableMetadata:true}),next=world.snapshot({immutableMetadata:true});
 assert.equal(first.ships[0].layout,next.ships[0].layout);
 assert.equal(first.ships[0].fittings,next.ships[0].fittings);
 assert.equal(first.ships[0].components,next.ships[0].components);
 assert.notEqual(first.ships[0].layout,ship.layout);assert.ok(Object.isFrozen(first.ships[0].layout));
 const a=prepareSnapshot(first),b=prepareSnapshot(next);
 assert.equal(a.normalized.ships[0].layout,b.normalized.ships[0].layout);
 assert.equal(a.normalized.ships[0].componentHealth,b.normalized.ships[0].componentHealth);
 const wrappedA=prepareSnapshot({state:first,career:{coins:1}}),wrappedB=prepareSnapshot({state:next,career:{coins:2}});
 assert.equal(wrappedA.normalized.state.ships[0].layout,wrappedB.normalized.state.ships[0].layout);
 const ordinary=world.snapshot();ordinary.ships[0].layout.fittings[0].x+=1;ordinary.ships[0].components[0].hp=1;
 assert.notEqual(ordinary.ships[0].layout.fittings[0].x,ship.layout.fittings[0].x);
 const component=ship.components[0],oldHp=first.ships[0].components[0].hp;component.hp--;ship.damageRevision++;
 const damaged=world.snapshot({immutableMetadata:true});assert.equal(damaged.ships[0].layout,first.ships[0].layout);
 assert.notEqual(damaged.ships[0].components,first.ships[0].components);assert.equal(first.ships[0].components[0].hp,oldHp);
 const changed=layout();changed.fittings[0].x+=.25;applyShipLayout(ship,changed,2);
 const refit=world.snapshot({immutableMetadata:true});assert.notEqual(refit.ships[0].layout,first.ships[0].layout);
 assert.equal(first.ships[0].layout.fittings[0].x,next.ships[0].layout.fittings[0].x);
});

test('revisioned JSON preparation preserves normal JSON semantics and shares only explicit metadata',()=>{
 const staticValue=snapshotMetadata({nested:{x:1},missing:undefined,nan:NaN});
 const values=()=>({staticValue,array:[undefined,NaN,new Date(0)],missing:undefined,keyed:{toJSON:key=>key}});
 const a=prepareSnapshot(values()),b=prepareSnapshot(values());
 assert.equal(a.json,JSON.stringify(values()));assert.deepEqual(a.normalized,JSON.parse(a.json));
 assert.equal(a.normalized.staticValue,b.normalized.staticValue);assert.notEqual(a.normalized.array,b.normalized.array);
 assert.throws(()=>prepareSnapshot({big:1n}),TypeError);assert.throws(()=>prepareSnapshot(Object(1n)),TypeError);const cycle={};cycle.self=cycle;assert.throws(()=>prepareSnapshot(cycle),TypeError);
 for(const value of [new Number(5),new Boolean(false),new String('x'),new Date(0),[undefined,NaN]])assert.equal(prepareSnapshot(value).json,JSON.stringify(value));
});

test('refit while backpressured resumes with a complete private keyframe and retains old layouts',()=>{
 class Stream extends EventEmitter{packets=[];blocked=true;writableLength=0;write(s){this.packets.push(s);return !this.blocked;}}
 const world=new ShipWarsMatch({bots:false}),ship=world.ships[0];applyShipLayout(ship,layout(),1);
 const stream=new Stream(),writer=new SnapshotWriter(stream,{delta:true}),decoder=new SnapshotDecoder();
 const decode=text=>{const [,event,data]=/^event: (.+)\ndata: (.+)\n\n$/.exec(text);return decoder.receive(event,JSON.parse(data));};
 writer.send({state:world.snapshot({immutableMetadata:true}),career:{coins:7}});const old=decode(stream.packets[0]);
 const changed=layout();changed.fittings[0].x+=.25;applyShipLayout(ship,changed,2);
 writer.send({state:world.snapshot({immutableMetadata:true}),career:{coins:7}});ship.x++;writer.send({state:world.snapshot({immutableMetadata:true}),career:{coins:7}});
 stream.blocked=false;stream.emit('drain');assert.match(stream.packets[1],/^event: snapshot-keyframe/);
 const latest=decode(stream.packets[1]);assert.equal(latest.state.ships[0].x,ship.x);assert.equal(latest.career.coins,7);
 assert.notEqual(latest.state.ships[0].layout.fittings[0].x,old.state.ships[0].layout.fittings[0].x);
 assert.ok(latest.state.ships[0].layout.structures.some(p=>p.deck===1));stream.emit('close');
});

test('in-place cosmetic revisions invalidate layout metadata and previous frames stay detached',()=>{
 const world=new ShipWarsMatch({bots:false}),ship=world.ships[0];applyShipLayout(ship,layout(),1);
 const before=world.snapshot({immutableMetadata:true});ship.layout.appearances={helm:'boat-steering-wheel'};ship.equipmentRevision++;
 const after=world.snapshot({immutableMetadata:true});assert.notEqual(after.ships[0].layout,before.ships[0].layout);assert.equal(before.ships[0].layout.appearances,undefined);
});

test('shared broadcast layouts never bypass per-player visibility or private envelopes',()=>{
 const world=new ShipWarsMatch({bots:false}),a=world.join('a',{team:'azure'}),b=world.join('b',{team:'coral'});world.ships[1].x+=400;
 const state=world.snapshot({immutableMetadata:true});const one=prepareSnapshot({state:personalSnapshot(state,a.id),career:{coins:7}}),two=prepareSnapshot({state:personalSnapshot(state,b.id),career:{coins:9}});
 assert.equal(one.normalized.state.ships.length,1);assert.equal(two.normalized.state.ships.length,1);assert.equal(one.normalized.state.ships[0].id,'azure');assert.equal(two.normalized.state.ships[0].id,'coral');assert.equal(one.normalized.career.coins,7);assert.equal(two.normalized.career.coins,9);
});
