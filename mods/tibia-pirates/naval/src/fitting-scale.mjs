// Adapt the imported helm to the player scale without changing its authored solids or deck origin.
export const STEERING_WHEEL_SCALE = .65;
export const STEERING_WHEEL_FOOTPRINT = Object.freeze([.27, .22].map(size => Math.round(size * STEERING_WHEEL_SCALE * 10000) / 10000));
