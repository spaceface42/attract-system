import test from 'node:test';
import assert from 'node:assert/strict';
import { IdleTracker, isBlocked } from '../public/pulsar/os/idle.js';

test('IdleTracker fires onIdle after the configured timeout and supports stop()', async () => {
  const tracker = new IdleTracker();
  let fired = 0;

  tracker.start(30, () => {
    fired += 1;
  });
  tracker.stop();

  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.equal(fired, 0, 'Stopped timer should not fire');

  tracker.start(25, () => {
    fired += 1;
  });

  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.equal(fired, 1, 'Active timer should fire once after timeout');
});

test('IdleTracker.start() replaces any previously pending timer', async () => {
  const tracker = new IdleTracker();
  const events = [];

  tracker.start(20, () => events.push('first'));
  tracker.start(40, () => events.push('second'));

  await new Promise((resolve) => setTimeout(resolve, 75));
  assert.deepEqual(events, ['second']);
});

test('IdleTracker.hasMoved() requires > 10px movement from the initial pointer position', () => {
  const tracker = new IdleTracker();

  // First sighting records anchor without waking
  assert.equal(tracker.hasMoved(100, 100), false);

  // Within 10px threshold (jitter) -> false
  assert.equal(tracker.hasMoved(106, 108), false); // hypot(6, 8) === 10 (not > 10)
  assert.equal(tracker.hasMoved(105, 105), false);

  // Beyond 10px threshold -> true
  assert.equal(tracker.hasMoved(107, 108), true); // hypot(7, 8) ≈ 10.63 > 10

  // After forgetPointer(), next sighting sets a new anchor
  tracker.forgetPointer();
  assert.equal(tracker.hasMoved(500, 500), false);
  assert.equal(tracker.hasMoved(505, 505), false);
  assert.equal(tracker.hasMoved(512, 500), true);
});

test('IdleTracker.shouldRestart() throttles activity resets within 250ms', async () => {
  const tracker = new IdleTracker();

  // Ensure initial activity timestamp is recorded
  tracker.markActivity();
  assert.equal(tracker.shouldRestart(), false, 'Immediate repeat within 250ms should throttle');

  await new Promise((resolve) => setTimeout(resolve, 270));
  assert.equal(tracker.shouldRestart(), true, 'Should allow restart after 250ms');
  assert.equal(tracker.shouldRestart(), false, 'Should throttle again right after restart');
});

test('isBlocked evaluates disabled, ignoreMedia, mediaPlaying, and iframeFocused', () => {
  // Unblocked defaults
  assert.equal(isBlocked(false, false, null), false);
  assert.equal(isBlocked(false, false, { mediaPlaying: false, iframeFocused: false }), false);

  // Disabled flag always blocks
  assert.equal(isBlocked(true, false, null), true);
  assert.equal(isBlocked(true, true, { mediaPlaying: false, iframeFocused: false }), true);

  // Media playback blocks unless ignoreMedia is true
  assert.equal(isBlocked(false, false, { mediaPlaying: true, iframeFocused: false }), true);
  assert.equal(isBlocked(false, true, { mediaPlaying: true, iframeFocused: false }), false);

  // Focused iframe always blocks (even when ignoreMedia is true)
  assert.equal(isBlocked(false, false, { mediaPlaying: false, iframeFocused: true }), true);
  assert.equal(isBlocked(false, true, { mediaPlaying: false, iframeFocused: true }), true);
});
test('IdleTracker does not fire at once for a timeout beyond the timer limit', async () => {
  const tracker = new IdleTracker();
  let fired = 0;
  tracker.start(3_000_000_000, () => (fired += 1));
  await new Promise((resolve) => setTimeout(resolve, 40));
  tracker.stop();
  assert.equal(fired, 0);
});
