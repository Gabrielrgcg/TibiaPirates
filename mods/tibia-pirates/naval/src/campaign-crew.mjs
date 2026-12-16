import {PIRATE_HEROES} from './heroes.mjs';
export const HIRE_PRICE=500,MAX_HIRES=4;
export const CREW_JOBS=Object.freeze({helm:'Helm',sails:'Sails',gunner:'Gunner',repair:'Repair',deckhand:'Deckhand'});
export const legacyCrew=()=>[{heroId:'corsair',job:'helm'},{heroId:'marauder',job:'sails'},{heroId:'quartermaster',job:'repair'}];
export function editCrewRoster(source,command){
 const crew=structuredClone(source),{heroId,job}=command;
 if(!PIRATE_HEROES.some(h=>h.id===heroId))throw Error('Choose an ordinary pirate hero.');
 if(command.action==='hire'){
  if(crew.some(c=>c.heroId===heroId))throw Error('This hero is already hired.');
  if(crew.length>=MAX_HIRES)throw Error('Your four crew berths are full.');
  crew.push({heroId,job:'deckhand'});return {crew,cost:HIRE_PRICE};
 }
 if(command.action!=='assign'||!Object.hasOwn(CREW_JOBS,job))throw Error('Choose a valid crew job.');
 const member=crew.find(c=>c.heroId===heroId);if(!member)throw Error('Hire this hero first.');
 if(['helm','sails'].includes(job)&&crew.some(c=>c!==member&&c.job===job))throw Error('That job is already assigned.');
 member.job=job;return {crew,cost:0};
}
