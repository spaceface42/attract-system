import '../../programs/ascii-cursor.js';
import type { AsciiCursor } from '../../programs/ascii-cursor.js';

// Resolve existing <ascii-cursor> or create and append one if missing
const cursor: AsciiCursor = (() => {
  const existing = document.querySelector<AsciiCursor>('ascii-cursor');
  if (existing) return existing;

  const created = document.createElement('ascii-cursor') as AsciiCursor;
  document.body.appendChild(created as unknown as HTMLElement);
  return created;
})();

cursor.configure({
  glyphColor: '#0284c7',
  blendMode: 'multiply',
  radius: 38,
  maxOpacity: 0.85,
  showRing: true
});

const colorInput = document.getElementById('color-input') as HTMLInputElement;
const blendSelect = document.getElementById('blend-select') as HTMLSelectElement;
const radiusInput = document.getElementById('radius-input') as HTMLInputElement;
const radiusVal = document.getElementById('radius-val') as HTMLElement;
const opacityInput = document.getElementById('opacity-input') as HTMLInputElement;
const opacityVal = document.getElementById('opacity-val') as HTMLElement;
const ringToggle = document.getElementById('ring-toggle') as HTMLInputElement;
const darkToggle = document.getElementById('dark-toggle') as HTMLInputElement;
const disableToggle = document.getElementById('disable-toggle') as HTMLInputElement;

colorInput.addEventListener('input', () => {
  cursor.setAttribute('color', colorInput.value);
});

blendSelect.addEventListener('change', () => {
  cursor.setAttribute('blend-mode', blendSelect.value);
});

radiusInput.addEventListener('input', () => {
  radiusVal.textContent = radiusInput.value;
  cursor.setAttribute('radius', radiusInput.value);
});

opacityInput.addEventListener('input', () => {
  opacityVal.textContent = opacityInput.value;
  cursor.setAttribute('opacity', opacityInput.value);
});

ringToggle.addEventListener('change', () => {
  cursor.setAttribute('show-ring', String(ringToggle.checked));
});

darkToggle.addEventListener('change', () => {
  const isDark = darkToggle.checked;
  document.body.classList.toggle('dark', isDark);

  // Automatically switch to a high-contrast color & blend mode for dark mode
  if (isDark) {
    colorInput.value = '#38bdf8';
    blendSelect.value = 'screen';
  } else {
    colorInput.value = '#0284c7';
    blendSelect.value = 'multiply';
  }
  cursor.setAttribute('color', colorInput.value);
  cursor.setAttribute('blend-mode', blendSelect.value);
});

disableToggle.addEventListener('change', () => {
  if (disableToggle.checked) {
    cursor.setAttribute('disabled', '');
  } else {
    cursor.removeAttribute('disabled');
  }
});