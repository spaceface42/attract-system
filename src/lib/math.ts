/** Small numeric helpers. */
export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function randomBetween(
  min: number,
  max: number,
  randomFn: () => number = Math.random
): number {
  return min + randomFn() * (max - min);
}

/** Brings any integer into 0..length-1, so -1 means the last item. */
export function wrapIndex(index: number, length: number): number {
  if (length <= 0) return 0;
  return ((index % length) + length) % length;
}