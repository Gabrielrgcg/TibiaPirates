/**
 * Slot memory advice (docs/MAINLAND.md §4.1 and §4.3): a loaded template tile costs ~280 bytes in TFS (measured 278.7
 * B/tile on the dev stack, B2), plus ~4 KiB per live creature during a run (not counted here). The advice gives every
 * task about TASK_BUDGET_MIB of slots, between 1 and 8 copies; raids (rare, elite, Hard/Nightmare only) get at most 2.
 * The region's `slots` field is what the server loads; this is only the build report's suggestion.
 */
export const BYTES_PER_TILE = 280;
export const TASK_BUDGET_MIB = 32;
export const MAX_SLOTS = 8;
export const RAID_MAX_SLOTS = 2;

export interface SlotsAdvice {
  bytesPerTile: number;
  mibPerSlot: number;
  recommendedSlots: number;
}

export function slotsAdvice(tiles: number, opt: { raid?: boolean } = {}): SlotsAdvice {
  const mib = (tiles * BYTES_PER_TILE) / (1 << 20);
  const cap = opt.raid ? RAID_MAX_SLOTS : MAX_SLOTS;
  const n = mib > 0 ? Math.floor(TASK_BUDGET_MIB / mib) : cap;
  return { bytesPerTile: BYTES_PER_TILE, mibPerSlot: Math.round(mib * 100) / 100, recommendedSlots: Math.max(1, Math.min(cap, n)) };
}
