# TibiaPirates solo gameplay art

36 original raster illustrations created with built-in `image_gen` for the solo sea-exploration opening. The pack supplies art and tutorial copy; the game does not load these files automatically.

Open [the gallery](index.html), [contact sheet](contact-sheet.webp), or [native icon review](icons-review.webp). Individual files are organized below. The [manifest](manifest.json) records dimensions, purposes, file sizes, SHA-256 hashes and source receipts. [Exact prompts](prompts.json) include the reference-image roles used for each generation.

## Inventory

| Directory | Count | Contents | Native export |
|---|---:|---|---|
| `brand/` | 1 | TibiaPirates wordmark: mast/crow's-nest T, sail P, continuous hull | 1536 × 512 transparent PNG |
| `portraits/` | 5 | Cutthroat, Corsair, Buccaneer, Marauder, skeletal Quartermaster | 512 × 512 transparent PNG |
| `warnings/` | 8 | Creature below, incoming attack, leak, hull damage, sinking, repairable, low supplies, line overload | 96 × 96 transparent PNG |
| `repairs/` | 8 | Deck breach, rudder, wheel, sail/rigging, mast, cannon, harpoon launcher, repair chest | 96 × 96 transparent PNG |
| `introduction/` | 3 | Departure, hidden depths, voyage complete | 1280 × 720 WebP |
| `tutorial/` | 11 | Deck interaction, helm, sails, chart/crew, anchor, oars, harpoon, line tension, secure catch, leaks/repairs, voyage results | 960 × 540 WebP |

The warning and repair balloons use cream interiors, stepped teal outlines, brass rims and a downward pointer. Active leakage includes water; dry hull damage uses cracked wood; repair markers add a hammer. Color is secondary to the pictogram's shape.

## Suggested introduction and tutorial sequence

1. Show `intro-departure`; offer the five hero portraits. Choosing the hero uses the existing automatic solo departure with AI in empty seats.
2. Teach deck movement and physical station interaction, then helm and sail operation.
3. Teach chart destinations and AI assignments, followed by anchors and inboard oar handles.
4. Show `intro-hidden-depths` and the unidentified-creature balloon. Teach harpoon aim/reload and cable tension before securing a catch.
5. Show damage and leakage warnings when the corresponding state exists. Teach chest-based repairs and use the specific component repair balloon to identify the affected part.
6. Show `intro-voyage-complete` with voyage results. Explain that only secured cargo and surviving tows count, and sinking loses this voyage's catch.

[tutorial-copy.json](tutorial-copy.json) contains the eleven ordered English titles and instructions. Wording remains separate from the images for localization and control changes. The current checkout uses arrow keys for helm and sails, WASD for walking, and physical interactions at stations. Images are illustrations of mechanics, not executable maps or authoritative state.

## Provenance and references

- The user-supplied [hand sketch](references/logo-sketch.png) establishes the wordmark's structure. The lettering and finished artwork were newly generated. The reference is separate from the 36 generated deliverables.
- Original hero costume definitions come from `../pirates/pirate-symmetric-scenes.lua`, `../pirates/anatomy-validation.json` and `../../src/heroes.mjs`; `../pirates/provenance.json` identifies that original primitive-art pack. These references establish costume and role, not a copied sprite texture.
- The local textured runtime variants contain restricted sprite texels. They were excluded from generation references and from this pack. No Tibia sprites, client files, maps or extracted assets were supplied to imagegen.
- The generated Corsair portrait establishes portrait style and framing; the generated creature-below balloon establishes icon framing. Scene prompts explicitly identify any generated portrait or earlier scene references.
- The earlier `build/pirate-review/five-heroes-run.jpg` screenshot of the original primitive-model fixture supplied the overhead projection for the departure reference. The later restricted textured-model screenshots were excluded. The accepted departure scene then establishes ship layout and camera for the other illustrations.
- `generation.json` stores source PNG basenames and reference IDs. Original generated PNGs remain at imagegen's default location under Codex home. Final runtime files and exact prompts live in this directory.

## Re-export and validation

Requires Python 3 with Pillow. Use relative paths from this directory, or invoke the script by its repository path.

```sh
python export-pack.py --source-dir <directory-containing-generated-source-PNGs>
python export-pack.py --validate-only
```

Export crops transparent source padding, fits the visible art with transparent margins, and samples using nearest neighbor. It retains the generated alpha, including antialiased coverage where present; it does not repaint contours or invent transparency. Opaque scenes use a centered 16:9 crop without stretching. Sources remain untouched. WebP scenes use lossless encoding; the contact sheet alone uses lossy WebP for a compact review artifact.

The exporter verifies all 36 unique IDs, dimensions, alpha extrema, transparent corners and hashes. Review `icons-review.webp` at its native size to compare every balloon at 96, 48 and 32 pixels. Visual QA and executed repository checks are recorded in `validation.json` after generation.
