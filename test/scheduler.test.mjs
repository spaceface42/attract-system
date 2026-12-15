import assert from 'node:assert/strict';
import test from 'node:test';

const frames = [];
globalThis.requestAnimationFrame = (callback) => frames.push(callback);
globalThis.cancelAnimationFrame = () => {};

const { FrameScheduler } = await import('../public/pulsar/os/scheduler.js');

const runFrame = (time) => frames.shift()(time);

test('a failing task is reported and removed, the others keep running', () => {
  const scheduler = new FrameScheduler();
  const errors = [];
  let healthy = 0;
  scheduler.add({
    update() {
      throw new Error('boom');
    },
    onError: (error) => errors.push(error.message),
  });
  scheduler.add({ update: () => (healthy += 1) });

  runFrame(16);
  assert.deepEqual(errors, ['boom']);
  assert.equal(healthy, 1);
  assert.equal(scheduler.size, 1);
  assert.equal(frames.length, 1);

  runFrame(32);
  assert.equal(healthy, 2);
  scheduler.clear();
  frames.length = 0;
});

test('an onError handler that throws does not stop the loop', (t) => {
  const logged = t.mock.method(console, 'error', () => {});
  const scheduler = new FrameScheduler();
  let healthy = 0;
  scheduler.add({
    update() {
      throw new Error('boom');
    },
    onError() {
      throw new Error('handler bug');
    },
  });
  scheduler.add({ update: () => (healthy += 1) });

  runFrame(16);
  assert.equal(healthy, 1);
  assert.equal(frames.length, 1, 'the next frame is still scheduled');
  assert.equal(logged.mock.callCount(), 1);

  runFrame(32);
  assert.equal(healthy, 2);
  scheduler.clear();
  frames.length = 0;
});
