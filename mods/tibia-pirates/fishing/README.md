# Deepwater

The mainland is integrated into ordinary expeditions and public competitions,
with shared Naval PvP rendering/collision and the physical capture rules from the
prototype. Use the normal Pirates launcher; see [shared mainland setup](../../../docs/MAINLAND_MAP.md).

The local imported coast now has textured 3D walls, floors and roofs on source floors 0–7, with 1.75 m storeys and editable Aseprite base models. See [Private coast 3D build and editing](../../../docs/COAST_3D.md). Press **C** in the local coast preview to use the perspective camera.

See [Hero standard, aerial combat and marine progression](../../../docs/PIRATES_HERO_STANDARD.md) for the current rules.

The 1–5 player co-op fishing component of Tibia Pirates, sharing its naval simulation and character systems. Each voyage lasts ten minutes. Harpoon creatures, tire them through cable loads, and secure as many catches as possible. Sinking immediately ends the voyage and loses its catch. Catch coins are divided among the human departure roster; each player receives a personal marine-card roll.

## Start

Use `npm run pirates:dev` or `Pirates-Start.bat`, then choose Deepwater Fishing. The local guest career is isolated from hosted careers. Hosted entry uses a TFS-issued Pirates expedition ticket, never an account bearer. See [the unified mod guide](../README.md).

## Play

Every expedition opens in Wayfarer’s harbor. Its four sections are **Pirate & loadout**, **Ship & equipment**,
**Crew** and **Logbook**. First-time anglers prepare with a capture net; an explicitly saved utility is preserved.
Select a pirate, marine card and utility, then **Save loadout**. Choosing a hero never starts the voyage.

Solo captains use one **Cast off** action. In co-op, invite friends with the room code, and have each crewmate
choose **Ready**. Cast off confirms the captain’s own readiness and waits for every other human. Equipment and
participant eligibility freeze at departure. Loadout changes clear readiness; captain boat changes clear the
crew’s readiness. Unfilled expedition seats become AI crew. Public competitions retain the approved roster,
locked draft and automatic boarding. Reconnecting restores the existing seat and health.

Hero, marine-card and utility choices stay fixed at sea. **Change loadout at harbor** in the shared voyage/Escape
menu offers a fresh harbor before editing. Returning abandons the unfinished catch; other crewmates can continue.
Returning after a completed voyage preserves the current pirate, utility, card and entitlements.

**Abandon voyage · return to Pirates** is available in the voyage menu. Its warning can be cancelled; confirmation waits for server acknowledgement before leaving. Saved coins/cards/equipment and already completed rewards remain intact. Deliberate abandonment releases the old seat and unfinished reward eligibility, so re-entry starts a fresh voyage. An interrupted connection still reconnects to its original seat. Harbor and results have their own visible **Return to Pirates** controls. Public competitions retain their fixed roster and loadout rules.

| Action | Control |
| --- | --- |
| Walk / run | WASD / Shift; click a station to approach it |
| Operate / release station | E, inside its physical operating circle |
| Wheel | W/S throttle, A/D rudder; Shift runs on deck |
| Harpoon / reel | Click; hold to reel an attached cable |
| Pay out / hold / cut | Hold Q / release / X |
| Reload | E or click at the mounted weapon |
| Small catch / large catch | Up to 5 m: press 3 and throw a handheld net. Above 5 m: use the stern net |
| Stern net | E at a rear rope; R deploy/stow; hold Click haul, Q pay out, X cut; hold R 8 s to recover a broken rig |
| Rigging | W/S deployment, A/D trim, Space auto-trim, F fold |
| Hero / card / utility | 1 uses the permanent hero skill; 2 the equipped card; 3 the chosen net, hammer or glasses |
| Repair | Equip the repair hammer, press 3 to select, aim at a green highlighted part within 2.5 m and left-click once per swing; repairs use ship supplies |
| Anchor | E operates; Space lowers/retrieves, X cuts, R replaces |
| Crew orders | G or Crew orders; select a bot, job, and target |
| Inspect target / chart | Click a creature / M |
| Set bot destination | Click the chart, then assign a sailing job |
| View | Wheel zoom, right-drag pan, Follow restores the camera |

Thrown nets handle animals up to 5 m using the existing charge, quality and capture rules. Animals above 5 m require the ship’s reusable stern net; it is standard equipment regardless of handheld utility.

### Stern net · large catches

Walk to either rear rope drum and press **E**. **R** deploys/stows an empty net; hold **Click** to haul, **Q** to pay out, **X** to cut your side. One operator pulls both ropes at up to 0.5 m/s; two pull at up to 1 m/s, reduced by load. Expedition bots can be assigned **Haul stern net** and Port/Starboard through Crew orders. Humans can relieve them. Competitions use human operators only.

Two ropes join the stern corners to the ends of a 12 m wide, 12 m deep net. It deploys 12 m aft, pays out to 18 m and hauls to 2 m. The submerged wall blocks swimming across it; animals can go around its ends. Current moves its lightweight body, and the sparse mesh bows cosmetically by at most 0.5 m. Terrain contact opens the rig rather than allowing fishing through land.

Ropes use load-sensitive curves: slack line droops and drifts with the current, while taut line straightens. The connected net surface has curved weighted edges and a small traveling billow from water flow and the catch. Three water samples move its float line. Both views interpolate the same net pose/loads between snapshots and share reusable drawing storage capped at five ships. Each rope has six drawn segments and no new physics joints; the existing one-body/two-cable collision and capture model remains authoritative. Broken/removed nets release their drawing grid. Original 8x4, 8x6 and 8x8 pixel braid patterns repeat continuously along these curves: fine mesh strands, medium borders and thick hauling lines. P45 uses cached pattern projection; perspective shares one bounded camera-facing ribbon mesh and a 768-byte atlas, with no per-braid objects. See [rope pattern sources and native PNG exports](assets/rope-patterns/README.md). `node --expose-gc mods/tibia-pirates/fishing/scripts/bench-stern-net-visuals.mjs` measures the bounded visual update separately from full rendering.

Harpoon a living, exposed animal above 5 m with your own ship. Exhaust it to **25% stamina** or injure it to **30% HP**, then steer its body into the net. Only one animal can be trapped at once; stronger animals still load the wall and can snap it. Haul to the stern and keep relative speed below **1.5 m/s**. Landing within 3 m is guaranteed, consumes no throw and makes no capture roll. It transfers the catch to two breakable towing attachments, freeing the net. Existing two/three large-catch capacity and rewards remain.

Either stern rope snapping or being cut opens the net and guarantees escape for its unfinished catch, even if harpoons remain. Hold **R continuously for eight seconds** at a rear station to recover/reset the empty rig, free of charge. Leaving, disconnecting or releasing R resets recovery progress. Reconnect never repairs ropes. Reinforced-rope ownership upgrades both stern ropes at departure; existing net quality sets landed tow strength and the geared winch improves hauling under load. Sinking or ending a voyage discards any unfinished net capture. Only retained live catches award chests at return.

While on foot with the net selected in slot **3**, the dashed arc and landing ring show the next throw's
predicted water entry in P45 and third person. Selecting the weapon or card hides the preview immediately.
The footprint follows the calm fishing sea level; capture success still depends on hitting the creature and its capture rules.

