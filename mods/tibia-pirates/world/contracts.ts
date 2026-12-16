import type {Outfit} from '../../../lobby/src/protocol/messages';
export interface WorldCharacterSummary {id:string;name:string;sex:'male'|'female';outfit:Outfit;level:number;location:string;createdAt:number;}
export type WorldActivity='world'|'arcade'|'ship-wars'|'fishing';
export interface WorldPosition {x:number;y:number;z:number;}
export interface LandDestination {space:'land';x:number;y:number;surfaceId:string;}
export interface ShipDestination {space:'ship';shipId:string;x:number;y:number;deck:0|1;}
export interface InventoryItem {uid:string;type:number|string;count:number;parent:string;slot?:string;charges?:number;actionId?:number;burnUntil?:number;fuel?:number;nativeSource?:string;}
export interface WorldSupport {kind:'land'|'ship'|'water'|'air';surfaceId?:string;shipId?:string;floor?:number;}
export interface Locomotion {moving:boolean;running:boolean;facing:number;position:WorldPosition;support:WorldSupport;acknowledgedInput:{sequence:number;elapsed:number}|null;}
export interface NpcInteraction {action:'interact';targetId:string;receipt:string;}
export interface InventoryCommand {action:'move-item';uid:string;parent:string;slot?:string;receipt:string;}
export interface PvpCommand {action:'pvp';enabled:boolean;receipt:string;}
export interface DoorDelta {revision:number;values:Array<[string,boolean]>;}
export interface PersistentVessel {id:string;owner:string;name:string;status:'berthed'|'afloat'|'sunk';crew:string[];baseValue:number;fittings:Array<{id:string;value:number}>;cargo:InventoryItem[];position:{x:number;y:number;heading:number}|null;}

export interface CastCommand {action:'cast';spellId:string;targetId?:string;uid?:string;receipt:string;}
export interface TradeCommand {action:'trade-offer'|'trade-update'|'trade-confirm'|'trade-cancel';otherId?:string;tradeId?:string;give?:string[];receive?:string[];items?:string[];receipt:string;}
export interface ShipCommand {action:'board'|'disembark'|'repair'|'recover-boat'|'build-boat';shipId?:string;npcId?:string;payment?:'gold'|'materials';receipt:string;}
export type MechanismCommand=NpcInteraction;
export interface InventoryState {revision:number;items:InventoryItem[];capacity:number;carriedWeight:number;}
export interface CharacterProgress {level:number;experience:number;hp:number;maxHp:number;mana:number;maxMana:number;food:number;soul:number;magicLevel:number;skills:Record<'fist'|'club'|'sword'|'axe'|'distance'|'shielding'|'fishing',{level:number;tries:number}>;}
export type RpgCommand=NpcInteraction|InventoryCommand|{action:'fight-mode';mode:'offensive'|'balanced'|'defensive';receipt:string}|PvpCommand|CastCommand|TradeCommand|ShipCommand|ItemUseCommand|MerchantCommand|ServiceCommand|LearnCommand|BankCommand|DepotCommand|QuestCommand|LootCommand|FishingCommand|CannonCommand|CargoCommand|CrewCommand|ChatCommand|VipCommand|OutfitCommand|ConstructionCommand|TargetCommand|ApproachCommand|InspectCommand|ContainerCommand|TransferCommand|UseWithCommand|UseItemCommand|CancelCommand;

export interface ItemUseCommand {action:'consume'|'use-light'|'drop-item';uid:string;receipt:string;}
export interface MerchantCommand {action:'buy'|'sell';npcId:string;type:number|string;count:number;receipt:string;}
export interface ServiceCommand {action:'heal'|'blessing';npcId:string;receipt:string;}
export interface LearnCommand {action:'learn';npcId:string;spellId:string;receipt:string;}
export interface BankCommand {action:'bank';npcId:string;operation:'deposit'|'withdraw';count:number;receipt:string;}
export interface DepotCommand {action:'depot';npcId:string;uid:string;parent:'inventory'|'depot';receipt:string;}
export interface QuestCommand {action:'quest';npcId:string;questId:'rapier'|'honey'|'chart';receipt:string;}
export interface LootCommand {action:'loot';objectId:string;uid:string;receipt:string;}
export interface FishingCommand {action:'fish';receipt:string;}
export interface CannonCommand {action:'cannon-fire';weaponId:string;aim:WorldPosition;receipt:string;}
export interface CargoCommand {action:'cargo';uid:string;operation:'store'|'take';receipt:string;}
export interface CrewCommand {action:'invite';characterId:string;remove?:boolean;receipt:string;}
export type WorldChatChannel='local'|'world'|'trade'|'help';
export type ChatCommand={action:'chat';text:string;receipt?:string;channel?:WorldChatChannel;recipient?:string}|{action:'chat-join';channel:Exclude<WorldChatChannel,'local'>;joined?:boolean};
export interface WorldChatMessage {id:number;actor:string;name:string;text:string;channel:WorldChatChannel|'private';recipient?:string;time:number;}
export interface VipCommand {action:'vip';name:string;remove?:boolean;receipt:string;}
export interface OutfitCommand {action:'outfit';outfit:Outfit;receipt:string;}

