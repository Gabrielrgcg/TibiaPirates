import { MODE } from './simulation.mjs';
import { mountShipWars } from './client.mjs';

/** Small lifecycle facade for a lobby's mode selector. The host owns authentication and navigation. */
export function createShipWarsMode(options = {}) {
  let current = null;
  return {
    ...MODE, independentMovement: true, requiresTfs: false,
    async enter({ element, ...session } = {}) { current?.dispose(); current = await mountShipWars({ ...options, element, ...session }); return current; },
    leave() { current?.dispose(); current = null; },
  };
}
