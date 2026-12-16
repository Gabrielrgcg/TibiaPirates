import assert from 'node:assert/strict';

export function finishBossDefeat(world,playerId){
 assert.equal(world.campaignPhase,'boss-defeat');
 const scene=world.defeatCutscene;
 for(let n=0;n<Math.ceil(scene.travelSeconds*10)+1;n++)world.step(.1);
 assert.equal(world.ships[1].sinking,0);
 assert.equal(world.campaignCommand(playerId,{action:'defeat-camera-ready',sceneId:scene.id}).ok,true);
 for(let n=0;n<Math.ceil((scene.sinkSeconds+scene.holdSeconds)*10)+1;n++)world.step(.1);
 assert.equal(world.campaignPhase,'reward');
}
