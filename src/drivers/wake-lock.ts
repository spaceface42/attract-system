/** Keeps the screen on. Refusal by the browser is not an error. */
export class WakeLock {
  private sentinel: WakeLockSentinel | null = null;

  get held(): boolean {
    return this.sentinel !== null;
  }

  async request(stillWanted: () => boolean): Promise<void> {
    if (!('wakeLock' in navigator) || !navigator.wakeLock) return;
    try {
      const sentinel = await navigator.wakeLock.request('screen');
      if (!stillWanted() || this.sentinel) {
        await sentinel.release();
        return;
      }
      this.sentinel = sentinel;
    } catch {
      // Battery saver or permission policy may refuse the lock
    }
  }

  release(): void {
    const sentinel = this.sentinel;
    this.sentinel = null;
    if (sentinel) void sentinel.release().catch(() => {});
  }
}