For an isolated catch-to-loot walkthrough, run `node mods/tibia-pirates/fishing/scripts/preview-loot.mjs` and
open its loopback URL (8791 by default, overridable with `FISHING_LOOT_PORT`). Save a pirate with a capture net, cast off,
then prepare the small fish to refill throws. Press 3 to select the net, aim the ring onto it and left-click, then **Finish voyage & see loot**. This explicit preview uses separate
test saves and guarantees catch/card rolls. It retains ordinary net collision, catch value, chest settlement,
animated chest results and collection UI. It does not change the normal career or hosted reward rules. **New test** starts
another attempt. The browser verifier is `scripts/verify-net-loot-browser.mjs`.

Bot harpoon operators use manual reel/payout decisions through the same cable solver. Sailing bots require a destination, repair bots require supplies and walk to damaged parts, and human operators can relieve bots by walking to their stations. Unassigned bots stand by.

## Experimental local camera modes

Run `npm run fishing:cameras` (also enabled by `npm run fishing:kraken`) and open the printed loopback URL. Choose a hero to enter the real in-memory expedition. The camera starts in P45; **C** switches between P45 and third person. **Esc** opens graphics settings in the pause menu. Hosted Deepwater remains unchanged: `createFishingServer({ development: true, experimentalCameras: true })` is an explicit opt-in and refuses a non-loopback bind. `/api/status` advertises this capability; ordinary servers default to false. There is no new environment key, migration, account permission or game-server connection.

In third person, ordinary mouse movement looks around the centered view and **WASD** walks relative to the camera’s horizontal direction. C or a canvas click captures the pointer; Escape, chart, dialogs, menus and focus loss release it. A center reticle drives aiming and picking. Station controls retain their usual meaning, and Shift retains the hero's existing running speed. Wheel changes third-person distance. P45 retains its original pan/zoom. **M** opens the original sea chart and restores your chosen view when closed. Mode shortcuts ignore typing and dialogs; losing focus clears held movement. Third person remembers yaw and pitch.

A Kraken carry eases toward third person over **0.6 seconds**, following a continuous client pose of the interpolated arm tip and then the authoritative interpolated throw. During a player carry/whip, the perspective arm, body and camera share that render-time pose. The camera never follows the 12 Hz sprite-raster cache or waits for worker image completion; ordinary arm rasters keep their existing cadence. During a throw, the automatic third-person view smoothly aims back at the player's own moving ship, keeping the horizon level despite the body's tumble. Right-dragging yields ship tracking to manual look for that grab. The previous view/settings return over **0.6 seconds** at the first ship-object hit, water skip/contact or deck landing. A rescue drop stays in third person until contact without forced ship aiming. Choosing any camera, or opening the chart, cancels automatic control for that grab. Death/ragdoll forces third person until respawn/recovery; disconnection and voyage cancellation release creature control. The private **Rescue carried player** review hook defeats the existing grip with three ordinary arm hits, then pauses the real drop without resetting the voyage.

The Three.js renderer consumes the existing ship/creature recipes, masked fin spans, damaged parts and posed arms; crews use the shared runtime-skinned pirate GLBs, rasterized through the existing crew compositor. Its source mapping is `(Three X, Y, Z) = (naval x, height, -naval y)`, with metres preserved. Perspective ray hits route equipment selection, aiming and walk destinations through existing server-validated inputs. Camera motion never changes simulation positions, speeds, throw outcomes or rewards. The original P45 path and perspective path share snapshot interpolation/prediction and pose preparation; only the active world draws except during short crossfades. Graphics failure returns to P45 with a visible explanation. The private review panel includes **Camera diagnostics** and a graphics-loss test.

Defaults: 70° vertical FOV, 0.9 m eye height, 4 m third-person arm (0.75–12 m), 0.025 m near plane and 150 m third-person far plane, and device pixel ratio capped at 1.5. Terrain and water obstructions contract the arm immediately and recover smoothly. Ship objects never contract it; ordinary depth occlusion can cover the player. All upstream art stays in its original form; Three.js 0.180.0 is served locally with MIT license and checksums in `../naval/vendor/three/provenance.json`. Camera math was reimplemented from the user's Tibia3d guide dated 2026-10-31; no sandbox game state, maps or extracted sprites were copied.

The perspective skybox has a visual ten-minute day/night cycle driven by the paused/interpolated voyage clock, with sun, moon, stars, clouds, matching lighting and fog. Storm clouds blend from the existing authoritative weather. **Perspective sky** in the private review panel previews Auto, Day, Night or Storm; these overrides change appearance only and do not alter sea physics.

Third person reuses the original three tinted, seamless water noise layers and two counterflow reflection layers from the shared naval water preset, including their sizes, rotation, stretch, palette, offsets and current drift. Four cached 256×256 GPU textures reuse the already-loaded noise image/bitmaps; changing camera mode does not recreate them. Fishing seas stay calm throughout expeditions and competitions: no ambient waves, wave heave or whirlpools. Wind/current sailing forces and creature depth tint/fade remain. Shared naval battles retain their sea-state cycle. Leaving the view frees its GPU resources without closing the classic renderer's shared bitmaps.

The environment retains its solid primitive art. Crew planes composite the shared animated pirate GLBs with native pixel sampling and raster outer outlines. P45-specific wakes, ink and small particle effects are not all reproduced in perspective. Initial pools are 8,192 cubes and 4,096 each spheres/cylinders, growing within caps of 32,768/16,384/16,384; line buffers retain their existing bounds; exceeding a budget visibly returns to P45. No service or map slot is added. Browser measurements and limits are in `docs/PERF.md`.

Tests: `node --test mods/tibia-pirates/fishing/test/camera*.test.mjs mods/tibia-pirates/fishing/test/perspective-*.test.mjs`, followed by `npm run test:fishing` and `npm run test:naval`. The ordinary root test globs include these suites.


## Physics and creatures

The server advances at 30 Hz, with ship, creature, anchor, and cable forces integrated together at 120 Hz. Taut cable force is `max(0, stiffness × extension + damping × separating attachment velocity)`; slack cable produces zero force. Force and turning moments act equally and oppositely at the actual attachments. A broken cable applies no further force. Reeling changes rest length with load-dependent winch speed; it never sets a creature position. Spools hold 70 m.

| Equipment | Stiffness | Damping | Breaking force | Reel speed |
| --- | ---: | ---: | ---: | ---: |
| Rope | 420 | 95 | 700 | 1.8 m/s |
| Chain | 900 | 150 | 1,800 | 1.0 m/s |
| Reinforced rope | 420 | 95 | 1,050 | 1.8 m/s |
| Reinforced chain | 900 | 150 | 2,600 | 1.0 m/s |

The HUD warns at 70% and 90% load. No automatic clutch protects a human operator. Stamina expenditure depends on the creature's own configuration, line load, and bursts; slack recovery waits three seconds. Fatigue reduces thrust and swimming speed without clamping externally applied impulses. Species attack telegraphs precede impact and allow the ship to move away.

All **20 original models** and their individual balance values live in `src/catalog.mjs`; the Logbook Field guide exposes capture advice and expanded creature statistics. Catch collection shows delivered side-profile creatures ordered by length; Marine cards shows card abilities and owned copies. Sunfish, tuna, dolphin, manta, sharks, narwhal, whales, octopus, squid, megalodon, and all three mythics are implemented. Every voyage includes all 17 natural species plus extra common catches and one seeded mythic: Moby Dick, Kraken, or Leviathan.

The editable recipes were read from Ligase's `output/sea-creatures-p45-2026-10-23/definitions`. SHA-256 hashes and original IDs are in `assets/provenance.json`. Source artwork remains intact. The renderer supports cylinders and masked extruded fins, arbitrary headings, and animated model groups. Original v1 ship pixels delegate to the original renderer unchanged. Creature rendering uses the existing bounded raster worker/cache system.

