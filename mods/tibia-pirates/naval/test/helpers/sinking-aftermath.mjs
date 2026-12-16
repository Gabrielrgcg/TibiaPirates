import assert from 'node:assert/strict';
export function finishSinkingAftermath(world){
 assert.equal(world.phase,'aftermath');
 while(world.sinkingAftermath.elapsed<9.9-1e-7)world.step(Math.min(.1,9.9-world.sinkingAftermath.elapsed));
 assert.equal(world.phase,'aftermath');
 world.step(.1);
}
