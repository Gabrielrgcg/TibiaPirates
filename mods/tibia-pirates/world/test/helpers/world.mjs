import {PersistentWorld} from '../../simulation.mjs';
import {WorldStore} from '../../store.mjs';
import {lanternFixture} from '../../../naval/test/helpers/lantern.mjs';
import {sourceToWorld} from '../../../naval/src/lantern/map.mjs';
export function testWorld({file=':memory:'}={}){
 const atlas=lanternFixture();atlas.source=s=>sourceToWorld(s,atlas.layout);atlas.data={spells:[],monsters:[],spawns:[],shop:{buy:{},sell:{}}};
 const store=new WorldStore(file),world=new PersistentWorld({store,atlas,now:()=>100000}),c=store.createCharacter('owner',{name:'Control Mariner',sex:'male'}),a=world.join('owner',c.id);
 return {atlas,store,world,c,a,close(){world.close();store.close();}};
}
