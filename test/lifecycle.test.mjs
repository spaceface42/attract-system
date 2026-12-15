import assert from 'node:assert/strict';
import test from 'node:test';
import { initialState, transition } from '../public/pulsar/os/lifecycle.js';

function run(...events) {
  let state = initialState;
  let effects = [];
  for (const event of events) {
    const result = transition(state, typeof event === 'string' ? { type: event } : event);
    state = result.state;
    effects = result.effects.map((e) => e.type);
  }
  return { ...state, effects };
}
const ready = (ticket) => ({ type: 'ready', ticket });
const failed = (ticket) => ({ type: 'failed', ticket });

test('enters and becomes visible', () => {
  const r = run('connect', 'enter', ready(1));
  assert.equal(r.phase, 'active');
  assert.deepEqual(r.effects, ['show']);
});

test('scene change during mount still ends visible', () => {
  const stale = run('connect', 'enter', 'sceneChanged', ready(1));
  assert.equal(stale.phase, 'mounting');
  const r = run('connect', 'enter', 'sceneChanged', ready(1), ready(2));
  assert.equal(r.phase, 'active');
  assert.deepEqual(r.effects, ['show']);
});

test('exit during mount ignores the late result', () => {
  assert.equal(run('connect', 'enter', 'exit', ready(1)).phase, 'idle');
});

test('failed swap leaves attract mode', () => {
  const r = run('connect', 'enter', ready(1), 'sceneChanged', failed(2));
  assert.equal(r.phase, 'exiting');
});

test('disconnect hides and unmounts', () => {
  const r = run('connect', 'enter', ready(1), 'disconnect');
  assert.deepEqual(r.effects, ['cancelExitTimer', 'hide', 'unmount']);
});

test('random event sequences keep visibility consistent', () => {
  const types = ['connect', 'disconnect', 'enter', 'exit', 'exitDone', 'sceneChanged', 'ready', 'failed'];
  let state = initialState;
  let shown = false;
  for (let i = 0; i < 20000; i += 1) {
    const type = types[Math.floor(Math.random() * types.length)];
    const result = transition(state, { type, ticket: state.ticket - (Math.random() < 0.3 ? 1 : 0) });
    state = result.state;
    for (const effect of result.effects) {
      if (effect.type === 'show') { assert.equal(shown, false); shown = true; }
      if (effect.type === 'hide') { assert.equal(shown, true); shown = false; }
    }
    assert.equal(shown, state.phase === 'active' || state.phase === 'swapping');
  }
});

test('a scene change during the fade does not clear the stage', () => {
  const r = run('connect', 'enter', ready(1), 'exit', 'sceneChanged');
  assert.equal(r.phase, 'exiting');
  assert.deepEqual(r.effects, []);
});
