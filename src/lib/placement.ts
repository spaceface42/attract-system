/** Where to put items on a stage. */
import { clamp, randomBetween } from './math.js';

export interface Point2D {
  x: number;
  y: number;
}

export interface StagePlacementOptions {
  width: number;
  height: number;
  boundsWidth: number;
  boundsHeight: number;
  placedCenters: ReadonlyArray<Point2D>;
  minCenterDistance?: number;
  maxAttempts?: number;
}

export interface GaussianPlacementOptions extends StagePlacementOptions {
  spreadRatio?: number;
}

function nearestCenterDistance(
  centerX: number,
  centerY: number,
  placedCenters: ReadonlyArray<Point2D>
): number {
  if (placedCenters.length === 0) return Number.POSITIVE_INFINITY;

  let nearest = Number.POSITIVE_INFINITY;
  for (const point of placedCenters) {
    const dist = Math.hypot(point.x - centerX, point.y - centerY);
    if (dist < nearest) nearest = dist;
  }
  return nearest;
}

export function pickGaussianPosition(
  options: GaussianPlacementOptions,
  gaussianFn: () => number = gaussianRandom,
  clampFn: (value: number, min: number, max: number) => number = clamp
): Point2D {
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
  const attempts = Math.max(1, maxAttempts);

  let best: Point2D = { x: 0, y: 0 };
  let bestDistance = -1;

  for (let i = 0; i < attempts; i += 1) {
    const x = clampFn(centerX + gaussianFn() * spread, 0, maxX);
    const y = clampFn(centerY + gaussianFn() * spread, 0, maxY);
    const nearest = nearestCenterDistance(
      x + width * 0.5,
      y + height * 0.5,
      placedCenters
    );

    if (nearest >= minCenterDistance) {
      return { x, y };
    }
    if (nearest > bestDistance) {
      best = { x, y };
      bestDistance = nearest;
    }
  }

  return best;
}

export function pickSeparatedRandomPosition(
  options: StagePlacementOptions,
  randomFn: (min: number, max: number) => number = randomBetween
): Point2D {
  const {
    width,
    height,
    boundsWidth,
    boundsHeight,
    placedCenters,
    minCenterDistance = Math.max(18, Math.min(width, height) * 0.9),
    maxAttempts = 48
  } = options;

  const maxX = Math.max(0, boundsWidth - width);
  const maxY = Math.max(0, boundsHeight - height);
  const attempts = Math.max(1, maxAttempts);

  let best: Point2D = { x: 0, y: 0 };
  let bestDistance = -1;

  for (let i = 0; i < attempts; i += 1) {
    const x = randomFn(0, maxX);
    const y = randomFn(0, maxY);
    const nearest = nearestCenterDistance(
      x + width * 0.5,
      y + height * 0.5,
      placedCenters
    );

    if (nearest >= minCenterDistance) {
      return { x, y };
    }
    if (nearest > bestDistance) {
      best = { x, y };
      bestDistance = nearest;
    }
  }

  return best;
}

export function gaussianRandom(): number {
  let u = 0;
  let v = 0;
  while (u === 0) u = Math.random();
  while (v === 0) v = Math.random();
  return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
}