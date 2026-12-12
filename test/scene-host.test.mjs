import assert from 'node:assert/strict';
import test from 'node:test';
import { SceneHost } from '../public/dist/os/scene-host.js';

const stage = {
  getBoundingClientRect: () => ({ width: 10, height: 10 }),
  replaceChildren() {}
};
function setup() {
  const calls = [];
  const host = new SceneHost((phase) => calls.push(`error ${phase}`));
  const options = {
    timeoutMs: 20,
    onReady: () => calls.push('ready'),
    onFailed: () => calls.push('failed')
  };
  return { host, options, calls };
}

test('a hung mount times out', async () => {
  const { host, options, calls } = setup();
  const hung = {
    mount: (_, signal) => new Promise((resolve) => signal.addEventListener('abort', resolve)),
    unmount() {}
  };
  await host.mount(hung, stage, options);
  assert.deepEqual(calls, ['failed', 'error mount']);
});

test('errors after unmount are ignored', async () => {
  const { host, options, calls } = setup();
  let report;
  await host.mount(
    { mount(_, signal, reportError) { report = reportError; }, unmount() {} },
    stage,
    options
  );
  host.unmount(stage);
  report(new Error('late'));
  assert.deepEqual(calls, ['ready']);
});
