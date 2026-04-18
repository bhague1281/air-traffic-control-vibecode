export function createRng(seed: number) {
  let state = seed >>> 0;

  return () => {
    state += 0x6d2b79f5;
    let mixed = state;

    mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);

    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

export function pickOne<T>(rng: () => number, items: T[]) {
  return items[Math.floor(rng() * items.length)];
}

export function pickWeighted<T>(
  rng: () => number,
  items: T[],
  getWeight: (item: T) => number,
) {
  const totalWeight = items.reduce((sum, item) => sum + getWeight(item), 0);
  const needle = rng() * totalWeight;
  let cursor = 0;

  for (const item of items) {
    cursor += getWeight(item);

    if (needle <= cursor) {
      return item;
    }
  }

  return items[items.length - 1];
}

export function randomBetween(
  rng: () => number,
  minimum: number,
  maximum: number,
) {
  return minimum + rng() * (maximum - minimum);
}
