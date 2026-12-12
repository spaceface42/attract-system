import '../../os/attract-mode.js';
import '../../programs/ascii-cursor.js';
import type { AttractModeElement } from '../../os/attract-mode.js';
import type { AsciiCursor } from '../../programs/ascii-cursor.js';
import { DebugScene } from '../../programs/debug-scene.js';

const app = document.getElementById('app') as HTMLElement | null;

// Resolve existing <attract-mode> or create and append one if missing
const attract: AttractModeElement = (() => {
  const existing = document.getElementById('attract') as AttractModeElement | null;
  if (existing) return existing;

  const created = document.createElement('attract-mode') as AttractModeElement;
  created.id = 'attract';
  created.setAttribute('timeout', '5000');
  created.setAttribute('fade-ms', '600');
  created.setAttribute('mount-timeout', '5000');
  document.body.appendChild(created);
  return created;
})();

// Resolve existing <ascii-cursor> or create and append one if missing
const cursor: AsciiCursor = (() => {
  const existing = document.querySelector<AsciiCursor>('ascii-cursor');
  if (existing) return existing;

  const created = document.createElement('ascii-cursor') as AsciiCursor;
  document.body.appendChild(created);
  return created;
})();

cursor.configure({
  glyphColor: '#0284c7',
  blendMode: 'multiply'
});

const debugScene = new DebugScene({
  title: 'STARTER STAGE READY',
  accentColor: '#0284c7',
  showGrid: true
});

// Attach initial scene plugin
attract.setScene(debugScene);

// Log scene errors so broken mounts/resizes are obvious during testing
attract.addEventListener('attract:error', (event) => {
  console.error('[starter] Attract scene error:', event.detail);
});

// Sync page interactivity and pointer trail with attract mode state
attract.signal.subscribe((isActive) => {
  if (app) app.inert = isActive;

  if (isActive) {
    cursor.setAttribute('disabled', '');
  } else {
    cursor.removeAttribute('disabled');
  }
});

// Optional manual trigger button (delay slightly so the click itself doesn't wake immediately)
document.getElementById('enter-btn')?.addEventListener('click', (e) => {
  e.stopPropagation();
  setTimeout(() => {
    void attract.enter();
  }, 60);
});