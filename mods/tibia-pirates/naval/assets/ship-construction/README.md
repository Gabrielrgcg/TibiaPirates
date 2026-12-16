# Surface Creator ship construction kit

33 original models imported from the validated `ship-construction-p45-2026-11-10` LigAseExtent kit. MIT licence; original geometry and source hashes are recorded in `authoring-provenance.json` and the import file hashes in `provenance.json`. This pack contains no extracted Tibia artwork.

- `sources/`: independently editable Surface Creator JSON and recipe-bearing Aseprite documents.
- Individual transparent PNGs: native previews.
- `models.json`: original recipe geometry registered under `construction-*` identifiers; 32 native units = 1 metre.
- `fractures.json`: generated game damage regions/fragments, preserving the original recipes separately.
- `hull-profiles.json`: convex projections of rotated structural primitive vertices; shutters are excluded from waterline collision.
- `authoring-manifest.json`, `authoring-validation.json`: source dimensions, anchors, 24-heading exports and native validation. Full rotation sheets and the 11 × 5 / 15 × 7 authoring assemblies remain in the original authoring delivery.

The game uses .85/4 m floor tops, .15 m upper slabs and 3 m clear headroom. Pivots stay native across matching open/folded rigs and the enlarged rudder. No component exceeds the existing 128-part authoring limit. Game rendering verifies all 792 headings with at least eight clear border pixels, source hashes, unique IDs and equal sail-pair hardware.

See [the game construction guide](../../../../../docs/SHIP_CONSTRUCTION.md) for prices, hull/sail gates, controls, import and validation commands. Re-running the importer requires an explicitly selected source directory and never writes to the source library.
