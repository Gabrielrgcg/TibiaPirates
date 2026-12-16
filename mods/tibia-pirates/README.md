# Standalone game layout

Use the [root quick start](../../README.md). The server runs the web UI and simulations in one Node.js process. Local players enter from four links, without any online service.

| Area | Responsibility |
| --- | --- |
| `../../start.mjs`, `dev.mjs`, `local/lobby.mjs` | Loopback startup, route dispatch and the static game selector |
| `../../web/` | Menu, Saltwind Cay client and local duel |
| `world/` | Persistent simulation, SQLite state, server-authoritative RPG commands, world sessions and collision geometry |
| `naval/` | Ship physics, crews, rendering, campaign, model library and sound |
| `fishing/` | Expeditions, catch simulation, career saves and co-op rooms |
| `local/authority.mjs`, `gateway/` | Lua coordinator, local captains, matchmaking, scoped tickets and match simulation |

The default world is Saltwind Cay. Its terrain and encounters are defined in `world/island.mjs`. The server constructs walkable surfaces and sends the same terrain to the island client. `world/guest.mjs` starts the RPG, and the world service issues a short-lived scoped session for the browser's guest. The player can return to the same character without setting a password.

### Optional private development files

The original mainland renderer and import tools remain for owners of an existing matching export. Setting `PIRATES_PRIVATE_WORLD=on` requires the complete private export in `assets/map/mainland/`, including the matching version-2 world catalogue. The full client also expects the private 8.60 files under `assets/client/860/`, the matching outfit models in `naval/assets/outfits/` and the creature and held-item libraries in `world/web/assets/`. The classic skin preparation script verifies its pinned resources and may fetch missing skin files on first use. Private world saves use a separate SQLite file. This path is optional and outside the public quick start.

Never commit private game data, imported models, client files, maps, credentials or saves. Keep the game bound to loopback. Earlier component guides and authoring utilities describe the original development environment. Their hosted, editor, private library and deployment instructions are outside the standalone distribution.
