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

The [local account setup](../../README.md#local-rookgaard-and-mainland) reads a matching version-2 export from `assets/map/mainland/`. The original client data, outfits and held models live under `assets/client/860/`. The classic skin lives in `mods/tibia-pirates/world/.generated/skin/` and the creature models in `mods/tibia-pirates/world/web/assets/creatures/`. Requests use the existing scoped map and model handlers on loopback. The local world editor is disabled.

The account gateway consumes the HttpOnly login cookie before dispatching to a game. Characters and the three game profiles use scoped tickets and separate save records. Set `PIRATES_CAMP_ROOT` explicitly for the private integration suite and the browser check. Both use disposable accounts separate from your play saves.

Never commit private game data, imported models, client files, maps, credentials or saves. Keep the game bound to loopback. Earlier component guides and authoring utilities describe the original development environment. Their hosted, editor, private library and deployment instructions are outside the standalone distribution.
