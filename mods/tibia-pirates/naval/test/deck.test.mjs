import test from 'node:test';
import assert from 'node:assert/strict';
import { deckContains, deckFaces, deckHeightIndex } from '../src/deck-geometry.mjs';
import { createCaravelBlueprint } from '../src/simulation.mjs';
test('raised quarterdeck exposes solid vertical faces at arbitrary headings', () => {
  const blueprint = createCaravelBlueprint(), block = blueprint.find(p => p.kind === 'deck' && p.x === -4 && p.y === -1 && p.z > 1);
  for (const angle of [0, .42, 1.2, 2.3, 3.1, 4.5, 5.6]) {
    const faces = deckFaces(block, blueprint, angle);
    const allRaised = blueprint.filter(p => p.kind === 'deck' && p.z > 1).flatMap(p => deckFaces(p, blueprint, angle));
    assert.ok(allRaised.some(f => f.kind === 'side'));
    for (const face of faces.filter(f => f.kind === 'side')) assert.ok(Math.max(...face.points.map(p => p.z)) > Math.min(...face.points.map(p => p.z)));
  }
});

test('falling begins outside the actual rendered deck, including its stepped bow', () => {
  const decks = createCaravelBlueprint().filter(p => p.kind === 'deck');
  for (let x = -5.875; x < 6; x += .25) for (let y = -3.375; y < 3.5; y += .25) {
    const supported = decks.some(part => Math.abs(x - part.x) < .5 && Math.abs(y - part.y) < .5);
    assert.equal(deckContains({ x, y }), supported, `support mismatch at ${x}, ${y}`);
  }
});

test('indexed deck neighbors preserve raised risers and expose sides when topology changes', () => {
  const parts = [{ kind: 'deck', x: 0, y: 0, z: 1.85 }, { kind: 'deck', x: 1, y: 0, z: .85 }, { kind: 'deck', x: 0, y: 1, z: .85 }];
  const full = deckHeightIndex(parts), opened = deckHeightIndex(parts.slice(0, 2));
  for (const heading of [0, .7, 2, 4]) for (const part of parts) {
    assert.deepEqual(deckFaces(part, parts, heading, full), deckFaces(part, parts, heading));
  }
  assert.equal(full.get('0:1'), .85); assert.equal(opened.get('0:1'), undefined);
  const at = heading => deckFaces(parts[0], parts.slice(0, 2), heading, opened).filter(face => face.kind === 'side');
  assert.ok([0, 1, 2, 3].some(heading => at(heading).some(face => face.points.some(p => p.z === .85))));
});
import {makeShip,shipObjects} from '../src/naval-core.mjs';import {moveOnDeck} from '../src/crew-movement.mjs';
test('optional world obstacles join deck collision without becoming an operable station',()=>{const ship=makeShip('azure');ship.worldObstacles=[{id:'world-item:crate',kind:'decoration',collisionOnly:true,x:0,y:0,z:.85,solid:.35,stand:{x:0,y:.7}}];const object=shipObjects(ship).find(o=>o.id==='world-item:crate');assert(object);assert.equal(object.kind,'decoration');const hit=moveOnDeck({x:-1,y:0,z:.85},[object],1,0,1,false,undefined,ship);assert(hit.blockedIds.includes(object.id));delete ship.worldObstacles;assert.equal(shipObjects(ship).some(o=>o.id===object.id),false);});
