# Original cannon and prepared nautical fractures

Authored locally with Aseprite 1.3.6 and the installed LigAse Surface Creator, without modifying its personal model library. The cannon is original project geometry; existing nautical solids retain their MIT provenance. The two oars retain their separate authoring provenance.

`models.json` adds the Piercing Ball Cannon and shared repair chest. `fractures.json` contains 80 explicit prepared recipes: 72 imported nautical models, both oars, their fixed rowlocks, the two windlasses, the chest and the new cannon. Deck tiles have no fracture entry. Importing nautical originals does not overwrite these derived cuts.

Each entry records the original recipe hash, closed cut solids, role/health/support regions, planar bounds, retained remnants, material tags and prepared fragment groups/pivots. Wooden panels have three longitudinal sections with staggered cuts. Masts retain a stump below a 45% seam; lookout post/platform/ladder regions separate. Oars have a shaft cut just outboard of the rowlock. Source primitive volume is preserved. There is no runtime mesh cutting.

The runtime steering-wheel recipe applies a 0.65 import scale. Rebuilding fractures carries that scale into damage bounds, retained remnants and fragments. Existing native authoring documents keep their original source scale; no contour or primitive edits are needed for this game-size adaptation.

`sources/` contains a Surface Creator library JSON recipe and single-frame `.aseprite` document for each model. The piercing cannon document additionally contains a hidden **Prepared fracture pieces** layer group for inspecting detached assemblies. Intact, damaged and broken cannon PNGs are original native exports. `provenance.json` hashes the authoring outputs and installed Surface Creator module.

Rebuild from the repository root using your installed tool paths:

```powershell
node mods/tibia-pirates/naval/scripts/build-fractures.mjs
& $env:ASEPRITE --batch --script-param "surface=$env:LIGASE_SURFACE_MODULE" --script-param "root=$PWD/mods/tibia-pirates/naval/assets/damage" --script mods/tibia-pirates/naval/scripts/export-damage.lua | Out-String
node mods/tibia-pirates/naval/scripts/register-damage-assets.mjs "--surface=$env:LIGASE_SURFACE_MODULE"
node mods/tibia-pirates/naval/scripts/build-fractures.mjs --check
```

For a single native re-export, pass `--script-param model=cannon-piercing`. Runtime and tests do not require Aseprite. Generated source documents are authoring artifacts; the game loads only runtime recipes and the selected catalog preview.

The design brief is a long dark-iron barrel with reinforcing rings, a brass identification band, a dark muzzle and a compact oak carriage that fits the existing cannon base. Geometry, damage state, and fragment motion remain independent from the sprite image. Moving debris omits the smallest surface details beyond 24 solids per fragment and uses lower curved-surface tessellation; intact ships and saved recipes retain their full detail.