export interface ConstructionCommand {action:'deliver-boat';npcId:string;type:number|string;count:number;receipt:string;}
export type ContainerLocation={kind:'inventory';parent?:string;slot?:string;mergeUid?:string}|{kind:'depot'|'cargo';parent?:string;mergeUid?:string}|{kind:'world'|'quest';objectId:string;parent?:string;mergeUid?:string};
export interface GroundLocation {kind:'ground';point:WorldPosition;surfaceId?:string;shipId?:string;local?:WorldPosition;}
export type ItemLocation=ContainerLocation|GroundLocation;
export type InteractionTarget={kind:'creature'|'player'|'npc'|'object'|'container'|'station';id:string}|{kind:'item';uid:string;location:ContainerLocation;id?:string}|(Omit<GroundLocation,'kind'>&{kind:'surface'});
export interface CancelCommand {action:'cancel';receipt?:string;}
export interface TargetCommand {action:'select'|'attack'|'chase'|'follow';targetId?:string|null;enabled?:boolean;receipt?:string;}
export interface ApproachCommand {action:'approach';targetId:string;intent:'interact'|'open'|'use-with'|'use-item';location?:ContainerLocation;uid?:string;receipt:string;}
export interface InspectCommand {action:'inspect';target:InteractionTarget;receipt?:string;}
export interface ContainerCommand {action:'open-container'|'close-container';location:ContainerLocation;receipt:string;}
export interface TransferCommand {action:'transfer-item';uid:string;count:number;from:ContainerLocation;to:ItemLocation;sourceRevision:number;destinationRevision:number;receipt:string;}
export interface UseItemCommand {action:'use-item';uid:string;location:ContainerLocation;receipt:string;}
export interface UseWithCommand {action:'use-with';uid:string;target:InteractionTarget;receipt:string;}
export interface ContainerPanel {id:string;location:ContainerLocation;name:string;revision:number;capacity:number;parent:ContainerLocation|null;items:InventoryItem[];}
export interface WorldInteractionState {routing:boolean;selectedTarget:string|null;followTarget:string|null;attackTarget:string|null;chase:boolean;chasing:boolean;pendingAction:{targetId:string;intent:ApproachCommand['intent']}|null;actionResult:({serial:number;ok:boolean;message?:string;container?:ContainerPanel})|null;}
export type ControlProfile='p45'|'third';
export interface WorldControlPreferences {version:1;p45:Record<string,string[]>;third:Record<string,string[]>;sensitivity:number;invertY:boolean;}
export type {PlacementKey,PlacementOffset,PlacementDocument,PlacementProjectState,PlacementSave,PlacementDescriptor} from '../fishing/src/world-placement-types';

export interface NearbyWorldItem {id:string;uid?:string;type:number|string;count:number;name?:string;position:WorldPosition;sourcePoint?:WorldPosition;source?:{x:number;y:number;floor:number;stack:number};art?:number;revision:number;renderStatic:boolean;render3DStatic?:boolean;visualElevation?:number;nativeSource?:string;hiddenDraws?:Array<[number,number]>;hiddenScenery?:string;owner?:string;protectedUntil?:number;support?:{shipId:string;local:WorldPosition};obstacle?:{id:string;kind:'decoration';collisionOnly:true;x:number;y:number;z:number;solid:number;stand:WorldPosition}|null;}
export type WorldItemWire=Omit<NearbyWorldItem,'revision'|'renderStatic'>&Partial<Pick<NearbyWorldItem,'revision'|'renderStatic'>>;

export interface WorldItemMasks {key:string;draws:Array<[number,number]>;scenery:string[];}
