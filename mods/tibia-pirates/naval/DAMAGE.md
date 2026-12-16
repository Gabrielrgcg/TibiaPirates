# Ship damage and cannon types

Every cannon fires **explosive balls** or **piercing balls**, determined by its placed model. Preset boats have piercing cannons on the port side and explosive cannons on starboard, with no ammunition selection screen. Custom ships use the cannon models their guild purchases and places in Shipyard. Both the Small Cannon and Piercing Ball Cannon cost 2,500 gold; neither is included for free. Existing saved explosive models retain their ammunition type. The Piercing Ball Cannon has a longer iron barrel, reinforced muzzle and brass identification band. Appearances cannot change or conceal a cannon's ammunition type. Battle and redeployment preserve the frozen loadout.

## Shot rules

All shots use the shared 3D gravity solver; launch speed and elevation vary with cursor distance and height, including mount velocity at firing. Reload takes 4.5 seconds. A swept 0.08 m radius crosses every enemy damage footprint, hitting each component and crew member once per shot. It does not slow, ricochet or explode. Intact floors stop descending shots. Height is included for hulls, equipment and crew: shots overhead miss. Broken floor columns allow passage. Moving ships and their rotation participate in the physics substeps; crew intersections include their movement between samples.

Each crossed component takes 90 HP. Crossing an intact hull wall also removes 90 overall hull HP, at most once per ship per shot. Multiple enemy ships can be pierced. Passing through an already destroyed gap causes no additional hull damage. An enemy player takes 85 HP, lift 0.8 and the full existing 22-unit impulse in the ball's direction, with existing impulse limits. Their station releases. They may survive at 15 HP or die when knocked overboard. Allies are ignored by piercing shots.

Explosive cannons keep their first-hit detonation, direct hull damage, and friendly crew blast damage. Enemy components inside the 3.6 m blast radius take up to 90 damage with linear distance falloff. Neither cannon damages the deck. Wood emits splinters, metal chips/sparks, and cloth/rope fibers. Piercing hits emit entry and exit particles without a blast.

## Object consequences

| Object | HP | Broken behavior |
|---|---:|---|
| Rudder | 180 | Helm arrow-key steering stops. Physical turning from oars, anchors and harpoons remains. |
| Wheel | 180 | Operator releases; helm controls stop and throttle returns to zero. |
| Sail | 90 | That sail contributes no propulsion, resistance or turning force. |
| Mast | 270 | Attached sails and rigging break. |
| Rigging controls | 90 | Associated sail collapses and cannot be opened or trimmed. |
| Lookout support | 270 | Upper assembly falls; station and camera bonus end. |
| Lookout platform | 180 | Lookout releases and loses its camera bonus. |
| Lookout ladder | 90 | New climbing stops; an existing lookout can descend. |
| Cannon | 180 | Cannot aim, fire or reload; operator releases. |
| Harpoon launcher | 180 | Cannot fire, reload or reel; tether detaches. |
| Harpoon cable | 90 | Pull ends immediately; reload replaces the line. |
| Oar | 90 | This side supplies no rowing force. |
| Rowlock | 180 | Attached oar breaks. |
| Anchor cable | 90 | Connection and restraining force end. |
| Anchor body / mount | 180 | Anchor is lost. |
| Windlass | 180 | Cannot operate or retrieve; an existing anchor continues holding. Emergency cutting remains. |
| Hull wall / bow / stern | 270 | Visible section breaks. The walkable deck and underlying ship collision remain. |
| Decoration | 90 | Breaks visually and loses detached collision; no invented economy or weapon effects. |

Only actual support relationships cascade. Losing a wall does not destroy a nearby deck-mounted cannon. A fallen lookout lands on the deck at the nest's planar position, without extra fall damage; an unsupported position uses existing overboard handling. Detached fragments never damage players or block navigation. Ship mass, buoyancy, and the existing hull-health sinking condition remain unchanged. Fishing receives intact shared rendering, not this combat system.

## Repairing

