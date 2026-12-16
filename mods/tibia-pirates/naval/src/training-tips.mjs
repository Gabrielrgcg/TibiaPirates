// Training coach (DECISIONS L92): short contextual tips shown the first time a training player meets a mechanic.
// Pure: no DOM. Clients build a small context from their own snapshot and render the returned tip in the mode's style.
// Order matters: the most specific matching tip wins, so tips follow what the player is doing right now.
const live = c => c.phase === 'live';
export const TRAINING_TIPS = Object.freeze({
  'ship-wars': [
    { id: 'oar', title: 'Row the ship', text: 'Hold E near the inboard handle to row immediately. Release E to stop. Both sides together push straight.', when: c => live(c) && c.stationKind === 'oar' },
    { id: 'reload', title: 'Reload', text: 'This gun is empty. Click or press E at the cannon to reload (4.5 s). Walking away stops the reload.', when: c => live(c) && c.stationKind === 'cannon' && c.weaponLoaded === false },
    { id: 'aim', title: 'Aim and fire', text: 'The mouse aims. Click or press Space to fire one round. Lead a moving ship.', when: c => live(c) && c.stationKind === 'cannon' && c.weaponLoaded !== false },
    { id: 'harpoon', title: 'Harpoons', text: 'Click or Space launches. Hold Space to reel a hooked ship in, X cuts the rope, click or E reloads.', when: c => live(c) && c.stationKind === 'harpoon' },
    { id: 'helm', title: 'The wheel', text: '↑/↓ set the throttle, ←/→ steer. The helm never fires. Press E to let go.', when: c => live(c) && c.stationKind === 'helm' },
    { id: 'sails', title: 'Sails', text: '↑/↓ open or close this sail, ←/→ trim it to the wind, Space auto-trims, F folds it.', when: c => live(c) && c.stationKind === 'rigging' },
    { id: 'anchor', title: 'Anchors', text: 'Space drops or raises the anchor, X cuts it, F replaces a lost one. A grounded anchor pivots the ship.', when: c => live(c) && c.stationKind === 'anchor' },
    { id: 'repair', title: 'Repairs', text: 'Select 3 and face damaged parts or deck breaches. The hammer swings and repairs automatically using supplies. E operates working objects.', when: c => live(c) && c.hammerEquipped },
    { id: 'man-cannon', title: 'Man a cannon', text: 'Step into the gun\'s circle and press E (or click the gun) to take it.', when: c => live(c) && !c.stationKind && c.nearbyKind === 'cannon' },
    { id: 'walk', title: 'On deck', text: 'WASD walks, Shift runs. Click a deck object to walk there and use it. Bots crew the other stations.', when: c => live(c) && !c.stationKind },
    { id: 'fittings', title: 'Fittings', text: 'Press B to refit: move the wheel, rudder and windlasses. Refitting brakes your ship.', when: c => live(c) && !c.stationKind && (c.elapsed ?? 0) >= 45 },
  ],
  fishing: [
    { id: 'force-home', title: 'Bank the haul', text: 'Sail into the marked home circle before ten minutes. Slow below 1.5 m/s for two seconds, then the captain chooses Dock & bank. Catches left at sea are lost.', when: c => live(c) && c.forcePrototype && c.hasCatch },
    { id: 'force-cleat', title: 'Share the load', text: 'Hold R at an attached launcher for two seconds to transfer its line to a free cleat. E operates a cleat; Click hauls, Q pays out and X cuts. Spools are limited.', when: c => live(c) && c.forcePrototype && (c.stationKind === 'fishing-cleat' || c.stationKind === 'harpoon' && c.cable?.attached) },
    { id: 'force-net', title: 'Haul together', text: 'Exhaust a large animal to 25% stamina. R deploys the stern net. Guide the animal behind the ship, then work both stern stations to haul. Injury cannot replace exhaustion.', when: c => live(c) && c.forcePrototype && c.stationKind === 'stern-net' },
    { id: 'stern-net', title: 'Haul a big catch', text: 'R deploys the stern net. Trap a harpooned animal above 5 m at 25% stamina or 30% HP. Hold Click to haul; Q pays out. Two hands haul faster. Either rope snapping releases it; hold R for eight seconds to recover.', when: c => live(c) && !c.forcePrototype && c.stationKind === 'stern-net' },
    { id: 'oar', title: 'Row the ship', text: 'Hold E near an oar handle to row immediately. Release E to stop; WASD walks away.', when: c => live(c) && c.stationKind === 'oar' },
    { id: 'secure', title: 'Secure the catch', text: 'It is tired. Above 5 m, trap it in the stern net and haul slowly to the rail. Smaller fish use a thrown net selected with 3.', when: c => live(c) && c.targetStamina != null && c.targetStamina <= (c.forcePrototype ? 0.25 : 0.1) },
    { id: 'reel', title: 'Mind the load', text: 'The line is strained. Hold Q to pay out or release both controls to hold. Red means it may snap.', when: c => live(c) && c.stationKind === 'harpoon' && c.cable?.attached && (c.cable.load ?? 0) >= 0.7 },
    { id: 'hook', title: 'Hooked', text: 'Hold Click to reel in. Tire the creature out: keep tension without breaking the cable.', when: c => live(c) && c.stationKind === 'harpoon' && c.cable?.attached },
    { id: 'cast', title: 'Cast the harpoon', text: 'Aim with the mouse and click to cast at a creature. R reloads.', when: c => live(c) && c.stationKind === 'harpoon' && !c.cable?.attached },
    { id: 'walk', title: 'On deck', text: 'WASD walks, Shift runs. Walk to a harpoon launcher and press E to operate it.', when: c => live(c) && !c.stationKind },
    { id: 'crew', title: 'Crew roles', text: 'Press G for crew orders: give each bot a job (helm, sails, harpoon, haul net, repair) and a target.', when: c => live(c) && (c.elapsed ?? 0) >= 15 },
  ],
});

export function trainingTip(mode, context, seen) {
  for (const tip of TRAINING_TIPS[mode] ?? []) if (!seen.has(tip.id) && tip.when(context)) return { id: tip.id, title: tip.title, text: tip.text };
  return null;
}

export class TrainingCoach {
  constructor(mode, { now = () => performance.now() / 1000, gap = 4 } = {}) { this.mode = mode; this.now = now; this.gap = gap; this.seen = new Set(); this.shownAt = -Infinity; this.muted = false; }
  observe(context) {
    if (this.muted || this.now() - this.shownAt < this.gap) return null;
    const tip = trainingTip(this.mode, context, this.seen);
    if (tip) { this.seen.add(tip.id); this.shownAt = this.now(); }
    return tip;
  }
  mute() { this.muted = true; }
  progress() { return { seen: this.seen.size, total: (TRAINING_TIPS[this.mode] ?? []).length }; }
}
