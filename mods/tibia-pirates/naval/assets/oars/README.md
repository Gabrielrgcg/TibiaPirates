# Original oars

Created on 2026-10-27 using the installed **LigAse Surface Creator** renderer inside **Aseprite 1.3.6**. No external generation service, extracted Tibia art, or sprite animation frames were used. The installed tool and its personal library were only read.

Design brief: an ash-wood oar in two sizes, with a dark hand grip, leather sleeve, shaped wooden blade, visible grain and an iron rowlock. The local origin is the rail contact. The negative X end is the grip inside the ship; positive X is the blade over the water. Keep the rowlock fixed while the shaft moves. Small: 28 recipe units inboard, 68 outboard; large: 38 inboard, 94 outboard. There are 32 recipe units per metre.

`oar-small-model.json` and `oar-large-model.json` are editable Surface Creator library recipes. Import either through Surface Creator's model library. The two `.aseprite` documents and matching transparent PNGs each contain one resting view. `models.json` is the runtime recipe bundle, separate from the upstream nautical imports. Group pivots are explicitly `(0, 0, 0)`; the `oar` group moves and `rowlock` group stays fixed.

Rebuild from the repository root, supplying your installed executable and module paths (PowerShell):

```powershell
& $env:ASEPRITE --batch --script-param "surface=$env:LIGASE_SURFACE_MODULE" --script-param "output=$PWD/mods/tibia-pirates/naval/assets/oars" --script mods/tibia-pirates/naval/scripts/create-oars.lua | Out-String
```

Only this asset directory is written. Ordinary runtime and tests do not require Aseprite. Source-module and generated asset SHA-256 hashes are recorded in `provenance.json`.

`../../src/oars.mjs` defines continuous conical movement, handle stations and server rowing state. Both ends trace opposite circles around the fixed middle. The renderer transforms real model solids and interpolates authoritative phase/effort; it uses no sprite-frame animation bank.

For visual review, run `npm run ship-wars` and open `/web/oars.html`. The workshop uses isolated local state; normal gameplay uses E to take the handle and Space to row.

![Large oars on a Caravel](workshop-large.webp)
![Small oars on a Wooden Boat](workshop-small.webp)
