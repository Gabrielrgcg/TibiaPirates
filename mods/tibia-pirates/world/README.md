# Open Tibia World

Use the [local launcher](../../../README.md) and choose **Open Tibia World** to enter Saltwind Cay as a guest. The island uses the persistent simulation with its own terrain and encounters. The [standalone game guide](../README.md) describes the optional private export.

## Original mainland development notes

The rest of this document records the original hosted game, its private tools and the full mainland. Those instructions require resources outside this distribution.

Pirates uses Rookgaard and the connected mainland on source floors **0–15**. The local account portal provides four independent MMO characters, appearance, deletion, Enter World and Games. TibiaCamp's existing characters and task game retain their original API and rules.

On a hosted world, sign into TibiaCamp and choose **Tibia Pirates** above the Camp character slots. An empty Pirates roster opens **Create character**. Returning players select a saved pirate and choose **Enter World**. This works with zero Camp characters. Camp exchanges its one-use management ticket before the tab navigates to `/world/`. Only the Pirates roster session and the displayed account name carry across. When the player chooses a pirate, the world checks ownership and issues a single-use entry ticket for that character.

## Local operation

To profile a Thais arrival at dusk, set `NAVAL_BROWSER` to an installed Chromium executable and run `node mods/tibia-pirates/world/scripts/bench-browser.mjs build/thais-review --thais-dusk` with the private mainland installed. The benchmark moves its own test character from Rookgaard into Thais, advances the daylight cycle through sunset, and records arrival frame intervals, idle and walking timings, resident memory budgets and renderer teardown in `build/thais-review/report.json`.

The persistent-world server reserves up to 32 MiB for mainland collision sectors shared across players. Each browser has a separate 4 MiB sector budget.

For a separate weapon practice server, run `npm run pirates:weapon-yard` and open `http://127.0.0.1:8796/`. The launcher creates a local login in `build/pirates-weapon-yard/yard-login.json`. Enter World with **Yard Captain**, press **Tab** to attack the training dummy and open the backpack to change weapons. The captain starts with a halberd. The dummy stays in place and restores its health when defeated. The yard keeps its own characters and saves.

The backpack includes Guardian and Zaoan halberds, lances, a naginata, a war hammer, swords, shields, ranged weapons, ammunition and a wand. For a grip comparison, equip a halberd and then the two-handed sword. The halberd's rear hand holds the saved model grip and its forward hand follows the center of the shaft. The sword brings the hands together on the hilt.

Use Node 24 or newer and the existing lobby dependencies. Build the private mainland bundle through the repository's mainland build workflow, then:

```sh
node mods/tibia-pirates/world/scripts/build-data.mjs
npm run pirates:dev
```

The local preview at `http://127.0.0.1:8787/` enables the world when its catalogue exists, unless `TW_PIRATES_WORLD=off`. It uses local SQLite accounts with the shared Camp password/name/session implementations; it never calls production. `npm run pirates:lantern` provides a loopback redirect on 8788 to this same world. Existing Lantern databases are retained, not imported into fresh MMO characters.

Hosted activation defaults **off**. `TW_PIRATES_WORLD=on` requires the private matching mainland export, the same `WORLD_TICKET_SECRET` on account/Pirates services, and review of the existing Pirates service image. Account sessions terminate at the account service; the world accepts scoped, short-lived `tw1w` tickets. Runtime game sessions use scoped credentials and an HttpOnly game cookie (Secure when hosted). Hosted Camp match/profile/Arcade requests retain the original DB-backed gateway authority through `legacy-games.mjs`; account Games keep their separate profile reservations. No account session token is passed to a game. Docker build/integration verification is required before merge or hosted activation.

For hosted releases, provision the checked mainland catalogue under `shared/assets/map/mainland`. Install the matching playable creature GLBs, indexed held items, outfit models and naval hero overrides under `shared/assets/map/pirates-models/{creatures,held-items,outfit-models,naval-pirates}`. With the world enabled and this library provisioned, the deployment mounts these directories read-only in the gateway. Keep these private files on the approved host. Rehearse catalogue revision changes against a restored copy of the host's own save before activation.

## Creature models

The playable Scarlet Reef Crab uses one skinned primitive with 1,972 triangles and an embedded shell texture. To regenerate it from the private artist file, install the offline art tools from `world/scripts/crab-art-requirements.txt` and run `python mods/tibia-pirates/world/scripts/build-crab-model.py` from the repository root. Include the generated `Scarlet_Reef_Crab-game.glb` in the private creature asset bundle.

Scarlet Reef Crabs live in shallow surface water along the coastline. One place to watch them is about eight tiles northwest of the Rookgaard boat berth. They pause and scuttle sideways along the seabed. Defeated crabs respawn after 90 seconds when a player is nearby.

The aligned and third-person cameras load creature models from `world/web/assets/creatures/`. Install the listed GLBs in that directory on each machine serving the world. The folder is private and ignored by Git. Reload the browser after installing the files.

For Cyclops, install the rigged Cyclopean Brute version of `cyclops-animated.glb` (SHA-256 `00f59c816af1df59e19aa4abbf3178ed1f593059353341ddb68dbd96df1e89e2`). It stands 2.284056 world units tall and includes the Cyclops idle and walk cycles.

