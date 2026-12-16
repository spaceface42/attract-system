import test from 'node:test';
import assert from 'node:assert/strict';
import { clamp, randomBetween, wrapIndex } from '../public/pulsar/lib/math.js';

test('clamp restricts values within [min, max]', () => {
  assert.equal(clamp(5, 0, 10), 5);
  assert.equal(clamp(-4, 0, 10), 0);
  assert.equal(clamp(15, 0, 10), 10);
  assert.equal(clamp(0, 0, 10), 0);
  assert.equal(clamp(10, 0, 10), 10);
  assert.equal(clamp(-2.5, -5, -1), -2.5);
});

test('randomBetween returns values within [min, max)', () => {
  for (let i = 0; i < 100; i += 1) {
    const val = randomBetween(10, 20);
    assert.ok(val >= 10 && val < 20, `Expected value in [10, 20), got ${val}`);
  }

  assert.equal(randomBetween(7, 7), 7);
});

test('wrapIndex wraps positive and negative integers into 0..length-1', () => {
  assert.equal(wrapIndex(0, 5), 0);
  assert.equal(wrapIndex(2, 5), 2);
  assert.equal(wrapIndex(5, 5), 0);
  assert.equal(wrapIndex(7, 5), 2);
  assert.equal(wrapIndex(-1, 5), 4);
  assert.equal(wrapIndex(-5, 5), 0);
  assert.equal(wrapIndex(-6, 5), 4);
});
test('timerDelay keeps setTimeout delays in the range browsers accept', async () => {
  const { timerDelay, MAX_TIMER_MS } = await import('../public/pulsar/lib/math.js');
  assert.equal(timerDelay(-5), 0);
  assert.equal(timerDelay(250), 250);
  assert.equal(timerDelay(3_000_000_000), MAX_TIMER_MS);
});