Select the repair hammer with 3, aim at damaged parts or wreckage within 2.5 m, then left-click for one 0.65-second swing. Selection and holding the mouse do not repeat repairs. The working volume extends 1.1 m to either side and remains bounded to the current floor. Contacted parts show their intact models in translucent green in P45 and third person, including broken objects. The server validates this same volume, supplies and crew claims. Switching tools, lost reach, incapacitation or stale input stops work; partial progress persists. Restore a broken supporting parent or supporting deck tile before its children become repairable. Hull HP is repaired at reachable hull sections. E remains for stations and embedded harpoon extraction.

Components rebuild at 30 HP/s and cost one supply per nine HP: a full 90/180/270 HP rebuild takes 3/6/9 seconds of active swing time and costs 10/20/30 supplies. Progress survives interruption. A destroyed part works only after full rebuilding with working supports. Rebuilding a parent does not heal its children. Severed cables use anchor replacement or harpoon reloading. Hull repairs retain 8 HP/s, one supply per two HP, and the existing regeneration of 1.2 supplies/s up to 100.

When a supporting parent finishes, aim at a newly available child and click to begin its repair. A lost stowed anchor can also be replaced through the existing anchor action. Losing its mounting destroys the attached windlass.

Repair chests are removed. Supplies remain a ship resource; no physical station or emergency chest rebuild is required. Legacy layouts discard retired chest fittings when loaded or validated. Refitting preserves component damage. Redeployment restores the entire frozen vessel.

## Local workshop and validation

Run `npm run ship-wars`, then open `/web/damage.html`. Select a standard or custom hull, fire either shot, inspect 2D regions, destroy a component, rebuild it, pause, rotate and zoom. The library inspects every prepared model and links its editable Surface Creator recipe and Aseprite document. Workshop state is local and cannot modify hosted matches.

Run `npm run test:naval`, `npm run test:pirates`, `npm run test:fishing`, lobby checks and `bash scripts/test-all`. New suites are included in the full gate. `node --expose-gc mods/tibia-pirates/naval/scripts/bench-component-damage.mjs 180` compares matched simulation cases. `verify-damage-browser.mjs` accepts `PLAYWRIGHT_MODULE`, `BROWSER_EXECUTABLE`, `SHIP_DAMAGE_BASE` and optional `HARBOR_DAMAGE_PREVIEW`; it checks workshop controls, real player walking/operating/reloading/firing, screenshots and render cost.

Particle pools are capped at 128 small particles (1.2 s) and 16 prepared fragments (4 s). Geometry and image caches are bounded. Persistent health, destruction and rebuild state come from snapshots, so an expired visual event or reconnect cannot restore a broken object. No new service, migration, account reward or paid dependency is introduced.

![Damage workshop and the original piercing cannon](assets/damage/workshop.webp)

![Player-operated piercing volleys](assets/damage/player-volley.webp)

![Five-player preset ready check without cannon selection](assets/damage/harbor-loadout.webp)

![Shipyard purchase and placement of both cannon models in a saved draft](assets/damage/shipyard-purchases.webp)

## Mortars and floor damage

Mortars deal 180 direct hull damage with a 5 m spherical blast and 12 s base reload. Ordinary cannons retain their existing ammunition and deck rules. A mortar destroys floor columns within 1.25 m horizontally, provided the floor is in the blast volume. This is transient combat state; hull mass/collision and saved layouts do not lose structural parts.

Each open column floods for 2 HP/s, with a ship-wide 12 HP/s cap. Supported deck, navigation, aim picking and swept projectile checks share its topology revision. Unsupported equipment releases its operator; exposed crew use the existing overboard rules. Each hole can be targeted and sealed directly from an intact edge. Unsupported equipment must have its floor restored before repair. A tile takes 3 base seconds and 10 supplies, with persistent partial progress and hero repair speed. Full sealing stops that tile's flooding and restores its collision/rendered floor. Redeployment clears all holes.

Harpoon anchors on the defender's deck can be extracted by holding E within 0.95 m at the same deck elevation for five uninterrupted seconds. The server owns the exclusive operator and timer. Movement, release, damage, stale input or an invalid site resets progress. Completion removes exactly that rope. Its source launcher can then be reloaded normally.
