import {BOUNTY_ART,DIFFICULTIES} from './bounty-rules.mjs';

/** Exact live type surrounds the unchanged two-view concept sheet. */
export function bountyPoster(act,quote){
  const poster=document.createElement('article');poster.className='bounty-poster';
  poster.setAttribute('aria-label',`${act.name}, bounty ${quote.gold.toLocaleString('en-US')} campaign gold, ${DIFFICULTIES[quote.difficulty].label}`);
  poster.innerHTML=`<div class="bp-authority">THE SUNDERED SEA • ADMIRALTY NOTICE</div><h2>WANTED</h2><div class="bp-charge">FOR CRIMES AGAINST THE LIVING</div><h3></h3><div class="bp-picture"></div><div class="bp-captions"></div><div class="bp-reward-label">BOUNTY REWARD</div><strong class="bp-amount"></strong><div class="bp-currency">CAMPAIGN GOLD</div><div class="bp-threat"></div><div class="bp-ship"></div>`;
  poster.querySelector('h3').textContent=act.name;
  const picture=poster.querySelector('.bp-picture');
  if(act.villains.length===1){
    const image=new Image();image.src=`${BOUNTY_ART}/concepts/${act.id}.webp`;image.alt=`${act.name}, original full-body front and side concept views`;picture.append(image);
    poster.querySelector('.bp-captions').textContent='FRONT VIEW                                      SIDE PROFILE';
  }else{
    picture.classList.add('bp-crew');
    for(const id of act.villains){const image=new Image();image.src=`${BOUNTY_ART}/concepts/${id}.webp`;image.alt=`${id}, front and side`;picture.append(image);}
    const ship=new Image();ship.src=`${BOUNTY_ART}/ghost-ship.webp`;ship.alt=act.ship;picture.append(ship);
    poster.querySelector('.bp-captions').textContent='ALL FIVE • ONE GHOST SHIP';
  }
  poster.querySelector('.bp-amount').textContent=quote.gold.toLocaleString('en-US');
  poster.querySelector('.bp-threat').textContent=`${DIFFICULTIES[quote.difficulty].label.toUpperCase()} • THREAT ${quote.risk}`;
  poster.querySelector('.bp-ship').textContent=act.ship.toUpperCase();
  return poster;
}
