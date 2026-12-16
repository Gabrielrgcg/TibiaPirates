import * as T from '../../naval/vendor/three/three.module.min.js';
import {clone} from '../../naval/vendor/three/utils/SkeletonUtils.js';
import {pirateLoader} from '../../naval/src/hero-models.mjs';

// Heights fit the four native sprite footprints at 32 px/m. Yaw aligns the authored forward axis (radians).
const sheep={file:'sheep-animated.glb',move:'Walk',height:.635,yaw:-.279};
const CREATURE_MODELS = {
  112: {file:'Scarlet_Reef_Crab-game.glb', idle:'Alert idle', move:'Walk', height:.38, yaw:-Math.PI/2},
  55: {file:'Behemoth-animated.glb', move:'Walk', height:2.2, hover:0},
  17: {file:'Bonelord-animated.glb', move:'Move', height:1.15, hover:.32},
  26: {file:'Rotworm-animated.glb', move:'Crawl', height:.92, hover:0},
  5: {file:'Orc-animated.glb', move:'Walk'},
  15: {file:'Troll-animated.glb', move:'Walk', height:1.437},
  21: {file:'Rat-animated.glb', move:'Scurry', height:0.252, yaw:0.07},
  30: {file:'spider-animated.glb', move:'Crawl', height:0.285, yaw:0.251},
  36: {file:'poison-spider-animated.glb', move:'Crawl', height:0.376, yaw:0.251},
  31: {file:'deer-animated.glb', move:'Walk', height:1.116, yaw:-0.079},
  27: {file:'wolf-animated.glb', move:'Walk', height:0.993},
  45: {file:'bug-animated.glb', move:'Crawl', height:0.318},
  28: {file:'snake-animated.glb', move:'Slither', height:0.123, yaw:0.066},
  74: {file:'rabbit-animated.glb', move:'Hop', height:0.312},
  56: {file:'cave-rat-animated.glb', move:'Scurry', height:0.295, yaw:0.148},
  33: {file:'skeleton-animated.glb', move:'Walk', height:1.54, yaw:-0.198},
  111: {file:'chicken-animated.glb', move:'Walk', height:0.928, yaw:0.361},
  61: {file:'goblin-animated.glb', move:'Walk', height:1.024, yaw:-0.251},
  44: {file:'wasp-animated.glb', move:'Fly', height:0.518, yaw:-0.079, labelHeight:0.9},
  16: {file:'bear-animated.glb', move:'Walk', height:0.913, yaw:-0.059},
  50: {file:'orc-spearman-animated.glb', move:'Walk', yaw:0.217},
  14: sheep,
  13: {...sheep,fleeceColor:0x48474b},
  25: {file:'minotaur-animated.glb', move:'Walk', yaw:-0.279},
  18: {file:'ghoul-animated.glb', move:'Walk', height:1.412, yaw:0.183},
  69: {file:'dwarf-animated.glb', move:'Walk', yaw:-0.2171},
  70: {file:'dwarf-guard-animated.glb', move:'Walk', yaw:-0.2273},
  7: {file:'orc-warrior-animated.glb', move:'Walk', yaw:-0.2793},
  71: {file:'dwarf-soldier-animated.glb', move:'Walk', yaw:-0.1185},
  8: {file:'orc-berserker-animated.glb', move:'Walk', yaw:-0.2961},
  22: {file:'cyclops-animated.glb', move:'Walk', yaw:-0.2793},
  34: {file:'dragon-animated.glb', move:'Walk'},
  37: {file:'demon-skeleton-animated.glb', move:'Walk', yaw:-0.1979},
  19: {file:'slime-animated.glb', move:'Ooze'},
  76: {file:'swamp-troll-animated.glb', move:'Walk', yaw:-0.3608},
  24: {file:'minotaur-archer-animated.glb', move:'Walk', yaw:-0.2642},
  62: {file:'elf-animated.glb', move:'Walk', yaw:-0.1698},
  6: {file:'orc-shaman-animated.glb', move:'Walk', yaw:-0.2642},
  122: {file:'bat-animated.glb', move:'Fly', yaw:0.2273},
  129: {file:'bandit-animated.glb', move:'Walk', yaw:-0.1979},
  43: {file:'scorpion-animated.glb', move:'Crawl', yaw:0.2961},
  137: {file:'amazon-animated.glb', move:'Walk', yaw:-0.0793},
  29: {file:'minotaur-guard-animated.glb', move:'Walk', yaw:-0.2506},
  131: {file:'wild-warrior-animated.glb', move:'Walk', yaw:-0.2094},
  59: {file:'orc-leader-animated.glb', move:'Walk', yaw:-0.2961},
  23: {file:'minotaur-mage-animated.glb', move:'Walk', yaw:-0.2273},
  130: {file:'warlock-animated.glb', move:'Walk', yaw:-0.2793},
  134: {file:'smuggler-animated.glb', move:'Walk', yaw:-0.1396},
  39: {file:'dragon-lord-animated.glb', move:'Walk'},
  63: {file:'elf-arcanist-animated.glb', move:'Walk', yaw:-0.2506},
  60: {file:'pig-animated.glb', move:'Walk'},
  38: {file:'giant-spider-animated.glb', move:'Crawl', yaw:0.2642},
  124: {file:'centipede-animated.glb', move:'Crawl', yaw:-0.0918},
  40: {file:'fire-devil-animated.glb', move:'Walk', yaw:-0.315},
  48: {file:'ghost-animated.glb', move:'Glide', yaw:-0.2171},
  219: {file:'tarantula-animated.glb', move:'Crawl', yaw:0.2642},
  139: {file:'valkyrie-animated.glb', move:'Walk', yaw:-0.1248},
  3: {file:'war-wolf-animated.glb', move:'Walk'},
  4: {file:'orc-rider-animated.glb', move:'Ride', yaw:0.1584},
  54: {file:'witch-animated.glb', move:'Walk', yaw:-0.0851},
  2: {file:'orc-warlord-animated.glb', move:'Walk', yaw:-0.2793},
  67: {file:'stone-golem-animated.glb', move:'Walk', yaw:0.2171},
  41: {file:'lion-animated.glb', move:'Walk'},
  66: {file:'dwarf-geomancer-animated.glb', move:'Walk', yaw:-0.1698},
  65: {file:'mummy-animated.glb', move:'Walk', yaw:-0.3364},
  78: {file:'banshee-animated.glb', move:'Glide'},
  53: {file:'frost-troll-animated.glb', move:'Walk', yaw:-0.3608},
  128: {file:'stalker-animated.glb', move:'Walk', yaw:-0.1782},
  108: {file:'elder-bonelord-animated.glb', move:'Float', yaw:0.2171},
  32: {file:'dog-animated.glb', move:'Walk'},
  152: {file:'assassin-animated.glb', move:'Walk', yaw:-0.2642},
  57: {file:'monk-animated.glb', move:'Walk', yaw:-0.2384},
  49: {file:'fire-elemental-animated.glb', move:'Surge', yaw:0.1077},
  68: {file:'vampire-animated.glb', move:'Walk', yaw:-0.1876},
  225: {file:'dark-monk-animated.glb', move:'Walk', yaw:-0.2384},
  35: {file:'demon-animated.glb', move:'Walk', yaw:0.2171},
  100: {file:'crypt-shambler-animated.glb', move:'Walk', yaw:-0.3364},
  109: {file:'gazer-animated.glb', move:'Float'}
};

