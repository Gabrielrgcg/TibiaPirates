# Tibia Pirates naval engine

See [Hero standard, aerial combat and marine progression](../../../docs/PIRATES_HERO_STANDARD.md) for the current rules.

The shared naval simulation and renderer power Tibia Pirates PvP and Solo Arcade. Start the unified local game with `npm run pirates:dev`; Node.js 24 and a browser are sufficient. Hosted public matches use scoped tickets and the ten-hero lobby draft. See [the game and integration guide](../README.md).

## Controls

### 3D aiming and water impacts

Cannons and harpoons now launch from their pitched muzzle in world space. Mouse aim selects a visible 3D point; the server chooses elevation and speed automatically. Flight uses constant gravity (9.81 m/s²), without wind, current or air resistance. Ship translation and rotation are compensated at launch; shots do not track moving targets. Lead them yourself. Existing traverse and range limits clamp the aim, with an orange trajectory and reachable-point marker when necessary.

The shared solver chooses an apex above the higher endpoint by `max(0.15 m, distance × arc factor)`: harpoons use 0.03, cannons 0.10, and the tested future mortar profile 0.50. Mortars use that high-arc profile and are playable on heavy ships. Input adds optional, finite `aimZ` (−100 to 100 m); omitted height resolves against the server's deck/water surface. Snapshots carry projectile `z`/`vz` and each aimed weapon's pitch, launch speed and computed trajectory. Client previews do not determine damage or flight.

Collisions include height: overhead shots miss hulls and crew, descending shots meet decks, and piercing rounds retain their existing damage rules. Cannonballs stop at the actual wave surface. Harpoons splash once on entry and continue underwater until a hit, seabed contact or safety expiry. Expiry itself produces no impact.

`src/water-splash.mjs` supplies the shared procedural crown, droplets and foam. `emitWaterSplash(world, point, velocity, team, scale?)` records an authoritative impact; omit scale to derive intensity from pre-impact vertical speed. Explicit scale is bounded to 0.3–3. Canvas and perspective consume the same deterministic geometry. Each splash lasts 1.6 seconds, has at most 24 droplets, and shares the existing 100-effect cap. The perspective buffers add about 1.1 MiB of bounded CPU arrays and corresponding GPU storage; no service, dependency, migration or env key is added.

Open **/web/ballistics.html** on the standalone host for an isolated workshop: aim, fire either weapon, scale the splash, pause, and compare all three camera modes. `node mods/tibia-pirates/naval/scripts/verify-ballistics-browser.mjs` verifies real flight, picking and shader compilation and saves screenshots under ignored `build/test-results/ballistics/browser`. It accepts the existing `PLAYWRIGHT_MODULE` and `BROWSER_EXECUTABLE` overrides.

### Cannon types and breakable objects

Preset boats carry **Piercing Ball Cannons** on port and **Explosive Ball Cannons** on starboard. Custom ships use the models players buy and place in Shipyard: Small and Piercing Ball Cannons each cost 2,500 gold. Piercing shots cross enemy walls, equipment and crew, while ordinary cannon fire leaves decks intact. Broken rudders disable steering, broken sails lose wind force, and damaged equipment can be rebuilt with the repair hammer. There is no cannon selection screen; appearance choices cannot change ammunition. See [damage rules and object consequences](DAMAGE.md).

Open **/web/damage.html** for the isolated damage and fracture workshop, including all 80 prepared model recipes and their editable Aseprite sources. See [asset authoring and provenance](assets/damage/README.md).

| Action | Controls |
|---|---|
| Walk / run | WASD moves your character freely; hold Shift to run; click the deck to walk there; Escape stops the route |
| Interact | Click a deck object to walk there and operate it on arrival, or enter its centered circle and press E; E lets go |
| Cannon | Use a particular cannon first; mouse aims; click fires one round; Click or E starts a hero-modified reload (4.5 s base) at that gun; walking or Escape cancels |
| Harpoon | Use either foredeck launcher; click launches; hold click or the action button to reel a connected ship; X cuts the rope; click or E reloads |
| Wheel | Use the wheel first; ↑/↓ change throttle, ←/→ steer; E lets go |
| Ship fittings | B opens the refit screen and brakes your ship; place a wheel to automatically open paired stern-rudder placement; click the canvas or enter coordinates, T rotates, Enter places, Escape cancels |
| Anchor windlass | Approach a rope or chain windlass and use E; Click / action button drops or raises, X cuts, F replaces a broken anchor using 10 rope or 20 chain supplies; E lets go |
| Sail rigging | Use a particular mast; ↑/↓ change only that sail's opening, ←/→ trim it, Click auto-trims, F or Fold/Open folds or restores it |
| Repairs | Equip the repair hammer before departure, press 3 to select it, aim at the green target within 2.5 m, and left-click once per repair swing |
| Oar | Stand near its inboard handle and hold E to row immediately; release E to stop, or WASD to walk away |
| Skills and jumps | 1 hero skill · 2 equipped marine card · 3 utility · Press Space for an instant 1.2 m jump |
| Hero | O or Choose Hero opens the five-pirate roster; switch on foot at full health. Account identity is preserved separately |
| Camera | C switches third person / P45; Esc opens graphics settings. Mouse movement looks around the centered third-person view; C/click captures the pointer, Escape/menu/chart releases it. Right-drag pans in P45. Scroll adjusts third-person distance or P45 zoom. M opens/closes the chart and returns to the selected view; Follow Player re-centres |

You always join on foot. Crew roles only describe bot jobs: any human can walk to and use any available object. Clicking a deck object plans a physical route, leaves the current station if necessary, and operates the chosen object only after reaching its operating area. WASD, Escape, opening help or refitting cancels that approach. There is no station teleport. WASD releases every station before moving; arrow keys control the wheel and sails. At the lookout it starts the short descent, then held movement continues on deck. The helm never fires cannons. A human can relieve a bot, while another human's occupied object remains exclusive.

The character has a 0.2-metre collision radius. Wheel, chest, cannon, launcher and windlass bases use oriented rectangles; mast bases use small circles. A shared swept collision solver stops at contact and slides along a surface without choosing one movement axis first. Navigation, fitting placement and prediction use the same footprints. Prediction corrections are swept too, so smoothing cannot pull the feet through an object. A newly installed fitting still permits a continuously moving escape from an existing overlap.

