// Shared by Harbor previews, naval matches and Ship Wars. Editor camera, clock
// and current controls are deliberately excluded: the game owns those values.
export const WATER_PRESET = Object.freeze({
  version: 1,
  kind: 'ship-wars-water',
  name: 'My water',
  baseColor: '#083448',
  waterLayers: [
    { id: 'deep', file: 'noiseTexture.png', enabled: true, metres: 45.8, opacity: .73,
      rotation: .278407346410207, stretch: { x: 1.91, y: 1.62 }, offset: { x: 0, y: 0 },
      dark: [3, 41, 73], light: [26, 104, 153], velocity: { x: -.005, y: .0015 } },
    { id: 'middle', file: 'noiseTexture.png', enabled: true, metres: 16, opacity: .56,
      rotation: 0, stretch: { x: .96, y: .96 }, offset: { x: 0, y: 0 },
      dark: [5, 34, 51], light: [69, 166, 211], velocity: { x: .0145, y: -.0025 } },
    { id: 'noise', file: 'noiseTexture.png', enabled: true, metres: 8, opacity: .64,
      rotation: 0, stretch: { x: .86, y: .86 }, offset: { x: 0, y: 0 },
      dark: [4, 108, 129], light: [54, 167, 201] },
  ],
  reflections: {
    enabled: true, threshold: .446, frequency: 16, resolution: .75, maxWidth: 1056,
    opacity: .53, color: '#e5f4ff', softness: .032,
    layers: [
      { id: 'reflection-a', enabled: true, metres: 10, rotation: .748407346410207,
        offset: { x: .37, y: .61 }, stretch: { x: .39, y: .39 }, velocity: { x: .315, y: .035 } },
      { id: 'reflection-b', enabled: true, metres: 7, rotation: -.931592653589793,
        offset: { x: .13, y: .29 }, stretch: { x: 1, y: 1 }, velocity: { x: -.135, y: -.22 } },
    ],
  },
  additionalReflections: [],
});
