/**
 * Deterministic 32-bit PRNG (Mulberry32).
 * Returns a function yielding floats in [0, 1).
 */
export type Rng = () => number;

export function createMulberry32(seed: number): Rng {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Pick an integer in [min, max] inclusive using the provided RNG. */
export function randomInt(rng: Rng, min: number, max: number): number {
  return Math.floor(rng() * (max - min + 1)) + min;
}

/** Pick an item from a non-empty weighted table. */
export function pickWeighted<T>(rng: Rng, entries: readonly { value: T; weight: number }[]): T {
  const totalWeight = entries.reduce((sum, entry) => sum + entry.weight, 0);
  let cursor = rng() * totalWeight;
  for (const entry of entries) {
    cursor -= entry.weight;
    if (cursor < 0) {
      return entry.value;
    }
  }
  const fallback = entries[entries.length - 1];
  if (!fallback) {
    throw new Error('pickWeighted requires a non-empty entries array');
  }
  return fallback.value;
}
