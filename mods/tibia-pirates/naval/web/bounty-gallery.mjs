import {BOUNTY_ACTS,encounterQuote} from '../src/bounty-rules.mjs';
import {bountyPoster} from '../src/bounty-poster.mjs';
const select=document.querySelector('select'),root=document.querySelector('#posters');
function render(){root.replaceChildren(...BOUNTY_ACTS.map((act,i)=>{const poster=bountyPoster(act,encounterQuote(i,select.value));poster.id='poster-'+act.id;return poster;}));}
select.addEventListener('change',render);render();
