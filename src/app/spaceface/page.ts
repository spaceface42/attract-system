/** The demo page itself: status line, badges and the animation that pauses in standby */
export const element = <T extends HTMLElement = HTMLElement>(id: string): T =>
  document.getElementById(id) as T;

const app = element('app');
const statusText = element('status');
const box = element('bouncing-box');
let x = 0;
let dir = 1;
let rafId = 0;

export function setStatus(text: string): void {
  statusText.textContent = text;
}

export function setIdleStatus(disabled: boolean): void {
  setStatus(
    disabled ? 'Status: Attract Mode Disabled' : 'Status: Active (Idle timeout: 5 seconds)'
  );
}

function animate(): void {
  x += 2.5 * dir;
  if (x >= 288 || x <= 0) dir *= -1;
  box.style.transform = `translateX(${x}px)`;
  rafId = requestAnimationFrame(animate);
}

export function showStandby(isActive: boolean, disabled: boolean): void {
  element('signal-badge').textContent = `Signal: ${isActive}`;
  app.inert = isActive;
  cancelAnimationFrame(rafId);

  if (isActive) {
    setStatus('Status: Attract Mode Active (Main loop paused)');
    return;
  }
  const keep = ['Aborted', 'Recovered'].some((s) => statusText.textContent?.startsWith(s));
  if (!keep) setIdleStatus(disabled);
  element('wakelock-badge').textContent = 'WakeLock: Released';
  animate();
}
