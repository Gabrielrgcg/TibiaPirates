import test from 'node:test';
import assert from 'node:assert/strict';
import {FishingExpedition} from '../src/simulation.mjs';
import {FishingCompetition} from '../src/competition.mjs';
import {objectById} from '../../naval/src/naval-core.mjs';
import {MORTAR} from '../../naval/src/weapon-profile.mjs';

for(const competition of [false,true])test(`${competition?'competition':'expedition'} uses the mounted mortar and preserves catch protection`,()=>{
 const w=competition?new FishingCompetition({crewSize:2}):new FishingExpedition({bots:false}),a=w.join('p',{team:'azure'});w.start();
 const s=w.ships[0],gun=s.mortars[0];assert.ok(gun);assert.equal(gun.pitch,MORTAR.restPitch);a.local={...objectById(gun.id,s).stand};assert.ok(w.interact('p',gun.id));
 a.input={aimX:s.x+40,aimY:s.y,aimZ:0};assert.ok(w.fireMortar(s,gun,a));assert.equal(w.projectiles.at(-1).kind,'mortar');assert.equal(gun.loaded,false);
 const c=w.creatures.find(c=>!c.mythic);c.claimedBy=competition?'coral':null;const hp=c.hp;
 w.artilleryImpact({x:c.x,y:c.y,z:c.z},{kind:'mortar',team:s.team,damage:180},c);assert.equal(c.hp,competition?hp:hp-180);
 if(competition){const rival=w.ships[1],hp=rival.hp;w.artilleryImpact({x:rival.x,y:rival.y,z:.85},{kind:'mortar',team:s.team,damage:180});assert.equal(rival.hp,hp);}
});
