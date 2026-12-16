# Floating iceberg models

Eight original LigAse Surface Creator models: five peaked bergs, two flat plates and one long horizontal ice path, exported through the installed Aseprite extension. Each has an editable `*-model.json`, a native single-frame `.aseprite` document and a transparent PNG preview. The design brief and output/module hashes are in `provenance.json`; raw solids are in `../../src/iceberg-shapes.mjs`, with calibrated runtime models in `../../src/iceberg-models.mjs`. No external art, extracted game pixels or paid generation API is used.

The models use 32 units per metre, Z up, the true Tibia P45 projection and Z=0 at the resting waterline. Placements range from 1–50 m across their longest horizontal dimension. Deep blue keels sit below the water; cyan fracture faces and white snowy crowns remain visible. Runtime water depth and attenuation apply to the same solids in P45 and first/third person. Floating ice follows the local wave height at its centre; physical collision and momentum remain planar.

Game density is 9 for ice and 10 for water, so buoyant equilibrium displaces 90% of volume. This approximates the [ice/water density difference](https://nsidc.org/learn/parts-cryosphere/frozen-ground-permafrost/science-frozen-ground). The offline union-volume sampler counts overlapping rotated solids once and finds each model's 90th volume percentile for its waterline. Thus about 10% of **volume**, rather than height, is exposed. This is a calm-water calibration, not a dynamic 3D buoyancy/tilt solver. Profiles are stored in `buoyancy.json`; tests independently remeasure the shifted models at a different resolution.

Rebuild only this iceberg pack with the installed executable and `surface.lua` paths:

```sh
node mods/tibia-pirates/naval/scripts/calibrate-ice.mjs
node mods/tibia-pirates/naval/scripts/create-shoals.mjs --icebergs
```

Run `calibrate-ice.mjs --check` to verify the stored measurements after editing a recipe.

Set `ASEPRITE` and `LIGASE_SURFACE_MODULE` first. The normal command without `--icebergs` continues to export only rocks/corals. Neither command edits the installed extension or personal library. Import any `*-model.json` in Surface Creator to edit the shape; reconcile edits into the source recipe before rebuilding runtime assets.

`floating-terrain.mjs` shares the ship contact solver. Ice mass is `9 × measuredVolumeM3 × placementScale³` in the game's mass units; rotational inertia uses the projected footprint's rectangular approximation. Thin plates are lighter than tall bergs of the same width. Smaller floes recoil more than larger ones. Ice collides with other ice and fixed isles, gradually follows the current through drag, and remains in the sea bounds. Ship damage uses the same dissipated-energy conversion and solid multiplier as rocks (`loss / 20 × 3` HP at current settings). Energy transferred to ice movement remains kinetic energy, rather than damage. There is no iceberg HP, loot, economy reward or new service.

Open `/web/shoals.html?kind=iceberg`, choose a floe, select its shape and 1–50 m size, and use **Push iceberg** to stage a ship contact with the actual mass/impulse solver. The displayed mass, drift speed, lost energy and hull HP let you inspect the result. **Pause motion** freezes the authoring preview. The sea chart outlines the broad groups; act and difficulty change their population. JSON exports retain the reproducible spawn layout and placement depths, rather than accidental drift during inspection. Ice paths are floating horizontal obstacles, not walkable bridges.
