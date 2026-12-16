# Tibia Pirates

A local browser game with four modes available immediately. Run it on your own computer, choose a card and start playing. You do not need a TibiaCamp account, Docker, a database server or private game files.

**Choose your world.** A fresh install opens Saltwind Cay with guest saves. If you already have the private map and models, use [full world setup](#local-rookgaard-and-mainland) for local accounts, Rookgaard and the mainland. Both options include all four modes.

![The four choices on the Tibia Pirates home screen](docs/launcher.png)

## Play locally

Install [Node.js](https://nodejs.org/) 24.7 or newer with npm. Use a desktop browser with WebGL 2 and hardware acceleration enabled. The first installation needs an internet connection.

**Windows** — [download the ZIP](https://github.com/Gabrielrgcg/TibiaPirates/archive/refs/heads/codex/standalone.zip), extract it, and double-click **Pirates-Start.bat**. Keep the terminal open while you play.

**Windows, macOS or Linux** — open a terminal in the extracted folder and run

```sh
npm ci
npm start
```

Open [127.0.0.1:8787](http://127.0.0.1:8787/) or the address printed in the terminal if that port was busy. Stop the server with **Ctrl+C**. Next time, just run `npm start`. Run `npm ci` again after updating the game.

## Pick a game

| Game | How to start | What to try |
| --- | --- | --- |
| **Open Tibia World** | Enter world | Explore Saltwind Cay. Walk up to Mira for healing, open brass caches, sell timber to Coral and hunt shore rats beyond the sanctuary. |
| **Naval Wars** | Start battle → Adventurer → Confirm player | Sail against bots. Use the helm, assign crew and try to sink the opposing ship. The local duel link below the cards lets two tabs play a human match. |
| **Deepsea Fishing** | Visit harbor → Cast off | Take the AI crew out for a ten-minute expedition. Harpoon a creature, manage line tension and secure your catch. Invite a second local tab with the room code. |
| **Arcade** | Open campaign → New campaign → choose a save slot → Choose act | Start The Last Watch on Story difficulty. Hire crew, upgrade your ship and fight through six acts. Use Load campaign to continue later. |

All four games are available from the start. Each keeps its normal progression, so later Arcade acts, rewards and equipment still have to be earned.

### Controls

- **On the island** use WASD or the arrow keys, Shift to run, Space to jump, E to talk or search, and F to attack the nearest creature. Click a creature to target it. Fight outside the healer's sanctuary. Walk next to defeated enemies and press E to collect their loot.
- **On deck** use WASD to move and E to take or release a station. At the wheel use W/S for throttle and A/D to steer. Use G for crew orders, M for the chart and Escape for voyage options.
- **Fishing** starts with a capture net. Use the harpoon station, click to fire and hold to reel in. Use Q to pay out line, X to cut it and 3 to select the net. Large catches need the stern net.
- **Two-player Naval Wars** uses two tabs on the same computer. Open the local duel link, open a second captain, join the queue in both tabs and accept in both. Use separate browser windows side by side so both stay visible.

### Saves and privacy

The server listens on loopback only. Guest saves are in `build/saves/` on the computer running the game. Return with the same browser profile and local address. Clearing cookies or using a private window creates a different guest. Close the server before backing up the save folder. A new copy of the repository starts with empty saves.

The public world uses the Pirates RPG simulation on an original island, with an independent guest character and a compact island interface. The private Rookgaard and mainland map, original client data and private outfit library are excluded. The standalone Adventurer uses the included Corsair artwork and keeps Adventurer stats. The sound bank is synthesized locally from original recipes.

## Local Rookgaard and mainland

The GitHub download includes the game code and starter island. For the full world you need your own authorized local copy of the matching TibiaCamp export. Keep that folder outside the clone. Setup reads the files in place and saves only the folder path in the ignored file `build/tibiacamp.json`.

1. Stop the running server with **Ctrl+C**.
2. On Windows, double-click **Pirates-Setup.bat**. On macOS or Linux, run `npm ci` once and then `npm run setup`.
3. Paste the path to the **parent folder containing both `assets` and `mods`**. Quoted paths and spaces work. Setup checks the map, collision data, models and interface. An incomplete folder leaves the previous selection unchanged.
4. Windows setup opens the game automatically. From a terminal run `npm start`. Use the normal launcher next time.

To **return to Saltwind Cay**, run setup again and type `island`, or run `npm run setup -- --island`. Switching worlds preserves both sets of saves. Run `npm run setup -- --check` to check the current selection without changing it.

<details>
<summary>Required private folders and terminal shortcuts</summary>

| Path inside the selected folder | Contents |
| --- | --- |
| `assets/map/mainland/` | Complete version-2 export with matching world catalogue, scenery and collision files for floors 0–15 |
| `assets/client/860/` | `Tibia.dat`, `Tibia.spr`, `outfit-models/` and `held-items/` |
| `mods/tibia-pirates/world/web/assets/creatures/` | Animated creature models |
| `mods/tibia-pirates/world/.generated/skin/` | Classic interface files and generated fonts |

Choose the unpacked export with the libraries above. A raw map alone is insufficient. For noninteractive setup run `npm run setup -- "/path/to/TibiaCamp"`. The optional environment variable `PIRATES_CAMP_ROOT` overrides the saved selection for the current shell. Clear it before changing the saved selection.

</details>

### Playing with a local account

Run **Pirates-Start.bat** or `npm start`. Select **Create account** to register locally and sign in. Returning players use **Log in**. The four game cards appear immediately. Only **Open Tibia World** needs a world character. Choose a name and outfit, create the character, then press **Enter world**. Use **WASD** to walk, **F** to interact, **C** for the camera, and right-click to use items or attack. **Games** takes you home from a safe area. **Account** returns to character selection.

Private mode reads the original map, client data, skin and models in place. It creates separate local account and character databases in `build/saves/world/`. Keep that folder and its local signing key together when backing up saves. No online TibiaCamp login or production database is used. Keep the server on loopback and never share the private folder or saves.

## Development

Use a Git checkout to edit the game. Restart the server after changing server code.

```sh
git clone https://github.com/Gabrielrgcg/TibiaPirates.git
cd TibiaPirates
git config core.hooksPath .githooks
npm ci
npm start
```

Run these checks from the same folder.

```sh
npm run test:standalone
npm test
npm run audio:check
npm run leak-guard
```

The leak guard requires a Git checkout. `bash scripts/test-all` runs the complete offline gate. Set `PIRATES_CAMP_ROOT` to include the full-world integration checks. Private-asset checks skip when their inputs are absent.

For the browser smoke test, set `NAVAL_BROWSER` to a local Chromium or Edge executable and run `npm run verify:browser`. It uses the selected world, starts a separate server with temporary saves and visits the four cards. Screenshots stay under `build/browser/` for the island or `build/private-browser/` for the mainland. Run `npm run verify:browser -- versus` for a two-captain matchmaking check.

See the [project layout and private asset boundary](mods/tibia-pirates/README.md) and [asset credits](CREDITS.md).
