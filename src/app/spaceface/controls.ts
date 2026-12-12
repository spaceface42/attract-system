/** Telemetry badges and the test buttons */
import type { BootedApp } from '../../os/app-kernel.js';
import { element, setIdleStatus, setStatus } from './page.js';

export function bindControls({ attract, setSceneByKey }: BootedApp): void {
  const sceneSelect = element<HTMLSelectElement>('scene-select');
  const enterBtn = element<HTMLButtonElement>('enter-btn');
  const abortTestBtn = element<HTMLButtonElement>('abort-test-btn');
  const errorTestBtn = element<HTMLButtonElement>('error-test-btn');
  const disableToggle = element<HTMLInputElement>('disable-toggle');

  sceneSelect.addEventListener('change', () => {
    setSceneByKey(sceneSelect.value);
  });

  // Lifecycle telemetry & error boundary handlers
  attract.addEventListener('attract:start', (e) => {
    element('wakelock-badge').textContent = e.detail.wakeLockAcquired
      ? 'WakeLock: Active'
      : attract.hasAttribute('wake-lock')
        ? 'WakeLock: Unavailable/Blocked'
        : 'WakeLock: Off';
  });

  attract.addEventListener('attract:visibility', (e) => {
    element('tab-badge').textContent = e.detail.hidden ? 'Tab: Hidden (Paused)' : 'Tab: Visible';
  });

  attract.addEventListener('attract:error', (e) => {
    setStatus(`Recovered from scene error in ${e.detail.phase}()`);
    sceneSelect.value = 'placeholder';
    setSceneByKey('placeholder');
  });

  // Interactive test controls
  enterBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    setTimeout(() => void attract.enter(), 60);
  });

  abortTestBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    sceneSelect.value = 'asyncImage';
    setSceneByKey('asyncImage');

    setTimeout(() => {
      void attract.enter();
      setTimeout(() => {
        void attract.exit();
        setStatus('Aborted async image load cleanly before fade-in!');
      }, 30);
    }, 60);
  });

  disableToggle.addEventListener('change', () => {
    attract.disabled = disableToggle.checked;
    setIdleStatus(attract.disabled);
  });

  errorTestBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    attract.setScene({
      mount() {
        throw new Error('Simulated plugin crash');
      },
      unmount() {}
    });
    setTimeout(() => void attract.enter(), 60);
  });
}
