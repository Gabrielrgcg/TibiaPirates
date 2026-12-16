import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {voyageHudState,mountVoyageHud,crewRosterChanged} from '../src/voyage-hud.mjs';
import {BountyCampaign} from '../src/bounty-campaign.mjs';
import {legacyCrew} from '../src/campaign-crew.mjs';
import {PIRATE_HEROES} from '../src/heroes.mjs';
import {starterBoat} from '../src/campaign-shipyard.mjs';

test('loading a fourth campaign helper refreshes same-team rows before HUD and snapshot handling',()=>{
 const legacy=new BountyCampaign({index:5}),before=legacy.crew.filter(a=>a.team==='azure');
 const hires=legacyCrew(),extra=PIRATE_HEROES.find(h=>!hires.some(c=>c.heroId===h.id));
 const loaded=new BountyCampaign({index:5,profile:{boat:starterBoat(),crew:[...hires,{heroId:extra.id,job:'deckhand'}]}}),after=loaded.crew.filter(a=>a.team==='azure');
 const rows=before.map(a=>({dataset:{crew:a.id}}));assert.equal(before.length,4);assert.equal(after.length,5);
 assert.equal(crewRosterChanged(rows,before),false);
 assert.equal(crewRosterChanged(rows,after),true,'the fifth actor needs a DOM row even though the team is unchanged');
 const refreshed=after.map(a=>({dataset:{crew:a.id}}));assert.equal(crewRosterChanged(refreshed,after),false);
 assert.equal(crewRosterChanged(refreshed,before),true);assert.equal(crewRosterChanged(refreshed,[...after].reverse()),true);
 assert.equal(crewRosterChanged(refreshed,loaded.crew.filter(a=>a.team==='coral')),true);
});
test('shared voyage HUD uses authoritative hull, remaining time and route progress in all modes',()=>{
 const ship={hp:300,maxHp:1200,wind:{x:3,y:4},current:{x:0,y:1}};
 assert.deepEqual(voyageHudState({time:300,duration:600,mode:'fishing'},ship),{health:.25,remaining:300,progress:.5,label:'TIME AT SEA',wind:ship.wind,current:ship.current});
 const c=voyageHudState({time:30,duration:900,campaign:{progress:.7}},ship);assert.equal(c.progress,.7);assert.equal(c.label,'VOYAGE');assert.equal(c.remaining,870);
 assert.equal(voyageHudState({time:100,duration:400},ship).label,'THE WATCH');
 assert.equal(voyageHudState({time:1000,duration:600},{...ship,hp:-20}).health,0);assert.equal(voyageHudState({time:1000,duration:600},ship).remaining,0);
});

test('HUD markup does not reuse any full-screen overlay class from the standalone Pirates menu',t=>{
 const previous=globalThis.document,children=[];
 const element=()=>Object.assign(new EventTarget(),{classList:{add(){},remove(){}},append(...nodes){children.push(...nodes);},replaceChildren(){},remove(){},setAttribute(){},querySelector(){return element();},querySelectorAll(){return [];},showModal(){this.open=true;},close(){this.open=false;}});
 globalThis.document=Object.assign(new EventTarget(),{createElement:element,head:element(),querySelector(){return null;}});t.after(()=>{if(previous===undefined)delete globalThis.document;else globalThis.document=previous;});
 const hud=mountVoyageHud(element()),markup=hud.element.innerHTML;
 const styles=readFileSync(new URL('../../../../web/style.css',import.meta.url),'utf8');
 const overlays=new Set([...styles.matchAll(/\.([\w-]+)\s*\{([^{}]*)\}/g)].filter(([, ,body])=>/position\s*:\s*fixed/.test(body)&&/inset\s*:\s*0\b/.test(body)).map(([,name])=>name));
 assert.match(styles,/\.modes\s*\{/,'uses the standalone lobby stylesheet');
 const classes=[...markup.matchAll(/class="([^"]+)"/g)].flatMap(([,value])=>value.split(/\s+/));
 assert.deepEqual(classes.filter(name=>overlays.has(name)),[],'HUD children must not become full-screen lobby overlays');hud.dispose();
});
