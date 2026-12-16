import {test} from 'node:test';
import assert from 'node:assert/strict';
import {playerColorRegion,playerColors,DEFAULT_PLAYER_COLORS} from '../src/player-colors.mjs';
test('the four player colors target hair, torso cloth, trousers and boots while preserving skin and metal',()=>{
 assert.equal(playerColorRegion([220,160,10],{z:15,part:'warrior-body'}),1);
 assert.equal(playerColorRegion([15,40,85],{z:5,part:'warrior-body'}),2);
 assert.equal(playerColorRegion([15,40,85],{z:-7,part:'warrior-left-leg'}),3);
 assert.equal(playerColorRegion([88,56,36],{z:-16,part:'warrior-right-leg'}),4);
 assert.equal(playerColorRegion([64,66,65],{z:-16,part:'warrior-left-leg'}),4);
 for(const rgb of [[245,175,140],[110,110,108],[190,25,45]])assert.equal(playerColorRegion(rgb,{z:12,part:'warrior-body'}),0);
 assert.equal(playerColorRegion([160,120,30],{z:2,part:'warrior-sword'}),0);
 assert.deepEqual(playerColors({character:{outfit:{head:1,body:2,legs:3,feet:4}}}),{head:1,body:2,legs:3,feet:4});
 assert.deepEqual(playerColors({}),DEFAULT_PLAYER_COLORS);
});