## Career and hosting

SQLite stores coins, purchases, equipped loadouts, discoveries, best catches, and unique expedition settlements. Each voyage pays each departure identity once, including disconnected crew. Standard wooden boats/caravels have six hold spaces and two towing positions. The galleon costs 3,000 coins and supports ten/three. Reinforced rope costs 400, chain 900, and the stronger winch 600. There is no connection to TibiaWeb gold or inventory.

Catch value is `round((40 + .12 × maxHP + .08 × maxStamina + .05 × maxForce) × (.5 + .5 × HP/maxHP) × rarity)`. Mythic rarity is 3; all others are 1.

| Variable | Default / purpose |
| --- | --- |
| `FISHING_PORT` | 8789; override when occupied |
| `FISHING_HOST` | 127.0.0.1; only change for an intentionally hosted service |
| `FISHING_DATA_DIR` | `$XDG_DATA_HOME/deepwater`, else `~/.local/share/deepwater` (any persistent host directory) |
| `FISHING_ACCOUNT_API` | Account-service URL; enables mandatory authenticated character entry |
| `FISHING_DEVELOPMENT` | Off; `1` enables loopback test setup hooks |

`createFishingServer` and `accountResolver` are exported from `server.mjs`. Browser exports `mountFishing`, `createFishingMode`, `HttpFishingTransport`, and `FishingExpedition` are in `src/index.mjs`. Import browser modules under `/fishing/modules/fishing/src/index.mjs`; the service also serves the reused naval modules independently.

Open **Harbor → Deepwater Fishing → Co-op expedition** in the lobby. The card obtains a fresh in-memory account token and the selected character, and returns to Harbor when you leave the pirates. The fishing host verifies that token against `/api/session`, verifies character ownership against `/api/characters`, and binds the career to the verified account ID. Older native account hosts are supported by reading the subject of the exact `tw1` token only after successful upstream validation. Client identity, HP, positions, captures, and rewards are never accepted as authority.

