import test from 'node:test';
import assert from 'node:assert/strict';
import {
  gaussianRandom,
  pickGaussianPosition,
  pickSeparatedRandomPosition
} from '../public/pulsar/lib/placement.js';

test('random floating-image placement stays inside the stage', () => {
  const boundsWidth = 800;
  const boundsHeight = 600;
  const width = 120;
  const height = 90;

  for (let i = 0; i < 50; i += 1) {
    const pos = pickSeparatedRandomPosition({
      width,
      height,
      boundsWidth,
      boundsHeight,
      placedCenters: []
    });

    assert.ok(pos.x >= 0 && pos.x <= boundsWidth - width);
    assert.ok(pos.y >= 0 && pos.y <= boundsHeight - height);
  }
});

test('random placement prefers separation from existing items', () => {
  const seq = [100, 100, 400, 400];
  let idx = 0;

  const pos = pickSeparatedRandomPosition(
    {
      width: 100,
      height: 100,
      boundsWidth: 800,
      boundsHeight: 600,
      placedCenters: [{ x: 150, y: 150 }],
      minCenterDistance: 120,
      maxAttempts: 5
    },
    () => seq[idx++] ?? 0
  );

  assert.deepEqual(pos, { x: 400, y: 400 });
});

test('gaussian placement centers items when gaussianFn returns 0', () => {
  const pos = pickGaussianPosition(
    {
      width: 100,
      height: 60,
      boundsWidth: 1000,
      boundsHeight: 800,
      placedCenters: []
    },
    () => 0
  );

  assert.deepEqual(pos, { x: 450, y: 370 });
});

test('gaussianRandom produces finite standard normal samples', () => {
  const count = 4000;
  let sum = 0;
  let sumSq = 0;

  for (let i = 0; i < count; i += 1) {
    const n = gaussianRandom();
    assert.ok(Number.isFinite(n));
    sum += n;
    sumSq += n * n;
  }

  const mean = sum / count;
  const variance = sumSq / count - mean * mean;
  assert.ok(Math.abs(mean) < 0.1);
  assert.ok(Math.abs(variance - 1) < 0.15);
});
