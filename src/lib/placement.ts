/** Where to put items on a stage. */
import { clamp, randomBetween } from './math.js';

export interface GaussianPointOptions {
  width: number;
  height: number;
  boundsWidth: number;
  boundsHeight: number;
  placedCenters: ReadonlyArray<{ x: number; y: number }>;
  spreadRatio?: number;
  minCenterDistance?: number;
  maxAttempts?: number;
}

export function pickGaussianPosition(
  options: GaussianPointOptions,
  gaussianFn: () => number = gaussianRandom,
  clampFn: (value: number, min: number, max: number) => number = clamp
): { x: number; y: number } {
  const {
    width,
    height,
    boundsWidth,
    boundsHeight,
    placedCenters,
    spreadRatio = 0.18,
    minCenterDistance = Math.max(18, Math.min(width, height) * 0.7),
    maxAttempts = 18
  } = options;

  const centerX = boundsWidth * 0.5 - width * 0.5;
  const centerY = boundsHeight * 0.5 - height * 0.5;
  const spread = Math.max(24, Math.min(boundsWidth, boundsHeight) * spreadRatio);
  const maxX = Math.max(0, boundsWidth - width);
  const maxY = Math.max(0, boundsHeight - height);

  let x = clampFn(centerX + gaussianFn() * spread, 0, maxX);
  let y = clampFn(centerY + gaussianFn() * spread, 0, maxY);

  for (let i = 0; i < maxAttempts; i += 1) {
    const cx = clampFn(centerX + gaussianFn() * spread, 0, maxX);
    const cy = clampFn(centerY + gaussianFn() * spread, 0, maxY);
    const midX = cx + width * 0.5;
    const midY = cy + height * 0.5;

    const tooClose = placedCenters.some(
      (p) => Math.hypot(p.x - midX, p.y - midY) < minCenterDistance
    );
    if (!tooClose) {
      x = cx;
      y = cy;
      break;
    }
  }

  return { x, y };
}

export function gaussianRandom(): number {
  let u = 0;
  let v = 0;
  while (u === 0) u = Math.random();
  while (v === 0) v = Math.random();
  return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
}

export function pickSeparatedRandomPosition(
  width: number,
  height: number,
  bounds: { width: number; height: number },
  placedCenters: ReadonlyArray<{ x: number; y: number }>
): { x: number; y: number } {
  const maxX = Math.max(0, bounds.width - width);
  const maxY = Math.max(0, bounds.height - height);
  const minDistance = Math.max(18, Math.min(width, height) * 0.9);
  let best = { x: 0, y: 0 };
  let bestDistance = -1;

  for (let attempt = 0; attempt < 48; attempt += 1) {
    const x = randomBetween(0, maxX);
    const y = randomBetween(0, maxY);
    const center = { x: x + width * 0.5, y: y + height * 0.5 };
    const nearestDistance = placedCenters.length === 0
      ? Number.POSITIVE_INFINITY
      : Math.min(
          ...placedCenters.map((point) =>
            Math.hypot(point.x - center.x, point.y - center.y)
          )
        );

    if (nearestDistance > bestDistance) {
      best = { x, y };
      bestDistance = nearestDistance;
    }
    if (nearestDistance >= minDistance) return { x, y };
  }

  return best;
}