The steering wheel uses 65% of its original imported size: about 0.96 × 0.37 × 1.25 metres, compared with the Corsair's 1.45-metre height. Both cameras, refit previews and prepared damage meshes use the scaled recipe. Its collision base scales with it; deck placement and the operating area retain their existing positions. Both nautical import scripts preserve this adaptation, while the original authoring solids remain unchanged.

Each station's operating area is centered on its solid base, including the offset and rotation of launchers and windlasses. Its radius is at least 0.95 metres, extending only when necessary to include a custom fitting's safe standing point. The server and client use this same area and require the same deck level and exclusive ownership. The standing point remains separate for navigation, so an approach never targets the middle of a solid object. Click an object to approach it, or press E nearby. Exactly one reachable E target is highlighted with a small bracket: gold for equipment, mint for repairs, and red when occupied. The prompt identifies its action. Client and server share nearest-target selection with stable ID tie-breaking; current stations and ongoing holds retain priority. Weapon aiming guides, stowed anchors and refit previews follow hull heave. Shadows and wakes stay on the local water surface, following waves while separating from a hull that clears the water.

Crew positions are ship-local. Their world coordinates are transformed by the ship's continuous translation and rotation, so a turning ship carries everyone on deck. Deck blocks have solid sides, including visible risers on the raised quarterdeck. Hull and component placement is modular; movement has no tile snapping. Cannonballs and harpoons use swept intersection against rotated hulls. A harpoon hit attaches a visible rope with server-simulated tension; reeling shortens it and excessive distance breaks it.

Each mast has independent sail opening and trim. A folded sail uses the existing short or tall folded model and produces zero wind force; leaving the mast, auto-trimming or bot takeover preserves that choice. The aft sail has one third of the total area and the main sail two thirds (8 game area units combined). Both start 75% open. Refitting temporarily folds both and restores their individual settings on completion or cancellation; redeployment restores the starting sails.

All planar forces and moments share the same 120 Hz integration. Harpoon tension acts at both real attachments, with equal and opposite forces and a separate moment on each vessel. Anchor loads enter exactly once from the original solver. Each sail samples apparent wind at its own mast, including rotational point velocity. Moments are the signed cross product of the arm from the centre of mass and the force. Rudder control and angular drag contribute to the same angular acceleration, allowing an unattended ship to turn under external forces. The current caravel uses mass 110, local centre (0, 0) and moment of inertia 1,650. The common load helpers accept each body's own mass, centre and inertia for future marine entities; battle wildlife uses the same load and integration helpers.

Snapshots include independent `sails[]` entries (mast ID, local attachment, maximum area, deployment, trim and previous deployment). Legacy `sail` and `sailTrim` are derived summaries only. `toggleSail: true` is a discrete input press, latched across key-up packets and validated against the same occupied, nearby mast; it cannot select a remote sail. Click auto-trims without changing deployment.

Cannons stay empty indefinitely after firing. Starting a reload latches a server-owned action while its operator stays nearby. Brief control-packet gaps, inactive-tab throttling and key release do not cancel it; walking away, leaving, disconnecting or losing the weapon does. A red empty marker, progress bar, animated ramrod and contextual action make the state visible. Wind and sea-current globes beside the clock show actual physics velocity in knots; arrows point toward flow, with north up. Values are sampled at your ship rather than invented for the UI.

Each ship starts with a rope anchor on port and a chain anchor on starboard. Anchors fall under gravity, pay out cable and contact the arena's seeded solid seabed. A grounded anchor restrains translation and turns the ship around its mount through spring/damping forces. Slack cable exerts no tension. Rope stretches and breaks at 700 force; stiffer chain breaks at 1,800. Excess load or cutting loses the anchor and releases its force. Retrieval takes 15 seconds, with a visible cable/body animation and progress; redeployment waits until retrieval finishes. Leaving the windlass leaves the anchor deployed. Anchors add no artificial hull mass or instant stop. Ship sinking removes their state.

The fitting screen installs a wheel and rudder as one linked pair. The wheel goes on the raised quarterdeck; placing it automatically opens the stern-rudder screen. Both become active together after a valid rudder placement, and cancelling an unfinished pair preserves the existing steering. A crew member must release the wheel before replacement. Rope/chain windlasses can be repositioned on clear outer deck edges; deployed anchors must be retrieved first. Placement and rotation preview the real 3D models. The server validates bounds, overlap, fitting ownership and boat speed. Refitting brakes propulsion without stopping combat or granting protection; unfinished refits expire after two minutes. Fittings belong to this match and reset when the ship redeploys.

## Marine card abilities

Nature Call requires an equipped card earned in Fishing. Megalodon, White Whale, Kraken and Leviathan each call their own species; the free random summon pool is retired. Cooldown is 360 seconds with 15 seconds of assistance. All heroes also have a permanent innate skill. See [Hero standard, aerial combat and marine progression](../../../docs/PIRATES_HERO_STANDARD.md) for the current rules.

## Hull collision and ramming

Ships collide against the visible structural hull, including the gunwales and pointed bow. Rendering and physics share the same hull assembly. Compact profiles are derived from the original structural recipe solids; cannons, oars, sails, bowsprits and other fittings do not extend the collision body. Custom hulls keep their empty bays and gaps. Collinear deck/rail runs are merged, and separation clears every overlapping component rather than only one deck cell.

Contacts resolve inside the shared 120 Hz physics integration. Faster translation or rotation adds substeps to limit relative hull travel to 0.2 m, with a 256-step work cap per game tick. The impulse uses each ship's mass, rotational inertia and actual contact point; restitution is 0.15. Positional correction separates resting overlaps without inventing damage. Glancing impacts preserve tangential motion. Broadside contact can turn a hull, and common drift contributes no collision energy.

Damage comes only from **total translational plus rotational kinetic energy lost in that collision impulse**, excluding water drag and position correction. The loss is divided by 20 game-energy units per combined HP, then split equally between the ships. A forward-moving ship that contacts the opponent with its authored pointed bow receives **30% less of its own share**. The opponent keeps its ordinary share. Side, stern and flat custom-hull contacts get no reduction. Both pointed bows can qualify in a head-on ram. The bow check uses the real contact within 0.75 m of the authored tip and an outward normal aligned with the ship's forward direction (dot product at least 0.65).

