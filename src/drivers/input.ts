/** Reports user input. It makes no decisions about what the input means. */
export interface InputHandlers {
  onMove(x: number, y: number): void;
  /** Pointer press, key press or wheel */
  onPress(): void;
}

export function watchInput(signal: AbortSignal, handlers: InputHandlers): void {
  const options = { passive: true, signal };
  window.addEventListener('pointermove', (e) => handlers.onMove(e.clientX, e.clientY), options);
  for (const type of ['pointerdown', 'keydown', 'wheel'] as const) {
    window.addEventListener(type, () => handlers.onPress(), options);
  }
}
