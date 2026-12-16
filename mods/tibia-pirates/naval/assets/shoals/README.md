# Original rocks and coral isles

Five fractured basalt rocks and five branching/plate coral models, authored as editable LigAse Model Editor / Surface Creator v2 solids. The installed native Aseprite renderer validates and exports each recipe as a single-frame `.aseprite`, transparent PNG and importable `*-model.json`. `provenance.json` records their hashes and the installed renderer hash. No external image generation API or copied game art is involved.

The design brief is recorded in `provenance.json`; the reproducible shape definitions are `../../src/shoal-models.mjs`. Coordinates use 32 units per metre, Z up, a fixed true Tibia P45 camera and Z=0 at the waterline. The lower limestone shelf extends underwater; fractured crowns and coral tips remain exposed. Gameplay placement uses 2–4.2× scale and arbitrary heading. The water renderer masks/tints each submerged pixel in P45 and samples the same solids in first/third person.

To rebuild, set `ASEPRITE` to your existing executable and `LIGASE_SURFACE_MODULE` to the installed `surface.lua`, then run:

```sh
node mods/tibia-pirates/naval/scripts/create-shoals.mjs
```

Import a `*-model.json` through the Model Editor / Surface Creator library to edit its solids. Reconcile changes into `shoal-models.mjs` and rebuild before game use; changing a PNG alone does not alter three-dimensional geometry or physics. The exporter writes only this asset folder, and never edits the installed extension or personal model library.

Open `/web/shoals.html` on the local Ship Wars or bounty host to generate every act/difficulty, change the seed, inspect any placed model, preview its placement depth, and save the map as JSON. The workshop is an isolated authoring preview with no rewards. Its export is an authoring artifact; it is not accepted from a player as authoritative gameplay state.
