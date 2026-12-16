import test from 'node:test';
import assert from 'node:assert/strict';
import {PreparationBudget} from '../src/preparation-budget.mjs';

test('one deadline is shared by resumable world jobs without forcing work after expiry',()=>{
 let time=0,steps=0;
 function* work(){for(let i=0;i<6;i++){steps++;time++;yield;}return 'ready';}
 const a=work(),b=work(),budget=new PreparationBudget(2,()=>time);
 assert.equal(budget.advance(a).done,false);assert.equal(steps,2);
 assert.equal(budget.advance(b).done,false);assert.equal(steps,2);
 assert.equal(new PreparationBudget(20,()=>time).advance(a).value,'ready');
});
