/** Keeps the screen on. Refusal by the browser is not an error. */
export class WakeLock {
  private sentinel: WakeLockSentinel | null = null;
  private requestToken = 0;

  get held(): boolean {
    return this.sentinel !== null;
  }

  async request(stillWanted: () => boolean): Promise<void> {
    if (
      typeof navigator === 'undefined' ||
      !('wakeLock' in navigator) ||
      !navigator.wakeLock ||
      !stillWanted() ||
      this.sentinel
    ) {
      return;
    }

    const token = ++this.requestToken;

    try {
      const sentinel = await navigator.wakeLock.request('screen');

      const onRelease = (): void => {
        if (this.sentinel === sentinel) {
          this.sentinel = null;
        }
      };

      if (typeof sentinel?.addEventListener === 'function') {
        sentinel.addEventListener('release', onRelease, { once: true });
      }

      if (token !== this.requestToken || !stillWanted() || this.sentinel) {
        if (typeof sentinel?.removeEventListener === 'function') {
          sentinel.removeEventListener('release', onRelease);
        }
        await sentinel?.release?.().catch(() => {});
        return;
      }

      this.sentinel = sentinel;
    } catch {
      // Battery saver, visibility, or permission policy may refuse the lock
    }
  }

  release(): void {
    this.requestToken += 1;
    const sentinel = this.sentinel;
    this.sentinel = null;
    if (sentinel) {
      void sentinel.release().catch(() => {});
    }
  }
}