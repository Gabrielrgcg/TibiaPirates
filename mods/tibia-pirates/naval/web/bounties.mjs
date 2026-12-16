import {mountBountyCampaign} from '../src/arcade-client.mjs';
const game=mountBountyCampaign({element:document.body});
addEventListener('pagehide',()=>game.dispose(),{once:true});