Install the eight Orc, four Minotaur and two Dragon GLBs as a set. The December 4 family models use the Meshy Orc Warrior, Minotaur and Dragon meshes. Each GLB includes its creatureâ€™s fitted equipment, animation clips and world height. The Orc Rider includes its mount. Dragon Lord uses the Dragon mesh with red scales.

| Creature | Native looktype | GLB | Idle | Moving |
| --- | ---: | --- | --- | --- |
| Scarlet Reef Crab | 112 | Scarlet_Reef_Crab-game.glb | Alert idle | Walk |
| Behemoth | 55 | Behemoth-animated.glb | Idle | Walk |
| Bonelord | 17 | Bonelord-animated.glb | Idle | Move |
| Rotworm | 26 | Rotworm-animated.glb | Idle | Crawl |
| Orc | 5 | Orc-animated.glb | Idle | Walk |
| Troll | 15 | Troll-animated.glb | Idle | Walk |
| Rat | 21 | Rat-animated.glb | Idle | Scurry |
| Spider | 30 | spider-animated.glb | Idle | Crawl |
| Poison Spider | 36 | poison-spider-animated.glb | Idle | Crawl |
| Deer | 31 | deer-animated.glb | Idle | Walk |
| Wolf | 27 | wolf-animated.glb | Idle | Walk |
| Bug | 45 | bug-animated.glb | Idle | Crawl |
| Snake | 28 | snake-animated.glb | Idle | Slither |
| Rabbit | 74 | rabbit-animated.glb | Idle | Hop |
| Cave Rat | 56 | cave-rat-animated.glb | Idle | Scurry |
| Skeleton | 33 | skeleton-animated.glb | Idle | Walk |
| Chicken | 111 | chicken-animated.glb | Idle | Walk |
| Goblin | 61 | goblin-animated.glb | Idle | Walk |
| Wasp | 44 | wasp-animated.glb | Idle | Fly |
| Bear | 16 | bear-animated.glb | Idle | Walk |
| Orc Spearman | 50 | orc-spearman-animated.glb | Idle | Walk |
| Sheep | 14 | sheep-animated.glb | Idle | Walk |
| Black Sheep | 13 | sheep-animated.glb (dark fleece) | Idle | Walk |
| Minotaur | 25 | minotaur-animated.glb | Idle | Walk |
| Ghoul | 18 | ghoul-animated.glb | Idle | Walk |
| Dwarf | 69 | dwarf-animated.glb | Idle | Walk |
| Dwarf Guard | 70 | dwarf-guard-animated.glb | Idle | Walk |
| Orc Warrior | 7 | orc-warrior-animated.glb | Idle | Walk |
| Dwarf Soldier | 71 | dwarf-soldier-animated.glb | Idle | Walk |
| Orc Berserker | 8 | orc-berserker-animated.glb | Idle | Walk |
| Cyclops | 22 | cyclops-animated.glb | Idle | Walk |
| Dragon | 34 | dragon-animated.glb | Idle | Walk |
| Demon Skeleton | 37 | demon-skeleton-animated.glb | Idle | Walk |
| Slime | 19 | slime-animated.glb | Idle | Ooze |
| Swamp Troll | 76 | swamp-troll-animated.glb | Idle | Walk |
| Minotaur Archer | 24 | minotaur-archer-animated.glb | Idle | Walk |
| Elf | 62 | elf-animated.glb | Idle | Walk |
| Orc Shaman | 6 | orc-shaman-animated.glb | Idle | Walk |
| Bat | 122 | bat-animated.glb | Idle | Fly |
| Bandit | 129 | bandit-animated.glb | Idle | Walk |
| Scorpion | 43 | scorpion-animated.glb | Idle | Crawl |
| Amazon | 137 | amazon-animated.glb | Idle | Walk |
| Minotaur Guard | 29 | minotaur-guard-animated.glb | Idle | Walk |
| Wild Warrior | 131 | wild-warrior-animated.glb | Idle | Walk |
| Orc Leader | 59 | orc-leader-animated.glb | Idle | Walk |
| Minotaur Mage | 23 | minotaur-mage-animated.glb | Idle | Walk |
| Warlock | 130 | warlock-animated.glb | Idle | Walk |
| Smuggler | 134 | smuggler-animated.glb | Idle | Walk |
| Dragon Lord | 39 | dragon-lord-animated.glb | Idle | Walk |
| Elf Arcanist | 63 | elf-arcanist-animated.glb | Idle | Walk |
| Pig | 60 | pig-animated.glb | Idle | Walk |
| Giant Spider | 38 | giant-spider-animated.glb | Idle | Crawl |
| Centipede | 124 | centipede-animated.glb | Idle | Crawl |
| Fire Devil | 40 | fire-devil-animated.glb | Idle | Walk |
| Ghost | 48 | ghost-animated.glb | Idle | Glide |
| Tarantula | 219 | tarantula-animated.glb | Idle | Crawl |
| Valkyrie | 139 | valkyrie-animated.glb | Idle | Walk |
| War Wolf | 3 | war-wolf-animated.glb | Idle | Walk |
| Orc Rider | 4 | orc-rider-animated.glb | Idle | Ride |
| Witch | 54 | witch-animated.glb | Idle | Walk |
| Orc Warlord | 2 | orc-warlord-animated.glb | Idle | Walk |
| Stone Golem | 67 | stone-golem-animated.glb | Idle | Walk |
| Lion | 41 | lion-animated.glb | Idle | Walk |
| Dwarf Geomancer | 66 | dwarf-geomancer-animated.glb | Idle | Walk |
| Mummy | 65 | mummy-animated.glb | Idle | Walk |
| Banshee | 78 | banshee-animated.glb | Idle | Glide |
| Frost Troll | 53 | frost-troll-animated.glb | Idle | Walk |
| Stalker | 128 | stalker-animated.glb | Idle | Walk |
| Elder Bonelord | 108 | elder-bonelord-animated.glb | Idle | Float |
| Dog | 32 | dog-animated.glb | Idle | Walk |
| Assassin | 152 | assassin-animated.glb | Idle | Walk |
| Monk | 57 | monk-animated.glb | Idle | Walk |
| Fire Elemental | 49 | fire-elemental-animated.glb | Idle | Surge |
| Vampire | 68 | vampire-animated.glb | Idle | Walk |
| Dark Monk | 225 | dark-monk-animated.glb | Idle | Walk |
| Demon | 35 | demon-animated.glb | Idle | Walk |
| Crypt Shambler | 100 | crypt-shambler-animated.glb | Idle | Walk |
| Gazer | 109 | gazer-animated.glb | Idle | Float |

