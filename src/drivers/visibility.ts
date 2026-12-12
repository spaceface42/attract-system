/** Reports when the tab is hidden or shown. */
export function watchVisibility(signal: AbortSignal, onChange: (hidden: boolean) => void): void {
  document.addEventListener('visibilitychange', () => onChange(document.hidden), { signal });
}
