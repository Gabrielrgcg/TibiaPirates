# Pirates interface materials

`wood-plank.svg` is original, hand-authored SVG for this interface: carved timber, wood grain, brass edging and rivets. It contains no embedded images or third-party art.

The theme reuses the original artwork documented in `../arcade/provenance.json`, `../bounties/provenance.json` and `../tibiapirates/manifest.json`. The self-hosted Grenze Gotisch font (Fontsource 5.3.0, SIL OFL) supplies display lettering in the lobby and standalone views, with system serif fallbacks. No external fonts, generated raster assets or image-generation API calls are required.

## Illustrated harbor materials (2026-11-14)

The user supplied a pixel-art harbor reference after reviewing the atlas UI. `harbor-timber.svg`,
`harbor-frame.svg` and `harbor-anchor.svg` are original, hand-authored, code-native SVG with crisp pixel edges.
The timber tile has no embedded frame: controls use one CSS border, avoiding the old nested-rectangle effect.
The frame is a nine-slice window decoration, never a second button border. Existing pirate portraits and ocean
illustrations retain their source files and provenance in `../tibiapirates/manifest.json`.

`grenze-gotisch-latin-700-normal.woff2` is the unchanged 17,112-byte Latin700 normal subset from the existing
`@fontsource/grenze-gotisch` 5.3.0 dependency. Copyright 2020 The Grenze Gotisch Project Authors. Licensed under
SIL Open Font License1.1; the complete licence is adjacent in `GRENZE-LICENSE.txt`. It is served locally by the
mod with no external font request, paid API, new package dependency or font modification.

## Arcade card illustration (2026-11-14)

`arcade-sea-v1.webp` is a670×282generated pixel-art edit of the user's supplied Pirates sea screenshot,
exported as a74,324-byte lossless WebP after undithered interior palette reduction. It replaces only the home
Arcade card image; original introduction/background art remains. Built-in imagegen supplied the atmospheric
texture pass. The final prompt, source role, deterministic export recipe and validation are recorded in
`arcade-sea-v1.prompt.md`; native review/source copies remain in ignored build artifacts.

The user's approved full1933×813illustration is also `pirates-sea-background-v1.webp` (247,838bytes), used by
the Pirates home backdrop, masthead and mode-entry loading view. Shared CSS URLs emit one asset. A dark overlay
preserves text readability. Its export details use the same prompt/provenance document above.