With the private mainland installed and `NAVAL_BROWSER` set to Chromium, run `node mods/tibia-pirates/world/scripts/verify-creature-models.mjs <output-directory>` to capture the Behemoth, Bonelord and Rotworm. Append `--rookgaard` to exercise all 21 naturally spawning Rookgaard species on an isolated mainland server. The review checks idle, continuous playback across several tiles, and the return to idle. Scale and forward direction are calibrated to the four cardinal sprite footprints. The Wasp gets its hover and wingbeats from its clips. Use `--mainland` to verify the 53 mainland mappings, including summoned creatures. These GLBs use their exported scale and vertical origin. Monsters that share a looktype use the same model with independent playback.

## Held items in 3D

From the repository root, import the editor's **Held Items** collection after saving a Grip or editing a frame.

```sh
node mods/tibia-pirates/world/scripts/import-held-items.mjs "<path to ModelEditor/.local/settings.json>"
```

Reload the world after importing. The game serves its own private copy under `assets/client/860/held-items/`. Native inventory IDs select the model. Each frame uses the same saved Grip, and the editor's sprite clip sets the frame times. The local catalogue includes separate models for the different torch fuel stages.

Tune shield yaw, lean and roll in degrees with `SHIELD_GUARD` in `web/held-models.mjs`. The guard mirrors when the player swaps hands. To review an isolated local character in the gameplay camera, set `NAVAL_BROWSER` to a Chromium executable and run `node mods/tibia-pirates/world/scripts/verify-held-items.mjs <output-directory>`.

In the 3D world, each one-handed weapon follows its own wrist through the walk, run and jump. A two-handed sword draws the wrists together on its hilt. A polearm or heavy hammer spaces them along the shaft. Each attack selects one of two motions for its grip, with the same choice visible to spectators. Melee swings trace the weapon tip and ranged attacks use a braced release.

A standing melee attacker steps forward, drives the weapon through contact, then recovers the starting stance. A full one-handed swing takes 1.18 seconds, a two-handed sword takes 1.38 seconds and a heavy shaft weapon takes 1.52 seconds. Faster weapons finish within their own attack interval. Bows draw and release, crossbows recoil, thrown weapons follow through over the shoulder or from the side, and wands extend into a cast. The server determines attack range, damage and cooldown.

Equipping arrows in the arrow slot displays a leather quiver on the back. Torches, bolts and other items use their own back-mounted appearance, including when both hands are occupied. Items without an authored held model use their inventory artwork on the same mount. A lit torch illuminates the area from its equipped position.

In deep water, the player treads while stationary and leans forward into alternating strokes and a flutter kick when moving. Equipped items ride on the back throughout both motions and return to their original hands on shore.

## Ownership and persistence

`store.mjs` owns versioned SQLite migrations (currently schema 4), four-character creation transactions, inventory, replay receipts, durable ticket nonces, activity leases and separate game profiles. Only one MMO character or separate-game activity may reserve an account. Inventory/quests remain private. Spatial/owner/expiry indexes bound nearby corpse queries and cleanup; active trades are queried by participant, with one simultaneous trade per character. `simulation.mjs` owns authoritative movement, hunting, damage, mechanisms and town interaction; `fleet.mjs` gives vessels independent identities. Immutable revisioned terrain is shared by world instances; doors/mechanisms are per world. Nearby sectors and floors bound public snapshots, AI and dormant vessel activation.

Arcade, Naval PvP and Fishing retain separate profiles, economies and settlement. A proven guest career can be linked explicitly; the portal lets its owner choose that career or their fresh account career. No balances, statistics, characters or Lantern story progress are copied or merged. Active public matches cannot be abandoned through a world-entry request.

## Progression and departure

