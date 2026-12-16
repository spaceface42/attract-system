/** Decides when the visitor counts as idle, active or busy. */
import type { MediaDriver } from '../drivers/media.js';
import { timerDelay } from '../lib/math.js';

const MOVE_THRESHOLD_PX = 10;
const REARM_INTERVAL_MS = 250;

export class IdleTracker {
  private timer: ReturnType<typeof setTimeout> | null = null;
  private pointer: { x: number; y: number } | null = null;
  private lastActivity = Number.NEGATIVE_INFINITY;

  constructor(private readonly nowFn: () => number = () => performance.now()) {}

  start(ms: number, onIdle: () => void): void {
    this.stop();
    this.timer = setTimeout(onIdle, timerDelay(ms));
  }

  stop(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }

  markActivity(): void {
    this.lastActivity = this.nowFn();
  }

  /** Throttles timer restarts while the pointer keeps moving */
  shouldRestart(): boolean {
    if (this.nowFn() - this.lastActivity <= REARM_INTERVAL_MS) return false;
    this.markActivity();
    return true;
  }

  forgetPointer(): void {
    this.pointer = null;
  }

  /** True once the pointer is clearly away from where it was first seen */
  hasMoved(x: number, y: number): boolean {
    if (!this.pointer) {
      this.pointer = { x, y };
      return false;
    }
    return Math.hypot(x - this.pointer.x, y - this.pointer.y) > MOVE_THRESHOLD_PX;
  }
}

export function isBlocked(
  disabled: boolean,
  ignoreMedia: boolean,
  media: MediaDriver | null
): boolean {
  const mediaBlocked = !ignoreMedia && !!media?.mediaPlaying;
  return disabled || mediaBlocked || !!media?.iframeFocused;
}