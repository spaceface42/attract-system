import assert from 'node:assert/strict';
import test from 'node:test';
import { SceneHost } from '../public/pulsar/os/scene-host.js';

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

test('an error in the initial resize is reported as a resize failure', async () => {
  const { host, options, calls } = setup();
  await host.mount(
    {
      mount() {},
      resize() {
        throw new Error('resize failed');
      },
      unmount() {},
    },
    stage,
    options
  );
  assert.deepEqual(calls, ['failed', 'error resize']);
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

test('a superseded mount is aborted and ignored when it finishes later', async () => {
  const { host, calls } = setup();
  let resolveFirst;
  let firstAborted = false;

  const first = {
    mount(_, signal) {
      signal.addEventListener('abort', () => {
        firstAborted = true;
      });
      return new Promise((resolve) => {
        resolveFirst = resolve;
      });
    },
    unmount() {}
  };

  const second = {
    mount() {},
    unmount() {}
  };

  const firstRun = host.mount(first, stage, {
    timeoutMs: 50,
    onReady: () => calls.push('first ready'),
    onFailed: () => calls.push('first failed')
  });

  await host.mount(second, stage, {
    timeoutMs: 50,
    onReady: () => calls.push('second ready'),
    onFailed: () => calls.push('second failed')
  });

  resolveFirst();
  await firstRun;

  assert.equal(firstAborted, true);
  assert.deepEqual(calls, ['second ready']);
});

test('a runtime error followed by a mount rejection reports only once', async () => {
  const { host, options, calls } = setup();
  const broken = {
    async mount(_, _signal, reportError) {
      reportError(new Error('runtime'));
      throw new Error('mount');
    },
    unmount() {}
  };

  await host.mount(broken, stage, options);
  assert.deepEqual(calls, ['failed', 'error runtime']);
});