Balance version 2 keeps existing characters classless. Characters start at level 1 with 150 health, zero mana, 400 capacity, 100 soul, level 10 physical skills and magic level zero. Subsequent levels use the pinned TFS None vocation and grant 5 health, 5 mana and 10 capacity. Sword, club, axe and distance use a training multiplier of 2, fist and shielding use 1.5, fishing uses 1.1 and magic uses 4. Native item/monster/spell recipes are exported from the pinned local datapack; class/premium restrictions are removed for supported MMO spells, while their level/mana/magic requirements remain. Camp penalty logic supplies death losses and blessings. When death drops the equipped backpack, the character respawns wearing a fresh eight-slot bag containing one unlit torch. The dropped backpack and its ordinary contents stay on the corpse. Equipment and recoverable corpses remain authoritative.

### Classic combat and client

Press Tab to attack the nearest hostile on your floor, or click its sprite or Battle entry. Distance is the default Battle order. The Combat Controls window changes your stance and chase mode. Shift-click an item for Look. Combat messages and Look appear in Server Log. Element, creature race, shield blocks and armor blocks select the combat text color and effect. Both cameras use the licensed local 8.60 sprite pair at runtime.

The reference encounter uses sword 2376 (attack 14, defense 12 +1), wooden shield 2512 (defense 14), and a 50 HP troll with armor 6 and defense 6. Stances use TFS attack divisors of 1, 1.2 and 2. Active-swing defense factors are 0.5, 0.75 and 1. The server computes damage, caps the displayed loss by the actual resource lost, and owns item charges, skills and XP.

Fresh private catalogue exports carry `combatRevision: 1`. Local mode upgrades older catalogues in memory from the pinned datapack. For a hosted release, package the refreshed private catalogue alongside the new gateway. Skin preparation verifies each file from the pinned classic OTClient overlay and generates the web fonts in the ignored build directory. The first setup uses the source checkout or downloads the hash-checked files. The gateway serves these assets locally during play.

Run `node mods/tibia-pirates/world/scripts/verify-classic-combat.mjs <output-directory>` with `NAVAL_BROWSER` pointing to Chromium and the private mainland installed. It creates an isolated world database, checks Look and the three stances, attacks a native troll with Tab, and records P45 3D, third person and the Server Log.

Visit Amber for the Rapier and Lee'Delle for Honey Flower. Read the three chart markers and speak with Mara. Collect **10 timber, 4 iron fittings, 6 sailcloth, 4 rope, 2 bread and the reconstructed chart**. Supplies are renewable and sold by merchants. Mara accepts personal material deliveries in stages, so the complete recipe need not fit in one backpack. There is no Oracle, vocation choice or level gate. The personal starter boat is unarmed. Its optional harbor lessons track boarding, helm, sails, anchor, repair, the bay marker and return. The captain can sail to Thais as soon as the boat is launched. Mainland shipwrights sell ordinary fittings; Kazordoon remains inland.

The **90â€“120-minute first-time journey remains a playtest target, not a measured result**. Server-only journey counters record active/online seconds and quest/vessel/mainland milestones. Automated expert navigation is correctness evidence, not first-time pacing evidence.

## Controls and services

Falling overboard keeps you in the world. Use the movement keys to wade on shallow ground or swim in deeper water. You start swimming at one metre of depth and regain your footing when the bottom rises above that threshold. The server measures depth from the still waterline, so a passing ripple does not switch your gait. Swim alongside your vessel until **Climb aboard** appears, then press **F** (Interact) to pull yourself onto a clear spot on deck. Invited crew with matching PvP consent can board the same way. Logging out while swimming saves your position.

Tiger sharks hunt swimmers in open water and can dive after them. They must reach the swimmer with their jaws to bite. A bite drags the swimmer in the sharkâ€™s jaws for up to three seconds. Each second in the jaws deals physical damage with a base of 18% of maximum health (at least 18 HP), starting on contact. Land a damaging hit yourself or have a crewmate strike the shark to make it release and retreat. After release, the swimmer has three seconds before any shark can grab them again. Blood drifts for 12 seconds and can draw other sharks to the area. A bloodied group can attract up to three nearby sharks, subject to the eight-shark world cap. Watch for the approaching fin, fight back, or reach shallow footing or a deck to escape. In both cameras a fin above the waves stays clear while the submerged body fades with depth. Outside a blood trail, nearby swimmers share an encounter roll averaging one approach per minute when there is room for the shark.

Once the owner has registered at Thais, an occupied ship in open water can encounter a small pirate vessel about once per 12Â½ minutes of eligible sailing. The pirates turn broadside to fire one cannon and one rope harpoon. A sharp increase in line tension can break the tether. Ship combat works with PvP turned off. Protected waters and the first crossing remain safe from pirate fire.

Between engagements the pirates can anchor off a walkable bank. A guard stays aboard while two crewmates patrol the shore for about 45 seconds. Survivors walk back to their ship before it leaves. Sharks and individual pirates award ordinary XP and corpse loot. The pirate hull cannot be claimed.

Run the deterministic encounter suite with `node --test mods/tibia-pirates/world/test/ocean-encounters.test.mjs`. With the private mainland installed, `world/scripts/verify-ocean.mjs` uses two isolated character sessions and the browser set in `NAVAL_BROWSER`. Select `WORLD_BENCH_SCENARIO=ocean` in `world/scripts/bench-world.mjs` to measure a 25-player ocean at the encounter caps.