The server owns the impulse, energy, damage, protection and sinking. Both ships' damage and sink scores are applied before deciding victory; simultaneous third sinks draw. Stationary/separating contacts do not deal damage. Bounded `collision` events expose energy and both damage shares for inspection. Public and guild Ship Wars share this path; Deepwater's existing rule that rival crews cannot interfere with each other's ships remains unchanged.

Run `npm run ship-wars` and open **/web/collision.html** for an isolated visual inspection: choose hulls, bow/broadside/stern/head-on/shared-drift contact and approach speed; release/pause/reset; compare collision outlines, lost energy and both damage shares. Regenerate structural profiles with `node mods/tibia-pirates/naval/scripts/build-hull-profiles.mjs`; its `--check` and the collision tests detect recipe drift. See `scripts/bench-ship-collision.mjs` and [the standalone physics measurements](../../../docs/PERF.md#standalone-ship-wars-hull-collision-2026-10-27).

![Bow-to-broadside collision and measured protection](assets/collision-preview.webp)

## Oars

Each hull has a port and starboard oar wherever its outer rail has a clear handle and standing area. Wooden Boats use the small 3 m model; Caravels, Galleons and custom guild decks use the large 4.125 m model. Custom hulls without safe access omit that station. Handles stay inboard; the blade extends over the water. The use area and small collision footprint share the handle centre. These automatic fittings require no purchase or saved-layout migration.

Hold E while a reachable oar is the interaction target to grip it and row immediately. Release E to stop and free the handle; no separate toggle or mouse click is required. Walking, stale input, incapacitation, disconnect, refitting and sinking stop the drive. The server validates reach, deck, occupancy and input; clients cannot choose force or stroke phase. The two model sizes have equal strength, and existing bots retain their jobs. Ship Wars, Arcade and Deepwater share this system.

Each base oar averages the full natural motor thrust (95 game-force units) over a complete 0.75 Hz stroke. The drive half-cycle uses a positive cosine with a 95π peak, integrated exactly across the tick; recovery contributes no force. Hero rowing bonuses apply. A single oar adds forward force at its real rail attachment and generates a side moment. Two active rowers synchronize, including a late second rower; their combined power is balanced across the real lever arms about the centre of mass, cancelling yaw while preserving the total hero bonuses. Two base rowers therefore average 190 forward force with no rowing torque. Motor thrust and the rowing baseline share one constant.

The animation moves the original three-dimensional solids continuously: a 0.75 Hz cone with a 24° resting downward tilt and 14° stroke cone makes both shaft ends describe opposite circular paths. The middle rail pivot and rowlock stay fixed. Workers receive exact pitch and yaw; the Canvas fallback uses the same recipe transform. Snapshot interpolation supplies phase and effort without a sprite atlas or pose-frame bank. The complete oars and fixed rowlocks remain attached to a sinking hull.

Open **/web/oars.html** for an isolated workshop with hull/size selection, pause, stroke scrub, rotation and zoom. Editable Surface Creator recipes, single-frame `.aseprite` files, original PNG previews, reproducible batch authoring and source provenance are under [`assets/oars`](assets/oars/README.md). No new service, dependency, env key or migration is required. The four moving/resting recipes use the renderer's existing bounded 192-image cache and worker queue.

## Water surface

The ocean uses only `assets/water/noiseTexture.png`. The shared `src/water-config.mjs` preset applies to Harbor preparation previews, Ship Wars and fishing, which inherit the same water renderer. Its three blue shades use 45.8, 16 and 8 metre tiles, with independent color ranges, opacity, rotation, stretch and offsets. The deep shade rotates by 0.278407346410207 radians and stretches by 1.91 × 1.62; the other shades stretch uniformly by 0.96 and 0.86. The first two layers drift slowly in different directions; the finest follows the actual server current. Images, canvases and transformed patterns are cached. Match time controls animation, pause and restart; editor preview camera, clock and current settings do not override gameplay.

Two bilinearly sampled copies of Noise Texture multiply their normalized gray values. The reflection threshold is 0.446 on the product's 0–1 range, with a smoothstep transition from 0.414 to 0.478 (softness 0.032). The fields use 10 and 7 metre scales, independent rotations and opposing velocity vectors; the first field stretches uniformly by 0.39. Their bright regions cross, so reflections continually form, merge and disappear rather than translating as fixed horizontal strips. Reflection sampling has no shared current displacement; the finest blue water layer still follows the authoritative current. Glints use `#e5f4ff` at 53% opacity. No additional reflection passes are enabled.

`src/water-reflections.mjs` samples the shared preset and renders tinted soft masks; zero softness retains the strict `grayA * grayB > threshold` behavior. A worker updates an overscanned mask at 16 Hz, using 0.75 sampling resolution and a 1,056-pixel width cap before overscan. Camera transforms keep it anchored between updates, including while paused. The same bounded CPU path handles browsers without module workers. The runtime reads source pixels only once and recycles mask buffers; sampling transforms are prepared once per update.

### Waves and whirlpool

**Test with real ships:** run `npm run ship-wars:ocean` and open **http://127.0.0.1:8787/**. The **Ocean test scenarios** panel switches between Wooden Boat, Caravel and Galleon; all six sea conditions or automatic weather; and Waves only, Vortex only or Both. Apply uses the normal authoritative match, crew controls and ship renderer. It restores the selected starting conditions without reloading the page; Reset ship repeats the applied scenario. Test transition starts automatic weather at 82 seconds, inside the Wavy → Rough crossfade.

WASD moves your character; click the actual wheel or mast to approach and operate it. Sails start folded, throttle starts at zero and opposing AI is idle so you can inspect the water and handling. The vortex scenarios start 25 m from the eye and use a wider camera view. Collapse the panel for an unobstructed deck. There are no account rewards or persistent purchases. These controls require the explicit `--ocean-sandbox` option, bind only to localhost, reject non-local hosts, and cannot run with account authentication or guild rosters. Normal hosting has no scenario command.

Ship Wars and Deepwater share `src/ocean-effects.mjs`. Waves change surface and ship height; they add **no horizontal velocity or force** to hulls, creatures or floating crew. Wind, ambient currents, propulsion and the vortex still determine horizontal motion. Players keep their existing on-deck movement.

The ocean has six conditions: **Calm, Rippled, Wavy, Rough, Storm and Big waves**. Calm has a flat surface; ripples are small, storms have taller crossing waves, darker water and stronger crest lighting, while Big waves uses long swells up to 2.8 m amplitude plus a secondary .9 m swell. Conditions change on the simulation clock in 90-second stages, with a smooth 15-second crossfade at each boundary. The seed selects the initial gentle condition; seed 860 begins Wavy. Pausing freezes both waves and weather. A sea-state change does not alter the existing wind or ambient current field.

The whirlpool is centred at **510 E, 330 N**, with a **100 m influence radius** and a softened 9 m eye. Its current pulls inward and circulates counterclockwise; both components fade smoothly to zero at the outer boundary and remain finite at the eye. Its dark funnel is 4 m deep. The sea chart marks its area. Existing propulsion, anchor tension, harpoon cables and catch rules still apply; the effect introduces no separate damage or rewards.

`OceanEnvironment` adds the vortex velocity to the seeded fluid field and resolves the current sea state. Snapshots publish `oceanEffects` (including wave components, sea condition and transition progress), total `current`, and `ambientCurrent`. The water renderer uses the latter for ordinary texture drift and applies wave height and vortex deformation separately. The server owns effect settings; client inputs cannot change them. Both mode HUDs show the current condition and any transition.

Hosts and deterministic tests may supply `oceanEffects: { ...OCEAN_EFFECTS, seaState: 'storm' }` for fixed weather, or `seaState: 'auto'` for the cycle. The same option works in `ShipWarsMatch`, `FishingExpedition` and `FishingCompetition`. Custom wave components without a `seaState` remain available for isolated scenarios; `{ waves: [], vortex: null }` disables both effects. These are server settings, not player commands.

All three blue texture layers, the reflection mask and swell lighting are composited into one bounded source before deformation. Lighting uses combined wave slopes and sparse noise-masked foam, cached at 12 Hz in at most 128 × 96 pixels. A GPU mesh samples the source in two overlapping flow phases, so the entire surface stretches and spirals without a visible animation reset. Browsers without WebGL use a coarser Canvas mesh. Source textures are capped at 1,056 × 768 pixels and GPU output at 1,600 × 1,000; reflections keep their existing worker and 16 Hz updates. Camera movement does not advance the ocean, and a paused simulation freezes its deformation.

Open **/web/ocean.html** on the standalone host (`npm run ship-wars`) to compare waves, vortex and combined water. Select any sea condition or Changing weather, pause/resume, and reset the unpowered hull to inspect height and drift separately. This local sandbox runs its own simulation and does not change a hosted match. It starts paused when the browser requests reduced motion. The existing Harbor preparation preview remains calm.

## Performance checks

For repeatable local performance checks, run `node --expose-gc mods/tibia-pirates/naval/scripts/bench-performance.mjs` from the repository root. It covers calm water, three ships and fifteen crew in the vortex, storm waves, 120 projectiles with hull contact/breaches, and a five-ship fleet. `node --expose-gc mods/tibia-pirates/fishing/scripts/bench-fleet.mjs` measures actual three-crew fishing. Simulation, snapshot and JSON costs are reported separately where applicable.

`node mods/tibia-pirates/naval/scripts/bench-performance-browser.mjs` measures the real shared renderer and HTTP/SSE transport in an isolated localhost harness. `verify-performance-browser.mjs` checks material parity, all cameras, sinking, mobile sizing and real ocean-context loss. Use an existing Playwright installation, optionally selected by `PLAYWRIGHT_MODULE` and `BROWSER_EXECUTABLE`. Run heavy checks sequentially. Reports and the limits of these measurements are in [the performance notes](../../../docs/PERF.md#naval-vortex-and-fleet-performance-2026-11-04).

## Module boundary

The simulation is exported from `src/simulation.mjs`; rendering/client entry is `src/index.mjs`. The approved-match gateway is `../gateway/server.mjs`. TFS owns reservations and the PvP draft; services receive scoped naval tickets. There is no account-token relay or guild construction flow. See [the current host contract](../README.md#module-and-authority-boundaries).

## Reused TibiaCraft implementation

Source: TibiaCraft commit **e6e4e7001ed186d4346901b09e3819b765f55280**.

- `surface-renderer.ts` was imported with TypeScript annotations removed. It analytically resolves overlapping 3D cubes and ellipsoids per pixel. Rotation uses the exact current angle rather than an atlas frame.
- `fluid-physics.ts` supplies the seeded environment and exact quadratic damping. The mode's ship integration adapts TibiaCraft's 120 Hz water-relative damping and sail impulse, with its own combat tuning and no voxel-world dependency.
- The caravel assembly adapts `createHullShowcase` and retains independently rotatable hull modules and fittings. The 31 geometry recipes are Gabriel's original LigAse Surface Creator work. The four anchor/rudder recipes and `ship-anchors.ts` came from the newer, uncommitted TibiaCraft working tree on 2026-10-22; the source project was only read. Their exact file hashes are recorded separately under `hardware` in provenance.
- `ship-anchors.mjs` preserves TibiaCraft's solver after removing TypeScript annotations and redirecting its ship-helper import to the small `anchor-ship-adapter.mjs`. It retains falling, seabed contact, tension-only rope/chain springs, load breakage and 15-second retrieval. The arena adapter supplies moving part positions, ship mass/velocity and deterministic bottom collision without importing the voxel game.
- Naval heroes use the five original skinned GLBs in `assets/pirates/` and locally bundled Three.js r180. No sprite sheets or remote runtime fetches are used.
- Conservative all-angle image bounds replace only the empty model margins; primitive geometry, colors, camera, and lighting are preserved.

`vendor/tibiacraft/provenance.json` records SHA-256 hashes of each imported source. `vendor/tibiacraft/LICENSE` preserves the original MIT notice. Reimport deliberately with:

```powershell
node mods/tibia-pirates/naval/scripts/import-tibiacraft.mjs C:\path\to\TibiaCraft
node mods/tibia-pirates/naval/scripts/import-hardware.mjs C:\path\to\TibiaCraft
```

The standalone host retains its existing classic asset endpoint for embedding compatibility. Naval hero rendering does not request those files. Custom hosts serve this module's `assets/pirates/` and `vendor/three/` paths alongside its source modules.

## Validate

```powershell
npm run test:naval
```

Tests cover real HTTP/SSE sessions, full crews, free character movement and moving-deck transforms, proximity and exclusive object control, rejected remote firing, helm separation, brief interaction presses between ticks, swept shells, sinking/scoring, AI timeout, exact fluid damping, all 31 model bounds, and rotation between sprite-atlas directions. Hardware regressions cover atomic steering pairs, cancelled drafts, remote/overlapping placements, actual anchor force/torque, reduced ship drift, rope-vs-chain breakage, cutting, supply-cost replacement and full retrieval timing.

### Responsiveness checks

The deck camera starts at natural 1× and scrolls between 0.6× and 1.2× zoom-out (render scale 1/0.6 down to 1/1.2). Station multipliers apply afterward and preserve that wheel setting when entering or leaving. M remains the separate full-arena chart; Follow Player restores the 1× default. Camera following and zoom use independent, faster easing (about 170 and 190 ms respectively to settle 95%).

Local walking and click routes are predicted immediately using the server's walking speed, diagonal normalization, fitting collisions and path planner. Snapshots acknowledge the last consumed input sequence and how long it has been applied, so the client replays only newer movement and eases small position corrections. Death, respawn, knockback, refitting, station restrictions and teleports take precedence; prediction stops after a 250 ms state-stream gap. The server continues to determine every position, collision, hit and overboard death. Custom transports can report `renderer.inputSent(sequence, sentAt, input)` for exact reconciliation; older hosts without acknowledgements use a bounded one-tick fallback.

Ships, remote crew, water and cannonballs use a shared monotonic render clock, buffered by 33–150 ms according to measured snapshot cadence and arrival jitter. Cannonball positions and flight age interpolate together, including birth and removal. Routine HUD updates run at 10 Hz, with critical changes scheduled for the next frame. Text changes only when needed and portraits redraw on appearance changes.

Naval, Arcade and Fishing share render-independent, single-flight HTTP input scheduling and bounded SSE snapshot writers. Hosted PvP/competitions negotiate the same lossless deltas as standalone hosts. A silent stream becomes stale after 250 ms and reconnects after the 1,000 ms inactivity deadline. See [the networking implementation and validation report](../../../docs/PIRATES_NETWORK_RESPONSIVENESS.md).

The render loop uses animation callbacks with a visible-page timer fallback after about 19 ms. The fallback schedules against the last frame start, accounting for drawing time, rather than adding a full delay after drawing. This keeps held keyboard input from leaving an embedded preview waiting for the next animation callback. Only actual key transitions change prediction; operating-system key repeats do not repeat movement work. Hidden pages skip drawing, and leaving cancels both schedules.

The HTTP host accumulates monotonic elapsed time into fixed 30 Hz physics steps. A late operating-system timer can run the required catch-up steps instead of slowing the match clock, movement and reloads. Each callback broadcasts only the latest resulting snapshot. Idle matches discard elapsed time, new watches reset the clock, and catch-up after process suspension is bounded to 250 ms.

Fixed screen lighting is rasterized once per resize and reused, rather than calculating full-screen gradients on every frame. The existing model worker, arbitrary-angle geometry and three current-driven water layers remain in use.

The ocean's three layers blend into one reusable half-resolution buffer, then scale to the view. This reduces water blending to a quarter of the pixels while keeping the ships, characters and controls at normal resolution. The reduced buffer uses the same world scale, interpolated time and authoritative current. Tinted textures use ImageBitmap when available; bitmaps are released on disposal. Offscreen hull assemblies skip deck drawing, and prediction reuses a navigation graph across snapshots until the fitting revision changes. Input transitions send immediately; if a request is already in flight, the latest intent follows its response without waiting for the next interval.

Exact-angle model rasterization runs in a module worker. The canvas keeps drawing the last completed image for each fitting while a new angle is being rendered, with one batch in flight and only the latest queued angle per component. Ship and crew positions continue updating independently. Offscreen models skip rasterization, the ocean chart uses vessel silhouettes, and a 192-image cache recycles canvases. Hosts should allow same-origin module workers (`worker-src 'self'`); unavailable, failed or unresponsive startup workers fall back to synchronous rendering. `ShipWarsRenderer` also accepts `useWorker: false` for hosts that need that fallback explicitly.

HTTP commands time out after three seconds, so a stalled request cannot indefinitely block subsequent movement inputs. Leaving cancels pending requests and terminates the renderer worker. A new fitting overlapping a crew member allows continuous movement out of the overlap; existing walking routes replan when the ship's hardware revision changes. The tests include these cases, slow/failing workers, pixel equality with the original rasterizer, offscreen culling and bounded canvas allocation.

Run the repeatable CPU benchmark from this directory with `npm run benchmark`, or from the repository root:

```powershell
node mods/tibia-pirates/naval/scripts/benchmark.mjs --worker
```

It runs the actual renderer and module worker over 180 simulated frames with canvas drawing stubbed out. It reports main-thread render CPU time, simulation/snapshot time, raster count and canvas allocations. It measures neither browser FPS nor GPU drawing cost. On the review machine, main-thread rendering averaged about 2.3 ms with the worker, compared with 22.5 ms before the responsiveness changes; canvas allocations fell from about 9,000 to 194. Omit `--worker` to measure the synchronous fallback.

All deck levels are drawn in a foundation pass before hull modules, sails, fittings and crew. Hull walls, bow/stern sections and corners use a separate background layer behind all fittings, crew and surfaced tentacles. Sorting remains height-first within the deck foundation, then planar depth within each level. Raised decks no longer share the object sort and cannot overwrite a sail or fitting because of its anchor's screen depth. `mods/tibia-pirates/naval/test/deck-render-order.test.mjs` checks five headings.



## Pirate heroes

Lantern Sea, Arcade, Ship Wars and Fishing share the standard Adventurer, imported from the saved Blond warrior / symmetric legs / rigged copy. Its four colors match TibiaWeb. Pirate appearances are hidden until earned; future unlock adventures are separate work. See [standard player and local import](../../../docs/PIRATES_HERO_STANDARD.md). Open **Choose Hero** (O in Ship Wars) to compare their rigged models and traits. Every hero can operate every station. Selection is session-bound and accepted only when alive, on foot, at full health and free of a Kraken grab. It never accepts submitted health, speed or other stats. Hero choice survives death/respawn, team changes and ship/voyage resets.

| Hero | HP | Move speed | Cannon reload | Specialty and trade-off |
|---|---:|---:|---:|---|
| Adventurer (free standard) | 100 | 100% | 4.50 s | Shared balanced starter, four outfit colors |
| Cutthroat (unlock required) | 140 | 80% | 3.60 s | Heavy hands: 30% stronger rowing, 35% less blast push; slowest pirate |
| Corsair | 100 | 100% | 4.50 s | Sea legs: 15% less blast push with normal station work and movement |
| Buccaneer | 90 | 110% | 3.15 s | Quick hands: shortest cannon/harpoon reloads; less health and rowing strength |
| Marauder | 85 | 125% | 4.95 s | Light-footed: fastest runner; 10% longer reloads and vulnerable to blast push |
| Quartermaster | 95 | 105% | 4.50 s | Expert repairs: 50% faster hull/fitting/deck repairs; light frame and weaker rowing |

Percentages are relative to the normal naval baseline (walk 2.65 m/s, run 4.2 m/s, cannon reload 4.5 s, harpoon reload 3 s). Repair speed changes throughput, keeping supplies per HP unchanged. Explosive damage, weapon damage, collision radius and ship physics remain independent of hero choice; blast push and oar effort use the server catalogue. Movement prediction uses that same catalogue. These are our balance values, not the original Tibia monster stats.

The five textured models from **Surface Creator → Models → TibiaPirates** map directly to the existing hero IDs. Quartermaster is the skeleton pirate. The current source pack is `tibia-pirates-textured-models-2026-11-03`. Its saved scenes match the installed model library (which adds default `flipX: false` fields). The painted surfaces include confirmed sprite texels, so the generated runtime GLBs stay in gitignored `assets/client/860/naval-pirates/`, in accordance with the repository artwork rules. No painted source JSON, atlas, Aseprite file or textured GLB enters git. The five exact model URLs are served from this local directory by Ship Wars, Fishing and Harbor; unrelated local art and provenance files are not exposed through this route. A missing local import fails instead of displaying the old artwork.

`assets/pirates/runtime-provenance.json` records source-model, animation-source and exported GLB hashes, bone/part counts, atlas dimensions and saved reference pivots without containing texture pixels. The earlier unpainted GLBs and their original provenance remain authoring animation seeds and offline test fixtures. Reimport locally with:

```powershell
node mods/tibia-pirates/naval/scripts/import-surface-pirates.mjs <TibiaPirates-pack-directory> <animation-GLB-pack-directory>
```

Use `pirates-symmetric-outfits-p45-2026-11-03` as the animation pack. The converter preserves the saved primitive volumes, lofts, bone pivots/orientations and hand/head attachments; transfers the existing motion deltas to the saved rig; removes horizontal root motion; and embeds nearest-neighbor PNG paint maps. Confirmed painted texels retain their unlit colors; unknown surfaces retain their original material and normal lighting. The embedded images decode directly from GLB bytes without requiring broader browser CSP permissions. The conversion uses only the bundled Three runtime and Node built-ins.

The shared painter evaluates the actual 24-bone GLBs at runtime, with an independent cloned skeleton and animation mixer for every local player, remote player and bot. Indexed geometry, materials and paint maps are shared by hero; consolidating primitives preserves skin weights while reducing each pirate to one skinned draw. Walk and Run follow the existing movement/running flags and hero speed multiplier. Stopping restores the saved model's exact neutral bind pose. The saved sword directions are preserved; the earlier unpainted Quartermaster correction does not run on painted models. Weapons remain bound to the saved hand bones and hats to the head. Jump plays once for an explicit authoritative jump signal from the Space control. Carries, throws, blast lift and overboard states do not invent a jump.

Scale is fixed: 20 native pixels/model metre divided by the naval renderer's 32 native pixels/world metre gives **0.625 world units/model metre**. The reference foot plane anchors to the existing actor world height, including raised decks and ship heave. An explicit jump with externally supplied height removes the animation's hip translation; otherwise the supplied vertical curve remains. No pose/facing fitting or new gameplay displacement occurs.

P45 rasters use the exact existing oblique projection, a constant 128x128 padded canvas with its foot anchor at (80, 80) and 12 Hz pose sampling. A flood-filled exterior mask adds one native pixel of black outline without modifying interior colors or enclosed holes. Compositing uses nearest-neighbor sampling. Fishing's optional perspective path crops a copy of the active camera to render the same rig at native density, then composites the outlined color and the GLB's per-pixel depth through its crew planes. This preserves occlusion against decks, equipment and other actors instead of flattening the whole body to its foot depth. The scene camera, projection, controls and authority are unchanged.

Reference rasters are reused; offscreen and hidden appearances skip GPU work. Hero changes, respawn, removed actors, watch resets and mode exit release independent rigs; exit also releases shared geometry/materials, render targets, textures and the private GL context. No service, map slot, server memory allocation, environment key, DB migration or reward flow is added.

Run `npm run pirates:heroes` for the five-hero moving deck fixture, or start the normal local Ship Wars service and open `/web/hero-review.html`. It uses the actual naval renderer and movement physics with isolated in-memory state. Reference, Walk, Run, one-shot Jump, reverse facing and pause controls are review-only; they do not add gameplay inputs.

C switches third person / P45; Esc opens graphics settings in both normal Ship Wars and the hero review. Ship Wars uses the shared naval camera controller and Fishing's existing perspective scene renderer. Perspective movement follows camera yaw while wheel/sail station controls keep their existing meanings; click-to-walk and equipment picking use camera rays. Switching cameras clears held movement and walking routes. Third person keeps the textured model visible and permits physical objects to cover it. The sea chart and fitting editor use P45, and graphics failure returns to P45. The classic minimap remains live. Models, pixels, collisions and server authority are unchanged. The standalone service serves the shared module graph locally and redirects Ship Wars module aliases to canonical URLs so Three loads once.

Hero definitions are in `src/heroes.mjs`; authoritative selection/health/work modifiers and prediction are covered by `test/heroes.test.mjs`, with HTTP lifecycle coverage in Fishing. Run `npm run test:naval` and `npm run test:fishing`.

`test/surface-pirates.test.mjs` always tests the converter and painted runtime with synthetic texels. To also verify the locally imported five models, set `TW_PIRATE_MODELS=1` when running the naval tests. That opt-in check validates saved neutral pivots, independent animation and all 12 Hz clip samples in eight facings; it requires the local import and skips cleanly on machines without the artwork.

## Standard ghost-ship opponents

AI-only opposing crews use Captain Veyr (helm), Rask (port gunner), Brakka (starboard gunner), Nix (rigger) and Sile (engineer). A human joining a fleet restores its normal pirate helpers; leaving its last human restores the ghost crew. Existing role statistics, stations, bot behavior and respawning remain in use. These are server-assigned enemies, not selectable player heroes. Fishing allies are unchanged.

Veyr is 1.2 times, Rask 1.6 times and Brakka 2 times the approved standing Corsair reference height; Nix and Sile keep their previous proportions. Geometry, rig pivots, bind transforms and motion translations scale together. Cannon hit volumes and P45 foot circles/health bars follow the height ratios. Ship Wars pads its native raster to 192x192 at foot (96,96) so Brakka's claws and Jump fit; model pixel density remains 20 pixels/metre. The shared perspective compositor uses the painter's raster for color and true depth. Other modes retain their default padding.

Original GLBs, scaled editable Surface Creator scenes, exact art prompts and measured SHA-256 provenance live in [assets/ghost-crew](assets/ghost-crew/README.md). Each enemy uses one skinned draw with shared color/emissive atlases and independent actor bones. Five additional GLBs total about 6.8 MiB transfer; decoded atlases add about 2.5 MiB plus geometry and per-actor rigs. No added service, map slot, migration or environment key.

`test/ghost-crew.test.mjs` covers ownership changes, protected hero selection, lifecycle, heights, rig independence, frame bounds and elevated projectile hits. The opt-in browser check uses a local Chromium executable via `NAVAL_BROWSER` and `node mods/tibia-pirates/naval/scripts/verify-ghost-crew-browser.mjs`; it closes its own loopback server/browser and saves screenshots under ignored `build/ghost-enemy-review`.

## Ragdolls and predator feeding

Deaths, overboard bodies and Kraken carries/throws use constrained joint dynamics on the existing skinned rigs. Bone offsets and attachments retain their lengths; damped angular motion, gravity, impact inertia and joint limits move the limbs. Existing authoritative body trajectories, collision/skip logic and six-second respawn remain in control. Alive characters resume their supplied animations and exact bind pose after recovery. Pixel density, nearest sampling and exterior black outlines are retained. The enlarged ghost-crew padding accommodates rotating bodies without rescaling them.

Nearby unclaimed sharks and orcas rush toward dead bodies in the water at their existing burst speed. A bite requires the actual jaw to reach the body at the surface. One predator takes ownership, opens/closes its jaw and carries the body from its mouth while swimming away; the body fades into consumption over 2.4 seconds. Predator death/capture, voyage completion and player respawn release ownership. Living crew, animals already caught on cables and passive wildlife are not feeding targets. Consuming a corpse adds no damage, reward, career penalty or respawn delay.

Bites emit bounded blood clouds that drift with the server's local current, stretch with current strength, spread and fade over twelve seconds. Both P45 and perspective use the same state; the perspective cloud uses a bounded transparent mesh with true world depth. Clouds render on the water beneath ships. At most 24 clouds and one carrier per body exist. Body/jaw outcomes are server-owned; clients simulate only joint poses.

The shared code also runs in Deepwater expeditions and competitions, including the original and linked Kraken carry/throw controllers. `test/crew-aftermath.test.mjs` and `test/hero-ragdoll.test.mjs` run through the existing root test glob. Use `NAVAL_BROWSER=<installed Chromium executable> node mods/tibia-pirates/naval/scripts/verify-crew-aftermath-browser.mjs` for isolated normal entry, real Kraken carry/flight, deck death, predator bite/carry, blood drift and respawn screenshots. The browser check also samples all five player and five ghost rigs tumbling in eight facings. `scripts/bench-crew-aftermath.mjs` measures the isolated server tick and snapshot/RSS cost without a service or database.

## Mortars, breaches and counter-harpoons

New Caravel and Galleon presets include one free Heavy Mortar at ship-local (-1, -0.9). Wooden Boats cannot equip it; old saved layouts remain valid without it. Guild/custom vessels can place one included mortar on a supported, reachable deck location. Its editable Surface Creator source and reproducible textured GLB bake are documented in [assets/mortar](assets/mortar/README.md).

The server chooses direction, speed and elevation from the actual muzzle and cursor, inheriting the mount velocity once. Mortars use gravity 9.81 m/s², arc factor 0.50, 70 m range and full traverse. Base reload is 12 seconds, with the existing hero modifier. Direct hull damage is 180; the 5 m blast uses 3D distance for components and crew, preserving existing friendly crew blast damage. Water impacts use the shared scalable splash.

A mortar opens floor columns whose centers are within 1.25 m horizontally and inside its blast volume. Water is visible below the missing floor, with an initial upward plume and bounded intermittent leakage. Walking and knockback can drop unsupported crew overboard. Paths avoid openings, projectiles pass through, and equipment without supporting deck stops operating. A floor column includes the lower floor beneath a raised quarterdeck. The ship's outer collision hull and saved blueprint remain unchanged.

Flooding costs 2 hull HP per open tile per second, capped at 12 HP/s per ship. Approach an individual hole from an intact edge and hold E to seal it, using 3 base seconds and 10 supplies per tile. Progress persists across interruptions. Unsupported equipment becomes repairable after its supporting floor is restored. Respawning ships restore their saved deck and equipment.

An enemy harpoon lodged on a reachable deck surface exposes an extraction marker. Hold E nearby for five uninterrupted seconds to cut that rope. Releasing E, moving, taking damage, stale input, death or losing reach resets progress. One defender works each line at a time. Destroying the attachment's floor also releases it; unrelated hull attachments retain their original behavior.

Battle oceans contain 12 seeded non-mythic creatures, at most three territorial predators. Passive wildlife flees approaching ships; predators telegraph attacks against either fleet. Cannon, mortar and harpoon hits include height. Battle harpoons damage wildlife without fishing capture, cargo or rewards. Fishing retains its normal capture system and boss encounters.

The HUD keeps health, match state, minimap and the current action/progress visible. Details opens crew and telemetry panels; ? retains the full controls guide. WASD cancels stations, actions and queued approaches. Arrow keys operate the wheel and sails. Movement closes refitting while retaining the unfinished local draft; death and Kraken incapacitation retain their existing rules.

Inputs add validated boolean `useHeld`. Snapshots add `mortars[]`, `deckHoles[]`, `deckRevision`, battle `creatures[]` and authoritative extraction progress. No service, env key, migration or runtime dependency is added.

Run `node mods/tibia-pirates/naval/scripts/verify-naval-gameplay-browser.mjs` for isolated real-HTTP controls/extraction/fire checks and screenshots in all cameras. It accepts the same `PLAYWRIGHT_MODULE` and `BROWSER_EXECUTABLE` overrides as the ballistics verifier. Logs and screenshots go under ignored `build/test-results/naval-gameplay`.


### Interactive aftermath review


Run `node mods/tibia-pirates/naval/scripts/preview-crew-aftermath.mjs` for a normal Ship Wars URL and a private Kraken URL with three nearby free sharks. The latter uses existing encounter-review controls and in-memory careers. Both bind to loopback; production spawn locations and career storage are unchanged.

## Shared camera and graphics settings

Press **Esc** for the pause menu: quality, vertical FOV, sensitivity, inverted look, automatic creature cameras and optional adaptive resolution. **C** switches between third person and P45. Gameplay distances and server rules remain unchanged. See [the shared 3D contract](../../../docs/NAVAL_3D.md) for controls, rendering budgets, lossless snapshot deltas, browser verification and the approval-gated fog-of-war proposal.

Nature Call server cost smoke check (Node 24, 150 ticks / 5 seconds, ten simultaneous shark packs): 42 total animals, tick p50 1.82 ms / p99 10.67 ms, process RSS 69.95 MiB and full snapshot 39,589 bytes. Ambient-only sample: 12 animals, p50 1.34 ms / p99 13.71 ms, RSS 68.86 MiB and snapshot 25,086 bytes. These sequential short samples share JIT warm-up and do not establish a capacity guarantee. No new service memory reservation is needed.

## Articulated summons and strong-hit ragdolls

Nature Call uses the same articulated marine runtime as Deepwater. Kraken consists of its mantle and eight independently moving 28-bone arms; the rigid tentacle model is removed from gameplay registration. Tentacles can grip enemy ships/crew, and enemy shots can hit the actual chains. Friendly shots pass through allied summons. Leviathan swims with eleven body stations following its head, dives, telegraphs a landing, breaches and descends onto the enemy. Its Nature Call landing retains the existing species hull-damage budget; body contact applies strong knockback once per enemy player per attack. The original 15-second assistance and 360-second cooldown remain.

All strong naval knockbacks use the shared server handler. Above 8 m/s, living crew go limp using their real skeletal rig, release equipment and stop actions; recovery waits at least 0.6 seconds and settles below 2 m/s / 0.2 m lift. The base strong impulse is 22 m/s, shared with cannon blasts. Existing death, overboard and respawn rules remain.

`node mods/tibia-pirates/naval/scripts/preview-nature-call.mjs` opens an isolated local review; choose a hero. Operator stdin accepts JSON commands: `{"action":"prepare","form":"kraken"}` readies R; `{"action":"summon","form":"leviathan"}` freezes a real four-second simulation sample; `{"action":"stage","stage":"airborne"}` (also warning/descent/impact), `{"action":"knockdown"}`, `{"action":"pause","paused":false}` and `{"action":"quit"}`. These staging commands are unavailable to HTTP/game clients. `SHIP_WARS_PORT` optionally selects a loopback port.

### Naval polish controls

C switches between third person and P45. First person and on-screen camera buttons are removed. Esc opens the pause menu, including graphics and camera preferences. Ragdolls force third person until respawn/recovery; ship objects can occlude players without pushing the camera. Ship Wars hides interaction/action panels and keeps wind/current arrows visible at the top. Its harpoons tether fish, rocks and coral with Space to reel and X to cut, without capture or rewards; fixed-solid impacts deal +200% damage (3x). Fishing uses Q for cable pay-out, freeing C for the shared camera shortcut.

## Automatic seabed connections

Rocks and corals now generate a rough stone base down to the shared seabed in both P45 and third person. Each base uses 24 static triangles, with repeatable angular variation from the map seed and placement ID. The shoal workshop's **Rock base width** slider adjusts the widening and exports it with the map. Icebergs keep floating. See [the foundation rendering contract](../../../docs/PIRATES_TERRAIN_FOUNDATIONS.md) for geometry, costs and verification.

## Ship construction

Campaign ships grow to **29 × 11 m** with raised decks or a playable upper weather deck over a hollow cannon deck. Native Surface Creator hulls, folded lateen variants, larger triangular/square rigs and the enlarged rudder are registered alongside original art. Growth starts at 100 campaign gold per additional m² and doubles every 25 m², including upper floors; final-area pricing is independent of upgrade order. Larger rigs increase propulsion and require a suitable hull. See [construction, controls, sources and validation](../../../docs/SHIP_CONSTRUCTION.md).

### Arcade sea progression

The six seas now progress from ice-free sheltered shoals through coral gardens, rock channels, an icebound approach, the storm coast and a mixed final passage. Seeded formations join existing rocks/corals into mounds, chains, crescents and ridges. Standard maps use 8-44 pieces; every difficulty caps at 50 pieces and eight moving floes. Most icebound scenery is fixed plate/path terrain. Generation reserves a wide sailing route, turning room and the boss arena; optional small-ship shortcuts are checked at load time. Weather, water/sky palette and checkpoint wording follow the act, so the first sea stays gentle. The workshop previews profiles and preserves fixed ice on export. See [the Arcade generation and weather contract](../../../docs/GHOST_BOUNTIES.md#difficulty-and-prize-logic).

## Shared mainland map

Naval PvP and its training path support the same streamed mainland as Fishing.
The local launcher selects an installed export automatically; hosted services
require `TW_PIRATES_MAINLAND=on`. See [the shared mainland guide](../../../docs/MAINLAND_MAP.md).