export const creatureModelFiles=Object.freeze([...new Set(Object.values(CREATURE_MODELS).map(model=>model.file))]);

function modelFor(actor){
  if(actor.creature||actor.terrainSupport==='creature')return CREATURE_MODELS[actor.nativeLooktype];
}

function releaseAsset(scene){
  const textures=new Set();
  scene.traverse(node=>{
    if(!node.isMesh)return;
    node.skeleton?.dispose();
    node.geometry.dispose();
    for(const material of [].concat(node.material)){
      for(const value of Object.values(material))if(value?.isTexture)textures.add(value);
      material.dispose();
    }
  });
  for(const texture of textures){texture.dispose();texture.image?.close?.();}
}

export class CreatureModels {
  constructor(load=url=>pirateLoader().loadAsync(url), revision){
    this.revision=revision;
    this.load=load;
    this.assets=new Map();
    this.instances=new Map();
  }
  asset(def){
    if(this.assets.has(def))return this.assets.get(def);
    this.assets.set(def,null);
    const url=new URL('./assets/creatures/'+def.file,import.meta.url);
    if(this.revision)url.searchParams.set('edit',this.revision);
    void this.load(url.href).then(({scene,animations})=>{
      if(this.disposed){releaseAsset(scene);return;}
      const idle=T.AnimationClip.findByName(animations,def.idle??'Idle'),move=T.AnimationClip.findByName(animations,def.move);
      if(!idle||!move){releaseAsset(scene);throw Error('Missing creature animation in '+def.file);}
      if(def.fleeceColor){
        let fleece;
        scene.traverse(part=>{
          if(!part.isMesh||!/^(Thorax|Wool|Fleece|Tail)/.test(part.name))return;
          fleece??=part.material.clone();
          fleece.color.setHex(def.fleeceColor);part.material=fleece;
        });
      }
      const bounds=new T.Box3().setFromObject(scene);
      // Models exported in game units already carry their ground or hover offset.
      const scale=def.height===undefined?1:def.height/(bounds.max.y-bounds.min.y);
      const lift=def.height===undefined?0:(def.hover??0)-bounds.min.y*scale;
      const top=def.labelHeight??bounds.max.y*scale+lift;
      this.assets.set(def,{scene,idle,move,scale,yaw:def.yaw??0,lift,top});
    }).catch(error=>console.warn('Could not load '+def.file,error));
    return null;
  }
  entry(actor,clock){
    const def=modelFor(actor);
    if(!def)return null;
    const asset=this.asset(def);
    if(!asset)return null;
    let entry=this.instances.get(actor.id);
    if(entry?.asset!==asset){
      this.release(actor.id);
      const mesh=clone(asset.scene);
      mesh.scale.setScalar(asset.scale);
      mesh.position.y=asset.lift;
      entry={asset,mesh,mixer:new T.AnimationMixer(mesh),clock};
      this.instances.set(actor.id,entry);
    }
    this.pose(entry,actor,clock);
    return entry;
  }
  clipFor(actor,asset){
    if(actor.moving)return asset.move;
    // Play out the last moving segment until the displayed position reaches the stop.
    const from=this.interpolatingFrom?.get(actor.id);
    if(from?.moving&&from.nativeLooktype===actor.nativeLooktype&&from.worldPosition&&actor.worldPosition){
      if(from.worldPosition.x!==actor.worldPosition.x||from.worldPosition.y!==actor.worldPosition.y)return asset.move;
    }
    return asset.idle;
  }
  pose(entry,actor,clock){
    const clip=this.clipFor(actor,entry.asset);
    if(entry.action?.getClip()!==clip){
      entry.action?.stop();
      entry.action=entry.mixer.clipAction(clip).reset().setLoop(T.LoopRepeat,Infinity).play();
      entry.mixer.update(0);
    }else if(clock>entry.clock){
      entry.mixer.update((clock-entry.clock)/1000);
    }
    entry.clock=clock;
    entry.mesh.rotation.y=actor.facing+Math.PI/2+entry.asset.yaw;
  }
  retain(actors,clock,interpolatingFrom){
    this.interpolatingFrom=interpolatingFrom;
    const active=new Set();
    for(const a of actors){
      const entry=this.instances.get(a.id);
      if(entry&&this.assets.get(modelFor(a))===entry.asset){
        active.add(a.id);
        // Hidden actors need state transitions, but only visible poses need bone evaluation each frame.
        if(clock!==undefined&&(entry.action.getClip()!==this.clipFor(a,entry.asset)||clock<entry.clock))this.pose(entry,a,clock);
      }
    }
    for(const id of this.instances.keys())if(!active.has(id))this.release(id);
  }
  hit(id,raycaster,foot){
    const {mesh}=this.instances.get(id);
    // The capture scene is relative to the foot. Translate the ray into that same space.
    const offset=new T.Vector3(foot.x,foot.z,-foot.y);
    const localRay=new T.Raycaster(raycaster.ray.origin.clone().sub(offset),raycaster.ray.direction,raycaster.near,raycaster.far);
    mesh.updateMatrixWorld(true);
    return localRay.intersectObject(mesh,true)[0]?.point.add(offset);
  }
  release(id){
    const entry=this.instances.get(id);
    if(!entry)return;
    entry.mixer.stopAllAction();
    entry.mixer.uncacheRoot(entry.mesh);
    entry.mesh.traverse(node=>node.skeleton?.dispose());
    this.instances.delete(id);
  }
  dispose(){
    this.disposed=true;
    this.retain([]);
    for(const asset of this.assets.values())if(asset)releaseAsset(asset.scene);
    this.assets.clear();
  }
}