The surface ocean sits 15 cm above the authored shoreline waterline. Both gameplay cameras use the private mainland exportâ€™s Tibia water tile, with gentle waves and moving light reflections.

Behavioral references: [OTClient classic game-interface handler, dab86e6](https://github.com/edubart/otclient/blob/dab86e610991092fe8b2471f7de55a7c986b3cd2/modules/game_interface/gameinterface.lua) and [Blizzard camera conventions](https://bnetcmsus-a.akamaihd.net/cms/template_resource/263A8NGR8HLZ1556919642368.pdf). The MMO dispatcher is original repository code.

The MMO has separate editable P45 3D and 3D profiles in **Controls**. Settings use `pirates.world.controls.v1`; the shared action bar uses `pirates.world.actions.v1` and imports existing F1â€“F12 shortcuts. Graphics preferences and camera poses remain independent of the other Pirates games.

| Input | P45 3D | 3D |
|---|---|---|
| Movement | WASD, arrows, numpad; Ctrl + direction faces without walking | WASD moves/strafe; Q/E or left/right arrows turn |
| Left-click | Walk to the visible floor or creature position | Select a creature; ground clears selection |
| Right-click | Attack creature, talk, open or use | Same |
| Left / right drag world | No camera action | Orbit / turn camera and character |
| Both buttons | Look; individual clicks suppressed | Forward while steering |
| Wheel | Fixed 19 Ã— 13 view | Camera distance |

P45 follows the player north-up without edge scrolling or panning. The cursor stays available in 3D; camera dragging uses pointer capture and releases immediately. Clicks fire on release and become drags at 5 CSS pixels. A camera or item drag never also fires an interaction. Wheels over panels scroll those panels.

- Hold Shift to run; press Space for an instant 1.2 m jump. F interacts or leaves a station; G performs its secondary action. C changes camera and M opens the map. B opens the equipped backpack, I shows character, K skills, P spells, J quests, V vessel and Enter chat.
- Tab attacks the closest living hostile within eight tiles on your floor in either camera view. Press it again to target the current closest hostile. Shift+Tab selects the previous nearby hostile. The Battle panel shows nearby creatures and players nearest first. Right-clicking within six screen pixels of a visible creature also targets it. X starts/stops selected-target attacks. Selection and attack have distinct rings and Battle states. P45 Battle clicks attack; 3D Battle clicks select and right-click attacks. R toggles **Stand / Chase**. Stand is the default. Manual movement pauses pursuit while retaining the attack target; attack again or toggle Chase to resume. Damage, cadence, ammunition, mana and consent rules are unchanged.
- Right-clicking a distant object approaches a reachable neighbour and uses it once. New movement, another interaction or Escape cancels the pending action. Blocked doors and passages stop the route; routes never implicitly use tools or change floors. Inventory and chat commands do not cancel navigation.
- Multiple non-modal container panels support backpacks, boxes, corpses, depot and vessel cargo. Right-click nested bags replaces their parent panel; Shift-right-click opens separately. Opening grants no items. Quest chest rewards are personal; partial claims persist after reconnect/restart and existing completed chests remain claimed.
- Drag items between containers, equipment and reachable floor surfaces. Stacks ask for quantity; Ctrl moves all and Shift moves one. Compatible stacks merge, equipment swaps and nested contents move together. Capacity, nesting, ownership, reach and container revisions are checked transactionally. Drag previews highlight acceptable destinations; rejected moves explain why.
- Ordinary movable native items retain stable map identities. Moved originals disappear from P45, 3D and collision; changed instances persist without automatic respawn. Fixed/scripted objects remain fixed, and occupied supports or blocked/unsupported destinations are refused. Private catalogue version 2 contains the native-item export; changed export revisions require an explicit overlay migration before activation.
- Right-click rope, shovel, pick, key, fishing rod or targeted rune to enter **Use With**, then click a compatible target. Invalid targets retain the mode and consume nothing. Shift-click looks and Ctrl-right-click exposes applicable context actions. Runes retain their own charge rules; torches can be toggled and decay through native stages. NPCs provide merchants, bank, depot, spells, healing and quests. Trade requires both players nearby and unchanged confirmed offers.
- Action slots use F1â€“F12 in P45; 1â€“0, minus and equals in 3D, with F1â€“F12 aliases. Assign item types or spells through context/spell menus. Controls detects conflicts and can reset either profile independently. Text entry consumes gameplay keys.
- Escape cancels a drag or Use With first, then closes the top window/menu, then stops attack/chase/routing, then opens the game menu. Focus loss, hidden tabs, disconnect and camera changes release held inputs.
- On deck, right-click/F approaches an operable station; F leaves. WASD/arrows operate helm or sails before on-foot movement. Left-click fires an occupied cannon at the actual cursor; camera drags do not fire. G activates an anchor, toggles sails or performs the station's secondary action. The station strip shows current controls. Vessel panels expose cargo, repairs and invitations. Repair consumes one timber. Rope anchor replacement costs one rope and one fitting; chain replacement two fittings.
- PvP requires both participants and all vessel passengers to consent outside safe areas. Change consent in safety after 60 combat-clear seconds. Disconnecting preserves exposure. Sinking retains hull/fitting ownership; recovery costs 10% of base hull/fitting value (minimum 10 gold), or two timber/one rope for a starter vessel. Unsecured cargo may be lost/looted.

## Backups and verification

`backupWorld(sourceDirectory, newArchiveDirectory)` in `backup.mjs` uses SQLite's online backup API and a checksum manifest, including the local signing secret. `restoreWorld(archive, newDestination)` verifies checksums and database integrity and refuses an existing destination. Keep backups private. Use `node mods/tibia-pirates/world/scripts/archive-preview.mjs SOURCE NEW_ARCHIVE_DIRECTORY` to archive legacy preview databases online before changing processes; never copy only a live SQLite main file and omit its WAL.

Focused suites are under `world/test`, included in root `npm test` and `scripts/test-all`. Run world/local typechecks, `world/scripts/build-app.mjs`, leak guard and the full repository gate. Private normal-input journey, browser screenshots/WebM and 25-player benchmarks are generated under ignored `build/pirates-mmo-review`. Missing prerequisites are reported as skipped, never passed. Docker-dependent gates remain required before merge. Publishing and deployment are separate owner-controlled steps.

### Classic window and social controls

Window titles drag into floating positions or back into the right dock. Header controls minimize,
float/dock and reorder windows; the lower edge resizes them. The console divider supports dragging
and arrow keys. Layout is saved on this device and remains reachable after resizing the browser.
Classic defaults use a 198 px sidebar, 192 px windows, 34 px slots and 11 px text.

Creature/player context menus offer Follow and Stop Follow independently of attacking. Follow uses
authoritative routing, stops on manual movement/Escape or a missing target, and never opens a door
or uses a passage automatically. Player context menus also open private messages. The console channel
selector joins World, Trade or Help; Private selects an online character. Channels/private history are
session-only, capped and rate-limited, and are never broadcast as public spatial events.

Minimap +/âˆ’ changes its own zoom. Click a loaded location to walk; right-click to save a local marker.
Markers remain on their original floor. Controls â†’ Hotkeys edits the twelve item/spell/text slots,
including self/selected-target/crosshair modes and optional immediate local-chat text.

Native animation and capped visual elevation metadata can be added to an installed export with
`node mods/tibia-pirates/fishing/scripts/build-mainland.mjs --fidelity-only`. This verifies the installed
command bytes before publishing companion files; it does not recolor artwork or migrate saves.
See [audit implementation and validation](../../../docs/reviews/p45-audit-completion.md).
Optional isolated browser check:
`NAVAL_BROWSER=<Chromium executable> node mods/tibia-pirates/world/scripts/verify-audit-backlog.mjs`.

Vertical layout 2 uses 1.855 m source-floor spacing (original 1.75 m walls plus three 0.035 m separation bands) and separate thin roof/floor bands. On first startup, a transactional migration remaps legacy land character/corpse elevations against actual support; ship-local positions and ownership, items, progression, quests and receipts remain intact. The world metadata marker prevents repeated remapping and rejects unknown future layouts. Back up and restore-test saves before activating rebuilt native bundles.


### Camera controls

Press **C** or click the camera button to switch between **P45 3D** (north-up) and **3D** (free orbit). Both views draw the same streamed model scene. P45 3D centers the player in a view 19 tiles wide and 13 tiles high. Resizing the window or console scales the square tiles to fit. Free 3D remembers its orbit and distance. Press **M** to open or close the chart. Stairs and chart visits retain the selected camera.

Every world login starts in P45 3D. Players can switch to free 3D with the camera button or shortcut during play. Movement unlocks once nearby scenery is on screen and collision is ready. The classic sprite compositor remains in the shared renderer. The persistent world skips its tile stream and raster worker. Creatures with sprite-only artwork use textured planes in the model scene.

To verify cold entry, camera switching, chart return and resource release, set `NAVAL_BROWSER` to a Chromium executable and run `node mods/tibia-pirates/world/scripts/verify-world-loading.mjs`.

Stairs, landings and furniture follow the occupied roomâ€™s floor cut on the first frame. Model and atlas caches evict the least recently used idle entries until the requested asset fits. 3D static scenery shares texture-page batches, retaining nearby models while the
camera turns or new models stream. Floor changes clip excluded floors immediately
and replace structural chunks without clearing the surrounding walls. Fog starts
at 17.5 tiles and becomes opaque at 30. Regression and
profiling: `NAVAL_BROWSER=<Chromium executable> node mods/tibia-pirates/world/scripts/verify-floor-rendering.mjs`.
Set `WORLD_RENDER_STABILITY=1` to include full-turn and walking continuity checks.

The 3D camera now orbits at your selected distance and pitch through walls and upper floors. Blocking surfaces hide along the view to your character instead of pushing the camera inward or tilting it. Mouse-wheel zoom sets the radius. This affects presentation; your character still obeys normal collision. Set WORLD_FREE_ORBIT=1 in the native floor-rendering verifier for GPU and indoor orbit checks.

Private control acceptance: set `NAVAL_BROWSER` to a Chromium executable and run `node mods/tibia-pirates/world/scripts/verify-controls.mjs OUTPUT_DIRECTORY`. It uses private saves, real input, a unique browser context and 150 ms latency by default (`WORLD_REVIEW_LATENCY` overrides it). `verify-native-moving.mjs` covers native furniture in both views; `verify-mouse-gestures.mjs` covers native button edges, Escape and station release. `bench-interactions.mjs` measures 25 simultaneous approaches; `bench-world.mjs` covers concentrated, distributed and active-vessel populations. Logs and screenshots stay private under ignored `build/`.

Deck drops carry a server-validated local destination so a moving vessel cannot shift the intended placement during network latency. Items follow vessel poses, and solid ground items supply collision-only deck obstacles. Moving carried items does not invalidate navigation. Native ground records remain durable; empty drop wrappers are removed transactionally after pickup.

To stage a private catalogue on another local volume, use `build-data.mjs --output NEW_CATALOGUE`. The source raster stays in the installed mainland directory; the destination retains the 3 GiB reserve and 16 MiB data limit. Verify the staged file before owner activation. Native removal masks are independent of player height; stacked native items retain separate P45 draw identities and elevation-aware 3D placement keys.

If an older save has the previous native export marker, do not erase the marker or its moved-item records. `node mods/tibia-pirates/world/scripts/migrate-native-render-metadata.mjs SOURCE_SAVE OLD_CATALOGUE NEW_CATALOGUE NEW_BACKUP NEW_RESTORED_SAVE` takes an online backup, integrity/checksum-tests its restore, and migrates only that restored copy. It permits render metadata changes only when every original identity, contents, position and collision record matches; gameplay rows must remain byte-identical. Other export changes require a separate explicit migration. Keep the original save and both catalogues, review the result, then activate through the owner's normal release process.

P45 item drawing and alpha picking share bottom-right tile anchors, DAT displacement, native sprite dimensions and the installed raster floor spacing. Picking prepares only pointed sprites after a cheap bounds check; offscreen dynamic items do not request artwork. Character entry waits for its first native P45 pose. CPU alpha masks update only for completed poses. Native and ordinary dropped supports cannot be moved while occupied or carrying dependent items; opening and looting their contents remains permitted. Ctrl-facing follows rebound movement directions, including numpad aliases, and hints reflect each profileâ€™s bindings.


### Body contacts and wall sliding

Players and monsters collide laterally and can push each other. Town NPCs and
occupied stations remain fixed. Contacts use the existing 0.2 m body radius and
1.45 m traversal height, filter vertical separation, and have no contact damage.
Dynamic bodies do not become standing platforms. A push must follow valid terrain
or its current deck; it cannot force someone through a wall, closed door, missing
collision sector or unsupported ledge. These constraints do not prevent a player's
own input from intentionally leaving a ledge.

The server resolves swept contacts through a 2 m spatial index, with four sliding
contacts per move, eight bodies per push chain, and 128 recursive pushes per tick.
Each body can be pushed at most the standard run distance for that tick. Dead,
waterborne, departed and despawned bodies leave the index. Prediction reads public
body positions as blockers; it never moves remote actors or grants damage locally.

Wall collisions remove only inward movement and retain the remaining movement
along the wall. Gravity continues when horizontal movement is blocked, including
corners and fixed NPC contacts. Flat/triangle floor intersections use a direct
plane crossing; other terrain retains its existing bounded height search.

Focused checks: `node --test mods/tibia-pirates/naval/test/body-collision.test.mjs
mods/tibia-pirates/naval/test/flight-collision.test.mjs
mods/tibia-pirates/world/test/body-collision.test.mjs` (one command line).
`world/scripts/bench-collisions.mjs OUTPUT_DIRECTORY` measures collision fixtures;
`world/scripts/verify-collisions.mjs OUTPUT_DIRECTORY` uses an isolated private
world and real keyboard input in both views, with `NAVAL_BROWSER` set to Chromium.
The latter requires the installed private mainland, retains reports/screenshots,
and closes its temporary server/browser. All unit tests are included in root
`npm test` and the repository gate.


## Pixel map

M or Map opens a north-up map of the current floor. The nearby minimap stays at the top of the sidebar and follows the player. Both share one cached floor image; opening Map never zooms the game camera or enters terrain, sprite, water or 3D rendering. M/Escape returns to the previous view. Map mouse wheels and drags leave the game camera unchanged.

`npm run fishing:mainland:pixel-map` builds flat palette images from existing private structural and scenery placements, without opening native sprites or rebuilding collision. The full mainland build and saved-model refresh also generate them. Each floor is at most 1024 pixels per side and 256 KiB encoded; the client holds only one decoded floor. Files remain under ignored `assets/map/mainland/pixel-map/`, declared by the immutable manifest and protected by its revision. The builder verifies a manifest backup before publication. Existing exports without pixel cartography use the small coastline bitmap. The old full-scene chart path is removed; the native viewport's small loading preview remains independent of the map screen.

### MMO lighting

Wall torches, lit street lamps, coal basins, campfires and persistent fire fields light their surroundings. Players can light a torch in either hand or in the arrow slot, or cast Light. Fire, energy and ice attacks emit short cosmetic flashes. Source and sun positions are shared by native P45, aligned 3D and third person. Sunlight follows the existing world clock. With world lights enabled, outdoor ambient light, moonlight, sky and water fade through dusk to 3.5% of their previous midnight exposure. Street lamps, carried torches and spells retain their reach and illuminate nearby characters. The player casts a denser silhouette near a lamp, fading as its light weakens. **Settings â†’ World lights and shadows** switches the effects on or off and remembers the choice in this browser.

The renderer reserves one shadowed moving light for the local torch and fades up to three nearby moving lights. It caches fixed light footprints and combines them in a 128 Ã— 128 floor texture at up to 12 Hz. Doors and moved items use current collision geometry. Low objects cast finite shadows. Street lamp poles keep their solid collision but let light pass through their narrow posts. Each nearby character casts one ground silhouette in all three cameras. Its direction follows the strongest sunlight or fixed light reaching the character through the scenery. Walking past a lamp reverses the projection, and darkness clears it. The cameras anchor a 64 Ã— 64 silhouette to the local player every rendered frame. Its shape updates at the lighting rate. Other characters share a 256 Ã— 256 mask, with up to 25 silhouettes in total. P45 projects scenery shadows onto the visible floor. The 3D sun uses one 512 Ã— 512 depth map with nearby simplified casters. Under sustained frame pressure the floor texture updates at up to 8 Hz and prioritizes the closest 16 fixed lights. The outdoor P45 light layer uses native sprite alpha to keep foreground scenery in front. Low quality also reduces the 3D sun update rate. The nearby terrain cache holds up to eight regions. Lighting does not affect combat or visibility authority.

The persistent world's aligned camera frames 19 by 13 tiles. Entering a building cuts away the connected roof section over the character. Separate roofs and exposed balconies remain visible. Underground, the camera clears overhead terrain across the nearby play area so the sewer chamber, stairs and passages can be seen. These cutaways also apply in the free camera. Physical roofs still cast sunlight shadows. The player can see nearby actors above or below an exposed balcony or open shaft when the server finds a clear line between their eye positions. Target selection, pursuit and combat still use their ordinary floor and reach checks.

In connected 3D play, the terrain streamer keeps nearby storeys in the same chunk mesh. At a mapped opening the camera can already draw the cave terrain, scenery and exposed creatures before the character descends. Entering a cave keeps resident scenery on screen while new materials compile. On a ramp, the server tests sight from the characterï¿½s actual height even when the ramp belongs to the lower floor. A ceiling still opens the cutaway inside an enclosed room. The cave cutaway follows each shoreline tile's source floor down to the foot of its slope. Native earth walls have a half-height silhouette (0.875 m) and retain their full collision barrier inside the cave. Each shoreline tile projects its 32 by 32 native ground texture in map coordinates. In the ocean, hold Z to dive and Space to swim up. Release both to hold depth. Movement keys follow the sand slope once the swimmer reaches the bottom. Both camera profiles support rebinding these controls. The sand and coral follow the native bank into broad shallows. Offshore, the bed descends to floor 15, 14.41 m below the persistent worldâ€™s still water on the mainland. Cave roofs raise the sand into shelves with rounded edges. The highest sand stays 0.50 m below still water. Surface creatures wade on this sand until the water reaches 1 m. Creatures inside the cave use its own floor. Narrow harbors have deeper channels, including passages below fixed ship hulls. The renderer and server use the same terrain, including cuts for ramps and openings. Ocean and native pool transparency depends on how far light travels through the water. Both P45 and free 3D keep the surface reflections. Surface water and closed banks along its edge hide lower-floor masonry and doors from both cameras and from mouse picking. Their full height and collision remain available inside the cave. Mapped passage openings keep the view down the ramp.

Sunlight uses world-space roof and wall casters shared across nearby storeys. Changing support floor alone does not move the shadow target. Nearby storeys share a light atlas. A lamp, fire, carried torch or spell can illuminate objects and characters above or below it. Its footprint shrinks and fades with vertical distance. Collision surfaces and walls block the path, and openings let light through. Fixed footprints stay cached across camera and floor changes.

With `NAVAL_BROWSER` pointing to an installed Chromium browser, run `node mods/tibia-pirates/world/scripts/verify-balcony.mjs build/balcony-review --ramp-entry` to replay a cold login on the Rookgaard ramp, the street awning, the enclosed sewer and the return trip. The verifier uses a separate local save and writes screenshots and pixel counts to the output directory.

New private catalogues include the fixture index. To upgrade an existing matching catalogue, run `node mods/tibia-pirates/world/scripts/build-data.mjs --lights-only` and restart the local world process at the next normal restart. The export verifies the source map and catalogue before replacing the file. Saves keep their existing inventory and map-item revisions.

The isolated browser verifier runs with `NAVAL_BROWSER` set to an installed Chromium executable. Run `node mods/tibia-pirates/world/scripts/verify-lighting.mjs <output-directory> --bench` for captures, door and crate pixel checks, hand and fuel-state checks, and a paired off/on/on/off route through town with 25 visible actors, 32 fixtures and overlapping spells. The report includes median, p95 and p99 CPU and frame intervals for each camera. Use `--street-lamps` for day and night captures at the floor-7 crossroads and a light-level check on all four sides of a solid lamp post. Use `--overlook` to check lighting from the floor-6 hill and a surface-to-basement stair in both cameras. Add `--profile` to collect Chromium CPU profiles in a separate diagnostic run.