For the optional Windows native host (personal tooling outside the repo: set `TW_NATIVE_ROOT`, default `build/native`; the launcher stops with a clear message when it's missing), `TibiaWeb-Local.bat` prepares a guarded `/fishing/` proxy and authenticated service on **8792** for its next normal startup. `node scripts/configure-native-local-fishing.mjs` prepares that configuration separately, with a backup and syntax check. It does not restart the running host or swap its active lobby release. Build and activate the updated lobby using the normal release process.

Container hosting uses `deploy/compose.fishing.yml` with profile `fishing`, a persistent career volume, and the `/fishing/*` route in Caddy. Account and character services remain on their existing routes. Active voyages are memory-resident; restarting the fishing process interrupts them, while completed careers and purchases persist.

## Validation

- `npm run test:fishing`: physics, captures, behavior, room/authentication boundaries, persistence, all 20 models, and the real raster worker.
- `node mods/tibia-pirates/fishing/scripts/verify-harbor-exit-browser.mjs`: private full Pirates lobby → co-op → harbor/repeated selection → departure → cancelled/confirmed abandonment → fresh entry. Set `NAVAL_BROWSER` to Chromium; optional `NAVAL_REVIEW_PROFILE` reuses a closed test profile when disk is constrained. Reports and screenshots stay under ignored `build/`.
- `npm run test:naval`: shared naval/rendering regression suite.
- Lobby: `npm test -- --run test/fishing.test.ts test/ship-wars.test.ts`, `npm run typecheck`, `npm run build`.
- `node mods/tibia-pirates/fishing/scripts/browser-smoke.mjs`: one short hook-driven Chrome walkthrough, including physical securing, results, purchase, reload, and saved loadout. Start a separate loopback service with development enabled. Screenshots default to `build/fishing-review` (`FISHING_SCREENSHOTS`); Playwright comes from the repo (`npm i --no-save playwright`) or `FISHING_PLAYWRIGHT_PACKAGE`. Hooks are absent from normal services.

The **Catch manifest** lets the captain release cargo or a secured tow during the voyage to free space for a better catch. Released creatures escape back into the water and earn no payout.

Creature steering is tuned in `src/catalog.mjs`: `maxTurnRate` is radians/second, `turnAcceleration` is radians/second², `tailBeatHz` controls swimming cadence, and `lateralResistance` damps sideways motion through water. The journal and target HUD display turn limits in degrees/second. Dolphins turn at up to 100°/s, tuna at 60°/s, manta rays at 20°/s, and blue whales at 10°/s. Swimming follows persistent courses with species-specific weaving, gradual turns and speed-dependent animation; fatigue weakens swimming and steering. These are applied forces, so cables can still pull creatures sideways or beyond their self-propelled speed.

Underwater bodies render before vessels and are clipped against the above-water hull silhouette, including deck seams. Animated poses share a bounded, independent last-completed raster per visible creature, preserving visibility when the worker is busy or its heading cache recycles an image.

## Creature depth and water surface

All twenty species have server-controlled `z` and `vz`, shared by expeditions and competitions. Ordinary fish cruise beneath the surface; sharks, cetaceans, Kraken and Leviathan periodically surface. Exhausted and secured catches settle near the waterline. Species positions are calibrated against the original editable model bounds. The Kraken remains concealed until its existing opening permits emergence, and the controller uses existing swim seeds without consuming additional randomness.

Submerged pixels receive water tint, existing water glints and exponential transparency with depth. Fins, backs, crests and tentacles above the local water plane retain their original colors. Waterline foam and small contact rings mark crossings. There are no mirrored creature reflections. Harpoon collision, attack timing, stamina, capture eligibility and cable forces remain planar and unchanged; depth-aware pointer projection and visible cable endpoints keep interactions aligned with the art.

The existing raster worker produces a cached 16-bit local-height map alongside each image. Z updates change compositor uniforms rather than rebuilding geometry or rerasterizing it. One shared GPU atlas prepares cropped submerged/exposed tiles; boats and crew retain their drawing order and hull occlusion. Color/height textures reuse per-owner allocations, capped at 32 MiB, with a separate 32 MiB CPU frame cache and a maximum 16 MiB output atlas. Offscreen and effectively transparent creatures request no raster work; live owners can retain cached poses for resurfacing, and removed/cargo owners release their material resources.

The Canvas fallback uses the same height data, quantized depth/plane values and approximately 8 Hz masks, with immediate depth edits while paused. It also handles a missing or lost WebGL context. Its wave clipping and edge treatment are approximations; neither path performs volumetric refraction or a complete underwater scene render. The shared renderer can approximate wave surfaces in its isolated depth workshop; actual fishing voyages use a flat sea-level plane.

Run `npm run fishing:depth` and open the printed `/depth-review.html` loopback URL. Choose a species and use **Surface**, **Dive**, the Z slider, automatic swimming, pause, waves and height inspection. Crowded mode includes all twenty species; tentacles and a sinking ship can be added. The linked-rig workshop also has a water-surface-height slider and shares this material.

- `node --test mods/tibia-pirates/fishing/test/creature-depth.test.mjs mods/tibia-pirates/fishing/test/water-body.test.mjs`: vertical profiles, calibration, snapshots, unchanged hit/capture rules, depth-aware aiming, height-map parity, fade/split, cache reuse and disposal. Existing root/fishing globs include these tests.
- `node mods/tibia-pirates/fishing/scripts/verify-depth-browser.mjs`: real controls, surfaced shark/whale/Kraken/Leviathan screenshots, deep fade, Z-only raster reuse, waves, crowd/sinking, Canvas fallback and responsive layout.
- `node mods/tibia-pirates/fishing/scripts/bench-depth.mjs`: matched GPU-versus-color-baseline benchmark with 60 warm-up and 120 measured pairs per scene. Alternate measurement order to reduce first-pass bias; the 2 ms target uses active p95 minus baseline p95, consistent with the existing debris benchmark. Individual paired deltas are retained as noise diagnostics, not hidden.

Both browser commands require an existing Playwright installation and browser; `PLAYWRIGHT_MODULE`, `BROWSER_CHANNEL` and `BROWSER_EXECUTABLE` select them without installing anything. `FISHING_DEPTH_URL` defaults to `http://127.0.0.1:8807`; set `FISHING_PORT=8807` on the launcher to use that address. Reports and screenshots default to ignored `build/kraken-rig/depth`. Measurements and limitations are recorded in `docs/PERF.md`.

## Linked Kraken rig prototype

Run `npm run fishing:rig` and open the printed `/rig-prototype.html` loopback URL. This separate, in-memory workshop reuses the original Kraken body, Caravel hull and 28-bone tentacle. It does not change the encounter, account data, rewards or multiplayer protocol.

Drag the purple **body** handle or gold **free tip**. **Attach to ship** follows a hull-relative anchor through translation and rotation; **Attach to player** follows the cyan player walking on the moving deck. Sliders control the ship, rotation, player position and tip height. With the canvas focused, WASD moves the ship, Q/E rotates it and arrow keys walk the player. Manual movement disables automatic motion. Pause freezes playback while allowing deliberate anchor edits; Reset restores the scene.

The root follows the body, and bounded FABRIK solves equal-length bones toward each independent tip. A preferred curved pose and exponential relaxation provide secondary sway; forward passes limit sharp bends. A discrete circular seed recovers singular or nonconverging chains. Attachments beyond the 224-authoring-unit reach are rejected or released with a visible reason. An unreachable free target extends the arm without stretching. Grabs demonstrate attachment only: there are no pulling forces, damage, hull wrapping or gameplay authority changes.

**Eight-arm stress view** adds seven independent procedural tips; attachment controls continue to operate arm one. Skeleton overlay, skeleton-only view and looseness isolate the movement. Skin requests sample at 12 Hz through the existing Surface worker, with at most 24 cached arm images and one independent last-completed image per arm. Synchronous rendering is available for comparison. Pose revisions include arm identity so equal-time poses cannot alias.

The workshop reports display frame rate, solver milliseconds per complete step, raster milliseconds per completed arm, endpoint error and segment count. Rolling p50/p95/p99 windows hold at most 600 samples and reset when changing arm count or rendering mode. Raster timing includes deformation, compilation and rasterization, excluding queue wait, transfer, canvas upload and GPU overhead. See `docs/PERF.md` for measured results and limits.

- `node --test mods/tibia-pirates/fishing/test/rig-*.test.mjs`: solver, anchors, reach boundaries, original-art preservation, real worker parity and bounded independent caches; included by the existing root/fishing test globs.
- `node mods/tibia-pirates/fishing/scripts/bench-rig.mjs`: repeatable sequential one/eight-arm solver and per-arm raster timings.
- `node mods/tibia-pirates/fishing/scripts/verify-rig-browser.mjs [output-directory]`: real dragging, attachments, ship rotation, deck walking, release/rejection, pause/reset, eight arms, worker/synchronous rendering and responsive screenshots. Start the private preview first; `FISHING_RIG_URL` overrides its default `http://127.0.0.1:8807`. Optional `PLAYWRIGHT_MODULE` selects an installed Playwright entry file; `BROWSER_CHANNEL` (default `chrome`, e.g. `msedge`) or `BROWSER_EXECUTABLE` selects an existing browser. No browser or dependency is installed automatically. Artifacts default to ignored `build/kraken-rig`.

## Kraken tentacle art and animator

`npm run fishing:tentacles` starts a private, in-memory art workshop and prints its loopback URL. It retains continuous rotation, directional water strikes, playback/scrubbing, rattle strength, and an illustrative entrance timeline. Use the gameplay review below to inspect the authoritative encounter timing.

The editable source recipes, authoring notes and rebuild commands are in [assets/kraken-tentacles/README.md](assets/kraken-tentacles/README.md). The native export supplies three editable eight-direction `.aseprite` models and six sampled idle/attack timelines. Each source has 28 named segment groups and 108 original solid primitives. The animator can reload an edited bind-pose JSON while retaining the segment groups.

## Kraken encounter

The isolated three-arm opening review retains this sequence. Ordinary voyages use the articulated eight-arm Kraken described below. Only the Kraken uses this opening. Within 75 m, an indistinct blur replaces its body, name, health and target. The nearest sailing ship entering 35 m triggers four seconds of deepening blue water around the entry position (soft 90 m radius). Harbor preparation cannot trigger it. The water effect renders beneath vessels and crew.

Spiral crown, Serpent rise and Hooked lash then rise approximately 12 m around that fixed entry position, clear of hulls and map edges. Select an exposed arm or assign a harpoon operator through Crew orders. Each has 15 HP and takes three ordinary five-damage shots. Hits consume the projectile without creating a cable. Arms cannot be secured and grant no catch, discovery or payout.

The three roots drift slightly in clear water. Arms alternate the existing area strike with a grab attempt. Strikes retain their nominal six-second cadence, stagger and 1.8-second warning; an active grab/carry defers the next strike. The orange lane locks its heading when the warning begins; move the hull clear before water contact. A strike reaches 12 m and deals 25 hull damage once per affected ship, using its actual compound hull polygons. These opening strikes do not directly injure crew. Grabs use the carry/throw rules below with the opening arms' 12 m reach. Defeated arms retract and cancel their attacks. Clearing all three starts a two-second rise before the normal Kraken becomes targetable and aggressive, even without a cable. Its existing health, stamina, force, fatigue, crew attacks, capture and rewards are retained.

Retreat preserves every arm's damage and defeat for the voyage. The surfaced Kraken stops pursuing ships beyond the 90 m encounter leash and swims back toward its encounter area. Water fades over two seconds after capture, death or voyage completion. Releasing a captured Kraken restores its surfaced encounter without rebuilding arms. Competition crews share the opening; the first successful body harpoon still establishes the normal claim.

The server-owned controller advances once per simulation step, after projectile processing. Snapshots include encounter phase/timestamps, arm health, drifting roots, tips, grab state, headings and locked attacks; arms remain outside the species catalog. Idle/area-strike art remains authored; grabs, carries, whip throws and the brief return use the shared 28-bone solver. The Surface worker and synchronous fallback use the same tagged poses at 12 samples/second. The tentacle raster cache holds at most 24 images plus one independent last-completed image per visible arm.

### Local review and checks

Run `npm run fishing:kraken`, open the printed loopback URL, and use **Ready to sail → Cast off**. The private in-memory fixture starts with the linked Kraken in calm water. **Reset 3 opening arms** switches to the concealed body's original opening; **Reset linked Kraken** restores eight arms. **Grab warnings**, **Boat + player holds**, **Throw through ship** and **Throw across sea** prepare paused states of the real controller. **Play/Pause** resumes/stops server physics. Reset repairs equipment and restores crew. Normal controls and AI crew orders work throughout. These hooks require the existing loopback development endpoint and are rejected on normal services; ordinary player inputs cannot choose phases or variants.

- `node --test mods/tibia-pirates/fishing/test/kraken-*.test.mjs`: controller, both multiplayer modes, real projectile/capture boundaries, authored geometry and worker/fallback rendering.
- `node mods/tibia-pirates/fishing/scripts/bench-kraken.mjs`: isolated controller and cold pose/raster timings, bounded image estimates and process RSS.
- `npm run test:fishing`, `npm run test:naval`, then `bash scripts/test-all`: fishing, shared naval and repository regressions.

Other mythic concealment and the Leviathan vortex remain deferred. No service, migration, paid dependency or new reward path is introduced.

### Articulated Kraken

`npm run fishing:kraken` enables eight independent 28-bone arms anchored to a swimming body. The body uses the original Kraken art with its static arms removed; new poses reuse the existing tentacle models and shared FABRIK solver. Normal co-op, competition and Nature Call use the articulated Kraken. Its eight moving arms replace the original 66 rigid arm/sucker/feeding-tentacle primitives in the playable render registry. The three-arm opening remains available through the isolated local review.

Gold tip rings telegraph a grab for 1.8 seconds; red rings indicate a hold/carry. Arms alternate hull and individual crew targets across attempts, prioritizing humans. Only one arm restrains a ship at a time; separate arms reserve separate players. Ship grips follow hull rotation and apply bounded spring/drag loads. Boat holds last three seconds, ending early after three arm hits, beyond 22 m reach, or when the target becomes unavailable. Defeated linked arms return after eight seconds. The linked variant replaces the old body-area attack with grabs. Body capture, stamina, cables and rewards otherwise retain their rules, with the linked head's smaller bounds.

A grabbed player leaves their station and rides the tip while the arm returns to idle swaying for a seeded **3–10 seconds**. Walking, firing and reloading are blocked while carried or airborne. The arm then winds up its authored whip motion and launches the player with seeded angular speed. A ship-directed throw aims through two distinct intact equipment objects; swept body collisions break them through the existing fracture/consequence system, slowing the body at each impact. If no reachable pair remains, it chooses the sea route. An open-sea throw starts at55 m/s in a seeded clear direction and skips across the calm sea surface up to four times. After the final skip it uses normal overboard death and respawn. Ship throws can settle on the player's own deck or finish overboard.

The camera follows the player's world position and height throughout carry and flight, overriding manual pan/map focus. The carried sprite uses the last completed arm skeleton so it remains attached during worker raster delays; flight interpolates position and unwrapped spin between snapshots. Shooting down the carrying arm drops the player at the current tip, allowing a deck rescue when positioned safely. Sailing away does not detach an already carried player. Death, disconnect, source-ship sinking and encounter cancellation release the grip; voyage completion clears all throw records. Both three-arm and eight-arm forms use this same controller. Throw direction, duration, collision sets and death outcomes are server-owned; spawn randomness is unchanged.

Use WASD and the existing equipment controls, click an arm to select it, and launch/reload harpoons normally. Use Crew orders to assign supporting harpoon fire. **Boat + player holds** prepares a paused authoritative grip for inspection; **Play** resumes ordinary physics. **Reset linked Kraken** clears grips, restores arms and pauses near the ship. These controls use the existing loopback-only development boundary and in-memory career storage.

- `node --test mods/tibia-pirates/fishing/test/linked-*.test.mjs`: server mechanics, real projectile hits, both modes, review stages, source-art preservation, render pose identity and held-player prediction. Included in the existing fishing/root test globs.
- `node mods/tibia-pirates/fishing/scripts/verify-linked-kraken.mjs [output-directory]`: self-hosted normal departure, three/eight-arm carries, visible pose glue/camera, rescue drop, both actual throw routes, two equipment impacts, fast skips, death/respawn and Canvas fallback. Captures JPEGs and timing/memory results, installs nothing and stops its own server/browser. Requires existing Playwright/browser settings described above.
- `node mods/tibia-pirates/fishing/scripts/bench-kraken-player.mjs`: controller/throw and all-arm solver percentiles, actor states and lazy component payload cost for both forms. Tests in `kraken-player*.test.mjs` run through the normal fishing/root globs.
- `node mods/tibia-pirates/fishing/scripts/bench-linked-kraken.mjs`: isolated controller and all-eight-arm pose p50/p95/p99; excludes rendering and network work. See [performance notes](../../../docs/PERF.md) for measured costs and limits.

Deck rendering uses an explicit foundation pass for every deck height followed by a hull-wall background pass, then fittings, sails, linked tentacles and crew. Above-water linked tentacles join the ordinary world-depth list at their tip's planar position and bypass the full-body hull mask; their underwater portions still draw below ships. This is a sprite-order rule, so intersections between individual tentacle segments and tall objects remain approximate rather than per-pixel 3D occlusion.

`node mods/tibia-pirates/fishing/scripts/verify-render-order.mjs [output-directory]` self-hosts the local fixture and captures five ship headings plus the Canvas fallback using the existing browser settings. Screenshots and results default to ignored `build/kraken-rig/render-order`. Unit regressions cover raised decks preceding every fitting/crew draw and linked tips using the correct depth without masking ordinary creature bodies.

## Head-led Leviathan

Every Leviathan in co-op, competition and Nature Call uses head-led movement. Run `npm run fishing:leviathan`, open the printed loopback address, and enter **Ready to sail → Cast off** for the isolated encounter review. The Leviathan steers only its head; ten following body sections sample a private, bounded 3D head-path history. Sections advance by travelled distance, retain bends and depth changes, and use the original creature recipe with a world-up rig and an attached tail. Snapshots carry eleven body stations, not the private history.

Ordinary swimming alternates deeper dives and surface passes. An attack first marks a **10 m landing area** and dives for **2.5 seconds**, then leaps on a **three-second arc** reaching approximately **12 m above water**. The landing point is fixed when the warning begins, including a small bounded lead for a moving ship. Sail clear of that area to evade it. The head enters first while the body follows the airborne path. One impact deals up to **450 hull damage and 80 crew damage**, with distance falloff and actual hull intersection. Recovery dives for 2.5 seconds; the next attack waits 20 seconds after recovery. These are the existing fishing breach balance values; Nature Call retains its own species hull-damage budget. Exhaustion, capture, death and voyage completion cancel an attack.

Harpoons can hit the curved body. Cable attachments remain on the struck body station, with damping along its path tangent; capture still requires low stamina, close range and matched speed. Water splitting/fade, the worker path, bounded animated cache and Canvas fallback are shared with the existing renderer. Skin requests sample at 10 Hz and retain the last completed image during work. Body segments do not each run AI, physics or a separate raster pass.

The **Local encounter review** panel prepares paused snapshots for **Reset Leviathan**, **Deep dive**, **Impact warning**, **Airborne**, **Head-first descent**, and **Impact**. **Play/Pause** resumes or stops the real server. Development staging remains authenticated and loopback-only; ordinary services reject it.

- `node --test mods/tibia-pirates/fishing/test/leviathan*.test.mjs`: path history, deterministic depth, impact/cancellation, both multiplayer modes, curved-body hit/cable/capture geometry, interpolation, finite skin frames, original solids, upright turning, worker parity and cache bounds.
- `node mods/tibia-pirates/fishing/scripts/verify-leviathan.mjs [output-directory]`: self-hosted normal departure/leap/damage, six staged screenshots, real skin/height-map readiness and Canvas fallback, using the existing browser settings. It installs nothing and closes its own resources.
- `node mods/tibia-pirates/fishing/scripts/bench-leviathan.mjs`: isolated controller and skin/height-map p50/p95/p99, history/station counts and JSON payload delta. See [performance notes](../../../docs/PERF.md) for actual measurements and limitations.

Water contact preserves the head's full incoming velocity. During the 2.5-second recovery, exponential water drag slows the descent gradually (about0.58 s to halve the falling speed) and eases horizontal motion toward swimming speed. The integrated trajectory stays continuous at impact and carries its remaining velocity back into ordinary swimming; landing damage is still applied once at the original marked point.


## Pirate crew heroes

Choose a pirate hero from the top bar in harbor or at sea while alive, on foot and at full health. The same [five-hero roster and balance table](../naval/README.md#pirate-heroes) applies to co-op, competitions and training. Their server-owned movement, harpoon reload, rowing and direct repair modifiers affect authoritative actions; the Quartermaster repairs 50% faster without changing supply cost per HP. Crew roles and bot orders stay independent of hero identity. Hero selection survives room joins, equipment changes, reconnects and new voyages. The five original rigged pirate models replace account outfits in the naval view. Selection previews, players and bots share the same GLB appearance system. See the [runtime, scale and lifecycle details](../naval/README.md#pirate-heroes).
## Ballistic harpoons and water splashes

Deepwater expeditions and competitions share Ship Wars' gravity-only 3D ballistics. Aim at the current position of a fish or tentacle; the server automatically chooses launcher elevation and speed. The guide shows the reachable point when aim exceeds the existing turning/range limits. Players lead moving creatures themselves. Harpoons emit one splash on water entry, continue underwater without drag, and only hook bodies intersected at the correct depth. Shots above a creature or arm miss.

Kraken water skips and final water entry use the same scalable upward crown, droplets and foam as cannon impacts. Scale derives from velocity before rebound, so subsequent skips become smaller. The shared effect works in P45 and perspective views; see [the ballistic workshop and effect API](../naval/README.md#3d-aiming-and-water-impacts). Mortars have a tested high-arc physics profile only; no mortar equipment has been added.

## Shared naval controls and mortars

WASD always walks and releases the current station/action. At a lookout it begins descent before walking. Use ↑/↓ for throttle or sail opening and ←/→ for steering or trim. Movement also cancels queued approaches; incapacitation still overrides control.

Caravels and Galleons include one Heavy Mortar: mouse aims, Space/click fires and R reloads (12 s base). It uses the same server-owned high-arc trajectory, muzzle/pivot model, 70 m range and scalable water splash as Ship Wars. Its blast damages available creatures and carrying tentacles; fishing competition ownership and protection rules still apply. Rival crews' ships remain protected. Harpoons retain underwater catches and the existing secure/cargo economy.

The at-sea HUD now keeps compact player/hull health, voyage time, minimap and contextual actions. Details opens crew/equipment/catch telemetry; cargo and orders remain accessible from their buttons. Encounter warnings remain visible. Ordinary marine species, swimming/depth, hit geometry and basic rendering are shared with Ship Wars, which adds no fishing rewards or mythic encounters.

Started weapon reloads continue on the server while the operator remains at the weapon, including during brief input-packet gaps or inactive-tab throttling. Movement, leaving the station, disconnecting, death or loss of the station still stops the action.


## Crew ragdolls and predator feeding

Crew rigs now go limp during Kraken carries/throws, deck deaths and overboard falls, using the shared [skeletal ragdoll and feeding system](../naval/README.md#ragdolls-and-predator-feeding). Existing throw trajectories, water skips, rescue landings, capture rules and respawn timing are preserved. Nearby free sharks and orcas pursue dead water bodies, bite at the jaw, then carry and consume them. Bite blood spreads, follows the local current and fades in both camera views. This applies to expeditions and competitions. Passive, hooked and secured creatures do not join feeding, and player recovery clears the temporary rig/body state.

## Shared camera and graphics settings

Use **View settings** beside the camera buttons for quality, vertical FOV, sensitivity, inverted look, automatic creature cameras and optional adaptive resolution. First-person mouse lock is opt-in; Escape releases it. Gameplay distances and server rules remain unchanged. See [the shared 3D contract](../../../docs/NAVAL_3D.md) for controls, rendering budgets, lossless snapshot deltas, browser verification and the approval-gated fog-of-war proposal.

## Shared mythic runtime and strong-hit ragdolls

Every Leviathan now uses the head-history controller in normal voyages and competitions. Eleven stations follow the head through swimming, diving, the telegraphed breach and water-entry recovery. During an attack, swept 3D body contact applies one strong 22 m/s knockback per player, with crew height and body radius included. Surface landings keep their existing damage and falloff. Nature Call uses this same model/controller and targets only enemy ships and crew.

Cannon blasts, piercing shots and Leviathan contacts share the naval knockback handler. A living player enters the skeletal ragdoll when resultant horizontal speed exceeds 8 m/s. Equipment releases and actions stop until the player has been down for at least 0.6 seconds, speed falls below 2 m/s and lift falls below 0.2 m. Death and overboard keep their existing ragdoll/respawn behavior. Source creature recipes and all editable art remain intact.

### Naval polish controls

C switches between third person and P45. First person and on-screen camera buttons are removed. Esc opens the pause menu, including graphics and camera preferences. Ragdolls force third person until respawn/recovery; ship objects can occlude players without pushing the camera. Ship Wars hides interaction/action panels and keeps wind/current arrows visible at the top. Its harpoons tether fish, rocks and coral with Space to reel and X to cut, without capture or rewards; fixed-solid impacts deal +200% damage (3x). Fishing with experimental cameras uses Q for cable pay-out, freeing C for the shared camera shortcut; ordinary hosted Fishing keeps C for pay-out.

## Network responsiveness

Fishing predicts local walking before drawing, sends controls independently of animation callbacks and releases held input/routes on blur or hidden pages. Standalone voyages and hosted competitions support lossless delta snapshots, bounded slow-reader handling and silent-stream recovery. Gameplay remains server-authoritative. See [the implementation and validation report](../../../docs/PIRATES_NETWORK_RESPONSIVENESS.md).

## Nautical atlas menus and delivered rewards

Read [the complete workflow and button audit](../../../docs/PIRATES_UI_WORKFLOW.md). Catch secured notifications
are provisional: bring the creature home. Settlement splits crew coins and gives each eligible human a personal
species chest and card roll. The opening animation, Open next, Reveal all and Skip animation only present saved
receipts; they never pay or roll again. Training, sinking and lost/released catches award nothing.

The Logbook has separate Catch collection, Marine cards and Field guide views. Collection defaults to delivered
species, smallest first, and supports all-species silhouettes, search and reverse size order. Portraits use
unaltered original recipes in a separate orthographic view; metre labels show size and portraits are individually
fitted. Full identity-scoped receipt history supplies counts, independently of legacy shared wallets.

Readiness is always in the harbor footer: each player can **Ready to sail** or undo readiness. The captain's
**Cast off** also confirms their own readiness, so a solo angler still needs only one action. If another human
is not ready, the footer names them; their Ready action remains visible on every tab. Editing saved equipment
clears affected readiness. The Crew tab shows the invitation code and Copy control on mobile, too.


### Stern-net verification

`node --test mods/tibia-pirates/fishing/test/stern-net.test.mjs` exercises the deep swept wall, physical hauling, bot approach/takeover, rope failures, input permissions, capacity, terrain, snapshots and the compact HUD. `scripts/verify-stern-net-browser.mjs` launches an isolated loopback service and private save, enters through the real harbor and uses real station controls to deploy, haul, recover and receive loot in both cameras. The only scene preparation is an explicitly private exhausted/harpooned orca fixture; production gains no setup endpoint. Set `NAVAL_BROWSER` to an installed Chromium executable. Reports/screenshots default to ignored `build/stern-net-review`.

The runtime benchmark accepts `PIRATES_BENCH_STERN_NETS=1` to deploy all five competition nets and reports deployed count, snapshot bytes, tick p50/p99 and peak RSS. It adds no runtime configuration key to hosted services.


For the explicitly requested ordinary-player acceptance run, `node mods/tibia-pirates/fishing/scripts/play-stern-net.mjs` starts a private normal server at seed 42 and uses only standard session, readiness, crew-order and input requests. It physically approaches stations, tires a natural whale shark, pays out while sailing past, hauls it with assigned crew, lowers the chain anchor and waits for the normal ten-minute settlement. It performs no simulation edits, developer calls or time jumps. This is an opt-in live walkthrough, not a CI test or balance batch; it takes approximately ten minutes. Logs/reports stay under ignored `build/`.


## Cooperative force prototype (opt-in)

Run `npm run fishing:prototype` for a private, loopback-only prototype at `http://127.0.0.1:8804/`. It uses a separate local save and guest cookie. `FISHING_FORCE_PORT` and `FISHING_FORCE_SAVE` override that preview's port/save. Hosted deployments keep `TW_FISHING_FORCE_PROTOTYPE=off`; enabling it selects the new rules when a match is created, never during an existing voyage. Both expeditions and competitions share the implementation. No migration, new service or currency is needed.

The complete loop is **prepare → attach control lines → withstand warned runs/dives → exhaust → net and haul → tow home → dock → rewards and upgrades**. The private preview seed860 guarantees whale shark, orca and sperm whale by replacing ordinary population slots. Other seeds keep their normal rosters; all ordinary animals use the same force rules and mythics retain their encounter controllers.

### Supplies and working stations

Select exactly six control spools in Ship & equipment, initially four rope/two chain. Launcher material/grade comes from its existing loadout. Equipment and the selected stock freeze at departure. Firing reserves a spool; misses, cuts and breaks spend it. Landing returns intact attached control spools. The reusable stern rig and landed towing attachments are integral equipment, separate from these spools.

Six non-solid deck cleats provide independent load paths, with six active control lines per ship and four per animal. Hold **R for two seconds at an attached launcher** to transfer its line to a free same-side cleat and free the launcher. **E** operates/releases a cleat, **Click** hauls, **Q** pays out and **X** cuts. Hold **R for two seconds at a cleat** to retrieve its intact line when its actual attachment is within 3 m. Transfer preserves cable extension and does not create a teleport shock. Empty cleats hold no line; unoccupied attached cleats hold length. Bots can be assigned to manage cleated lines and physically walk to stations; human takeover remains available. Prototype mounted work takes precedence over a selected handheld utility.

### Force and exhaustion

Cables use 3D attachment distance and separating velocity. Taut lines share resistance through geometry and stiffness; slack lines carry none. Chain takes a stiffer share, tolerates more tension and reels more slowly. Vertical cable forces add to creature depth motion; buoyant ships/net supports retain their existing planar rigid bodies. No cloth, strand joints, ship roll or pitch are added. Articulated attachment heights are retained; hidden and scripted airborne phases remain protected.

A working launcher/cleat supplies 1,000 force, or 2,000 with the geared winch. Each stern operator supplies 500/1,000 force; the net retains 0.5/1 m/s unloaded solo/pair speed. Reeling slows and stalls against opposing load. Warnings remain 70%/90%. Above rated strength, overload accumulates toward 0.75 s; below 90% it decays twice as quickly. Above 150% breaks immediately. Either stern rope breaking still opens the panel and guarantees unfinished-catch escape. Eight seconds holding R recovers the empty rig without replenishing control stock.

Large captures require a living, exposed, own-harpooned animal at **25% stamina or less**. Low HP no longer substitutes for exhaustion; injury still lowers value. Exhaustion suppresses recovery for at least eight seconds. Once legitimately trapped, capture eligibility persists through that haul; death, net failure and voyage cleanup invalidate it. Landing remains deterministic within the existing 3 m body-to-rail distance and below 1.5 m/s relative speed. Small-catch rules and two/three large-catch capacity remain. Captured animals' remaining struggles consume stamina and apply force once to their body, alongside physical mass/drag, rather than adding duplicated tension to each tow.

Showcase profiles live in `src/force-prototype.mjs`: whale shark uses predictable runs and 1.5 s warnings/3 s recovery; orca alternates turns with 1.5 s warnings; sperm whale warns for 2 s before a force-limited dive and has 4 s recovery. Initial fatigue/effort tuning is centralized. Net bots wait until a hooked large animal is tired before deploying the trawl, conserve shots until within range/arc, give line during warned surges, and stow an empty rig for the return.

### Banking the voyage

The departure position becomes each crew's 20 m home circle. Leave it to begin, then sail back below 1.5 m/s for two seconds. The captain chooses **Dock & bank** and confirms. Competition team leaders are the first departure-roster seats. The server checks authority, actual position, speed and dwell; supplied team/coordinates cannot bank another crew. Returning removes that crew from active work/combat and protects the copied retained living catches. Unfinished captures are released.

At ten minutes, catches still at sea are lost. The HUD gives two-minute and one-minute warnings, home bearing/distance, spool counts, creature activity, line loads and current objective. Competition crews return independently and rank by banked value; a returned crew can wait safely while others fish. Matches finish when all crews return, sink or time out. Existing personal card rolls, coin division, prices, persistent ledger and exactly-once settlement remain. Training never pays. Reconnect restores the current stock, lines and overload without repair or resupply.

### Prototype verification

- `node --test mods/tibia-pirates/fishing/test/force-prototype*.test.mjs` covers forces, stock, transfer, capture gates, bots, transports, extraction, ownership, snapshots and settlement.
- `node mods/tibia-pirates/fishing/scripts/verify-force-prototype-browser.mjs [output]` runs an isolated staged browser check in P45, perspective and underwater inspection. Set `NAVAL_BROWSER` to an installed Chromium; it installs nothing.
- `node mods/tibia-pirates/fishing/scripts/play-force-prototype.mjs [output]` runs one ordinary-input, real-time private voyage without capture/position/time hooks, then buys equipment and departs again. Its separate pre-existing test wallet starts with 200 coins so the purchase can be checked after one catch; those coins are not an earned reward or a live-wallet change.
- `node mods/tibia-pirates/fishing/scripts/bench-force-prototype.mjs [output]` uses the existing 47-animal five-team population, fully occupied control/towing rigs and five deployed nets, with production snapshot metadata caching.
- `node mods/tibia-pirates/fishing/scripts/bench-force-client.mjs [output]` measures a real client, HUD/SSE and both camera views against a clustered five-ship visual fixture. Renderer CPU and display intervals are reported separately from server time.

The completed ordinary-input acceptance banked a naturally caught whale shark for 292 coins at 465.67 s, bought reinforced rope and cast off again. Runtime measurements and hardware/validation limits are recorded in `docs/PERF.md` and `MODLOG.md`.

Oars use the shared authoritative drive: stand by a highlighted handle and **hold E** to row immediately, then release E to stop. One oar propels and turns; paired rowers synchronize and balance their moments for forward propulsion. Each base oar averages full motor thrust over a stroke, with existing hero rowing bonuses. See [the shared oar rules](../naval/README.md#oars).

### Private Thais coastal expedition

After importing TibiaCamp's private map into ignored `assets/map/master.otbm`, run `npm run fishing:coast:build`, then `npm run fishing:coast`. Open the printed loopback address (default port 8805). This preview has its own save and cookie; it enables the existing force prototype. Hosted modes and the open-ocean preview retain their existing maps. `FISHING_COAST_PORT` and `FISHING_COAST_SAVE` configure only this private launcher.

The first coastal area is Thais, located from Captain Bluebear's imported marker. The build reads one 256 by 170 tile surface window plus a 16-tile collision halo, converts it to a conservative 2 m land mask and merges matching cells into rectangles. One original 32x32 Tibia tile equals one 1 m deck cell. This makes every metre-based ship, character, creature and equipment model three times larger relative to the scenery than the previous 3 m map import; visual and physical geometry stay aligned. The city is placed inside the existing 768 by 510 m fishing area, preserving open-water room. P45 uses native Tibia water without procedural noise/reflection layers and reads precomposed original 8.60 map sprites for the city, while perspective retains source-aligned original box scenery. The running game loads precomposed image chunks, with no individual sprite objects, city NPC simulation, tile physics or full-world map objects. Derived geography stays in ignored `assets/map/coasts/`, including the source hash, source bounds and build report.

Your crew departs from **Thais Port**. At the wheel, use **Up/Down** for throttle and **Left/Right** to steer. Sail outside the 20 m harbor circle, fish, then return below 1.5 m/s for two seconds and confirm **Dock & bank**. The circle is shared by your crew; the server owns its position and docking authority. The imported shoreline and docks obstruct ships, ordinary swimming animals, overboard crew, harpoons and deployed nets. The city is scenery, with no NPCs or playable interiors. Existing scripted mythic phases remain under their encounter controllers.

Both views retain the same simple authoritative coastline. P45 displays the actual native map art and upper-floor offsets; perspective retains static 64 m geometry chunks with frustum/distance culling and nearby terrain camera blockers. The chart displays coastline and the port marker. No per-tick shoreline geometry upload or additional rope joints are needed. Current dimensions and costs are recorded in `docs/PERF.md`.

Regression tests include `world-scale.test.mjs`, `coastal-map.test.mjs`, `coastal-render.test.mjs` and the native-coast test files; they use original synthetic fixtures and do not require private assets. The opt-in `verify-coastal-browser.mjs` requires the generated profile and installed Chromium through `NAVAL_BROWSER`. It checks both cameras and walks to the helm, sails out, returns and banks using ordinary inputs in an isolated calm-water fixture. No ship/creature/clock edits are used for that route.


#### Native Tibia map art in P45

The build also exports **sea level z7 and all above-ground floors z0–6**, including stacked walls, roofs, bridges and docked map ships. Underground tiles and city NPC simulation are excluded. It maps converted server item IDs through the pinned 8.60 items.otb, then reads the approved local Tibia.dat/Tibia.spr. Native coordinate patterns, multi-tile pieces, item layers, hangables, stack patterns, displacement and elevation remain. Rendering uses animation phase zero, matching a static editor view. Unmapped sea cells are filled with the local native water ground.

The original sprite RGBA is composed once into private 256 px screen chunks, with a nearest-sampled 1/16 overview for the sea chart and pending-detail fallback. Pure sea chunks are omitted in favour of a tiny repeating native water pattern, including beyond the compiled window. The running P45 client prioritizes visible chunks, two requests at a time, cancels obsolete work and prefetches one neighbouring chunk when the visible working set leaves room under the same 8 MiB decoded-image cache. A full cache can evict stale scenery for that neighbour. Local views look up nearby chunk coordinates directly and reuse their visibility/request plan until viewport chunk boundaries, chart mode or the memory allowance change; camera projection still updates every frame. Unchanged private images support ETag revalidation. Submerged bodies retain their existing depth-dependent opacity; perspective keeps its own water material and shares its textures without a P45 procedural paint pass. It does not parse or simulate the full OTBM. Native images and their manifest remain under ignored assets/map/coasts/thais-native. The private preview serves only declared image names on the same origin; no map source file is served. Re-run just the art export with `npm run fishing:coast:native`. For an existing complete export, `node mods/tibia-pirates/fishing/scripts/build-native-coast.mjs --background-only` refreshes water, overview and manifest while reusing the composed detail PNGs.

`node mods/tibia-pirates/fishing/scripts/bench-map-runtime.mjs [output-directory]` measures client visibility bookkeeping, real server ticks with 15 Hz delta encoding, shoreline query counts and a separate CPU profile. It reads the generated local map without rebuilding it. An optional `FISHING_MAP_BASELINE` directory supplies ignored `native-coast-view-before.mjs` and `coastal-map-before.mjs` source copies for alternating before/after runs and identical trajectory checks. Client timings exclude actual Canvas drawing, image decoding and networking; use the browser verifier for those. Loader statistics expose `plans`, `examined` and `evictions` alongside retained bytes, pending requests and cancellations. Current findings and follow-up priorities are in `docs/PERF.md`.

New exports also contain `atlas.png` and `commands.bin`: every original native sprite appears once, and six-byte chunk-local placements retain the exact draw order. The client warms this bundle and the water/chart images during startup alongside equipment. Nearby chunks are composed locally from original pixels on their first needed frame. Zoomed-out world views cache detailed rasters at or above their projected screen density, with native 256px detail restored when zooming in. The world view never switches to the coarse chart image; if a viewport exceeds the bounded cache, edge chunks are drawn temporarily and released. Moving, zooming or revisiting needs no additional scenery download. The separate chart retains its compact overview. Existing PNG-only exports remain readable until regenerated.

The chunk cache remains capped at 8 MiB. The shared atlas has a separate 8 MiB maximum and placement data a 2 MiB maximum. Its pixels are read once, the decoded source bitmap is released, and new chunks use deterministic pixel-centre sampling directly from those pixels. This avoids browser-dependent nearest-sampling phases and hundreds of intermediate sprite draw calls. At most one uncached edge canvas is live while drawing. Stats report `atlasBytes`, `commandBytes`, `totalImageBytes`, `detailPixels`, `coarse`, `streamed`, `localChunks` and `pngRequests` separately. Eviction releases native canvas backing stores, and disposal releases the atlas pixels. Private resources use exact content-revision URLs with immutable browser caching; the small manifest is revalidated. The preview reads resources asynchronously. The default 3 GiB export disk floor remains; `--background-only` also rebuilds the compact shared bundle without rewriting the original detail PNGs. The originals remain available for independent pixel validation and legacy exports.

Floor offsets and map/item traversal follow the clean surface view in [RME's map drawer](https://github.com/hampusborgos/rme/blob/master/source/map_drawer.cpp); item sprite indexing and binary-alpha decoding reuse TibiaCamp's existing 8.60 renderer. Code is authored here; no RME source is vendored. Pixel, multi-floor, seam, cache-budget and asset-route regressions are in the native-coast test files.

`node mods/tibia-pirates/fishing/scripts/verify-native-coast-browser.mjs` checks detailed P45, stacked buildings, the native overview, exact 1:1 canvas pixels and preserved perspective in a map-only isolated fixture. Runtime clients fetch nearby chunks rather than the entire private export. Private tooling keeps a 3 GiB disk floor by default; FISHING_COAST_MIN_FREE_MIB can lower it to at least 64 only when explicitly authorized for a particular task.

## Full mainland local test

Run `npm run fishing:mainland` and open <http://127.0.0.1:8806/> for the mainland
Fishing prototype, including city views and safe offshore boat jumps. It covers
Rookgaard plus connected Thais/Carlin/Ab'Dendriel/Venore/Kazordoon, including caves on all source floors 0–15.
See [the mainland test guide](../../../docs/MAINLAND_FISHING_TEST.md) for rebuilding,
private asset requirements, cache budgets and validation.
