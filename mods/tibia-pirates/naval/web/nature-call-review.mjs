import {mountShipWars} from '../src/avatar-client.mjs';

const game=await mountShipWars({element:document.querySelector('#game')});
game.renderer.focusFleet=true;
game.renderer.pan.x=15;
game.renderer.zoom=.6;
game.renderer.cameraController.yaw=-Math.PI/2;
game.renderer.cameraController.pitches.third=.2;
game.renderer.cameraController.distance=8;
