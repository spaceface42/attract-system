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

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function randomBetween(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

export function gaussianRandom(): number {
  let u = 0;
  let v = 0;
  while (u === 0) u = Math.random();
  while (v === 0) v = Math.random();
  return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
}