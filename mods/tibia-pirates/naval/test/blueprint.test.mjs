import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyBlueprint, validateBlueprint, rectangularHull } from '../src/blueprint.mjs';
import { defaultLayout } from '../src/ship-classes.mjs';
import { deckContains } from '../src/deck-geometry.mjs';
import { ShipWarsMatch, createCaravelBlueprint, segmentHullHit } from '../src/simulation.mjs';
import { publicShipLayout } from '../src/public-ships.mjs';
import { walkable, planDeckPath } from '../src/navigation.mjs';
import { shipObjects } from '../src/naval-core.mjs';
import constructionFixture from './fixtures/ship-blueprint.json' with {type:'json'};

test('browser construction agrees with the authoritative Lua launch fixture',()=>{
  const result=validateBlueprint(constructionFixture.blueprint,constructionFixture.blueprint.fittings.map(f=>f.model));
  assert.equal(result.ready,true);assert.deepEqual(result.spawns,constructionFixture.spawns);
});

test('a complete custom hull is seaworthy and all public stations remain reachable',()=>{
  const fittings=[['helm','boat-steering-wheel',-3,0],['rudder','rudder',-5,0],['rigging','lateen-tall',1,0],['repair','repair-chest',-3,2],['anchor-port','anchor-rope',-3,-3],['port-0','cannon-small',0,-3],['starboard-0','cannon-small',0,3]].map(([id,model,x,y])=>({id,model,x,y,rotation:0}));
  const result=validateBlueprint({...emptyBlueprint(),structures:rectangularHull(9,7),fittings},fittings.map(f=>f.model));
  assert.equal(result.ready,true,result.reason??result.error);assert.equal(result.layout.spawns.length,5);
  for(const mode of ['ship-wars','fishing'])for(let size=1;size<=5;size++){
    const layout=publicShipLayout(mode,size),world=new ShipWarsMatch({crewSize:size,bots:false,shipLoadouts:{azure:{layout},coral:{layout}}});
    const actor=world.join('a',{team:'azure'}),ship=world.ships[0],objects=shipObjects(ship);
    assert.ok(walkable(actor.local,objects,ship),`${mode}/${size}: blocked spawn`);
    for(const o of objects.filter(o=>o.kind!=='decoration'))assert.ok(planDeckPath(actor.local,o.stand,objects,ship).length,`${mode}/${size}: unreachable ${o.id}`);
  }
});

test('an empty dock is a saveable draft, never a seaworthy ship', () => {
  const result = validateBlueprint(emptyBlueprint());
  assert.equal(result.ok, true); assert.equal(result.status, 'empty'); assert.equal(result.ready, false);
});
test('structural geometry drives the visible deck and projectile hits', () => {
  const layout = { ...emptyBlueprint(), structures: rectangularHull(9, 5), fittings: defaultLayout('wooden-boat').fittings };
  const world = new ShipWarsMatch({ bots: false, shipLoadouts: { azure: { layout } } });
  const ship = world.ships[0];
  assert.equal(createCaravelBlueprint(ship).filter(p => p.kind === 'deck').length, 45);
  assert.equal(deckContains({ x: 4, y: 2 }, ship), true);
  assert.equal(deckContains({ x: 6, y: 2 }, ship), false);
  assert.equal(segmentHullHit({ x: ship.x + 6, y: ship.y + 6 }, { x: ship.x + 6, y: ship.y + 7 }, { ...ship, heading: 0 }), null);
});
test('draft validation rejects duplicates, out-of-envelope pieces and unowned equipment', () => {
  const part = rectangularHull(3, 3)[0];
  assert.equal(validateBlueprint({ ...emptyBlueprint(), structures: [part, part] }).ok, false);
  assert.equal(validateBlueprint({ ...emptyBlueprint(), structures: [{ ...part, x: 99 }] }).ok, false);
  const paid = { id: 'test', model: 'cannon-large', x: 0, y: 0, rotation: 0 };
  assert.equal(validateBlueprint({ ...emptyBlueprint(), fittings: [paid] }, []).ok, false);
});
test('all public crew sizes use actual human seats and the matching hull', () => {
  for (let size = 1; size <= 5; size++) {
    const layout = publicShipLayout('ship-wars', size);
    assert.equal(layout.classId, size === 1 ? 'wooden-boat' : size <= 3 ? 'caravel' : 'galleon');
    const world = new ShipWarsMatch({ crewSize: size, bots: false, teams: ['one', 'two'], shipLoadouts: { one: { layout }, two: { layout } } });
    assert.equal(world.crew.length, size * 2);
    for (let i = 0; i < size; i++) assert.ok(world.join(`p-${i}`, { team: 'one' }));
    assert.equal(world.join('extra', { team: 'one' }), null);
    world.step(1 / 30);
  }
});
