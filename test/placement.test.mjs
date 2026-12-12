import assert from 'node:assert/strict';
import test from 'node:test';
import { pickSeparatedRandomPosition } from '../public/dist/programs/floating-images-scene.js';

test('random floating-image placement stays inside the stage', () => {
  const bounds = { width: 1200, height: 800 };
  const width = 180;
  const height = 180;
  const placed = [];

  for (let i = 0; i < 5; i += 1) {
    const position = pickSeparatedRandomPosition(width, height, bounds, placed);
    assert.ok(position.x >= 0 && position.x <= bounds.width - width);
    assert.ok(position.y >= 0 && position.y <= bounds.height - height);
    placed.push({ x: position.x + width / 2, y: position.y + height / 2 });
  }
});

test('random placement prefers separation from existing items', () => {
  const bounds = { width: 1000, height: 700 };
  const placed = [{ x: 500, y: 350 }];
  const position = pickSeparatedRandomPosition(160, 160, bounds, placed);
  const center = { x: position.x + 80, y: position.y + 80 };
  assert.ok(Math.hypot(center.x - 500, center.y - 350) >= 144);
});
