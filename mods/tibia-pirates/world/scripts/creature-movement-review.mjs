import assert from 'node:assert/strict';

const rookgaardMovement={
  Orc:'Walk',Troll:'Walk',Rotworm:'Crawl',Rat:'Scurry',Spider:'Crawl','Poison Spider':'Crawl',Deer:'Walk',Wolf:'Walk',Bug:'Crawl',
  Snake:'Slither',Rabbit:'Hop','Cave Rat':'Scurry',Skeleton:'Walk',Chicken:'Walk',Goblin:'Walk',
  Wasp:'Fly',Bear:'Walk','Orc Spearman':'Walk',Sheep:'Walk',Minotaur:'Walk',Ghoul:'Walk'
};

// Runs in the game tab against the model used for the actual GPU capture.
async function observe(id,move,wasp){
  const T=await import('/pirates/modules/naval/vendor/three/three.module.min.js');
  const r=window.qa.renderer,library=r.outfitPainter.creatureModels;
  const e=library.instances.get(id),actions=[],samples=[],bounds={};
  const skins=[];e.mesh.traverse(o=>{if(o.isSkinnedMesh)skins.push(o);});
  const wing=wasp&&skins[0].skeleton.bones.find(b=>/wing/i.test(b.name));
  const until=performance.now()+30000;
  while(performance.now()<until){
    const actor=r.viewState?.crew.find(a=>a.id===id),clip=e.action.getClip().name;
    if(actor&&r.perspective.crews.get(id)?.visible&&e.key?.startsWith(clip+':')){
      if(actions.at(-1)!==clip)actions.push(clip);
      if(wasp){
        e.mesh.updateMatrixWorld(true);
        const box=new T.Box3();
        for(const skin of skins){skin.computeBoundingBox();box.union(skin.boundingBox.clone().applyMatrix4(skin.matrixWorld));}
        const b=bounds[clip]??={bottom:Infinity,top:-Infinity,wing:[],origin:e.mesh.position.y};
        b.bottom=Math.min(b.bottom,box.min.y);b.top=Math.max(b.top,box.max.y);
        if(wing)b.wing.push(wing.quaternion.toArray());
      }
      if(clip===move){
        const from=r.frameBeforeCrew.get(id);
        const finishing=r.terrainAlpha<1&&from?.moving&&
          (from.worldPosition.x!==actor.worldPosition.x||from.worldPosition.y!==actor.worldPosition.y);
        samples.push({x:actor.worldPosition.x,y:actor.worldPosition.y,time:e.action.time,clock:e.mixer.time,
          facingError:Math.abs(e.mesh.rotation.y-actor.facing-Math.PI/2-e.asset.yaw),moving:actor.moving||finishing});
      }
      if(actions.length>=3)break;
    }
    await new Promise(ok=>setTimeout(ok,85));
  }
  return {actions,samples,duration:e.asset.move.duration,bounds,scale:e.mesh.scale.toArray(),lift:e.mesh.position.y,
    texturedSkin:skins.length>0&&skins.every(s=>[].concat(s.material).every(m=>m.map))};
}

export async function verifyMovement({world,spawns,spawn,browser,report,roster=Object.entries(rookgaardMovement)}){
  for(const [name,move,looktype] of roster){
    const def=[...world.species.values()].find(d=>d.name.toLowerCase()===name.toLowerCase());
    assert.ok(def,'native catalogue entry for '+name);
    if(looktype!==undefined)assert.equal(def.looktype,looktype,name+' native looktype');
    const id='review-'+def.id.replaceAll(' ','-'),s={...spawn,id,type:def.id,floor:7,respawn:60};
    const review={...def,hostile:false,speed:95,range:2,fleeAt:0,attacks:[],defenses:[],summons:[]};
    world.species.set(def.id,review);spawns.push(s);
    try{
      await browser.wait(()=>browser.evaluate(`(()=>{
        const id=${JSON.stringify(id)},r=qa.renderer;
        return r.perspective.crews.get(id)?.visible&&r.outfitPainter.creatureModels.instances.get(id)?.key?.startsWith('Idle:');
      })()`));
      await browser.evaluate('window.observation=('+observe.toString()+')('+[id,move,name==='Wasp'].map(x=>JSON.stringify(x)).join(',')+');true');
      await new Promise(ok=>setTimeout(ok,name==='Wasp'?1400:350));
      const start={...world.monsters.get(id)};
      review.hostile=true;
      const {actions,samples,duration,bounds,scale,lift,texturedSkin}=await browser.evaluate('observation');
      assert(texturedSkin,name+' skinned and textured');
      if(looktype!==undefined){assert.deepEqual(scale,[1,1,1]);assert.equal(lift,0);}
      assert.deepEqual(actions,['Idle',move,'Idle'],name+' clip sequence');
      assert(samples.length>3&&samples.every(s=>s.moving&&s.facingError<.001),name+' movement flag and heading');
      const tiles=new Set(samples.map(s=>Math.floor(s.x)+','+Math.floor(s.y)));
      assert(tiles.size>=4,name+' must keep moving across several tiles');
      const first=samples[0];
      for(const s of samples){
        const turns=((s.clock-first.clock)-(s.time-first.time))/duration;
        assert(Math.abs(turns-Math.round(turns))<.001,name+' action restarted between steps');
      }
      const end=world.monsters.get(id),distance=Math.hypot(end.x-start.x,end.y-start.y);
      assert(distance>3&&!end.moving,name+' settled at the end of the chase');
      report[name]={looktype:def.looktype,actions,tiles:tiles.size,distance,loops:Math.floor((samples.at(-1).clock-first.clock)/duration)};
      assert(report[name].loops>=1,name+' movement clip looped');
      if(name==='Wasp'){
        for(const [clip,measure] of Object.entries(bounds)){
          const {bottom,top,wing,origin}=measure;
          assert(Math.abs(origin)<.001&&bottom>.02,clip+' uses the authored hover');
          assert(wing.some(q=>q.some((v,j)=>Math.abs(v-wing[0][j])>.01)),clip+' wingbeats');
          report[name][clip]={bottom,top};
        }
      }
      console.log(name,JSON.stringify(report[name]));
    }finally{
      world.removeMonster(id);spawns.splice(spawns.indexOf(s),1);world.species.set(def.id,def);
    }
  }
}
