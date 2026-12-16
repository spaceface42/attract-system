/** Small numeric helpers. */

/** The longest delay setTimeout honours; larger values fire immediately */
export const MAX_TIMER_MS = 2_147_483_647;

/** A safe setTimeout delay: never negative, never past what the browser accepts */
export function timerDelay(ms: number): number {
  return Math.min(MAX_TIMER_MS, Math.max(0, ms));
}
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