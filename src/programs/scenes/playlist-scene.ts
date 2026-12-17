import { wrapIndex } from '../../lib/math.js';
import type { AttractScene } from '../../os/attract-mode.js';

export interface PlaylistItem {
  /** Scene plugin to mount */
  scene: AttractScene;
  /** How long this scene stays active before advancing in ms (default: 10000) */
  durationMs?: number;
}

export interface PlaylistSceneOptions {
  /** Ordered list of scenes to rotate through */
  items: readonly PlaylistItem[];
  /** Default slide/scene duration in ms when not specified per item (default: 10000) */
  defaultDurationMs?: number;
  /** Loop back to the first scene after the last one (default: true) */
  loop?: boolean;
  /** Max ms a later scene may take to mount (default: 5000). The first one
   *  is covered by the element's mount-timeout. */
  stepTimeoutMs?: number;
  /** Start from a specific zero-based index on mount (default: 0) */
  startIndex?: number;
}

export class PlaylistScene implements AttractScene {
  private readonly items: readonly PlaylistItem[];
  private readonly defaultDurationMs: number;
  private readonly loop: boolean;
  private readonly stepTimeoutMs: number;
  private readonly startIndex: number;

  private stage: HTMLElement | null = null;
  private parentSignal: AbortSignal | null = null;
  private reportError: ((error: unknown) => void) | undefined;
  private stepAbortController: AbortController | null = null;
  private advanceTimer: ReturnType<typeof setTimeout> | null = null;
  private mountedScene: AttractScene | null = null;
  private currentIndex = 0;
  private lastSize: { width: number; height: number } | null = null;
  private transitioning = false;
  /** Numbers the activation requests, so a newer request cancels older ones */
  private requestId = 0;
  /** Settles when the running activation has cleaned up after itself */
  private settled: Promise<void> = Promise.resolve();

  constructor(options: PlaylistSceneOptions) {
    if (options.items.length === 0) {
      throw new Error('PlaylistScene requires at least one item.');
    }
    this.items = options.items;
    this.defaultDurationMs = options.defaultDurationMs ?? 10000;
    this.loop = options.loop ?? true;
    this.stepTimeoutMs = options.stepTimeoutMs ?? 5000;
    this.startIndex = options.startIndex ?? 0;
  }

  /** Current zero-based index in the playlist */
  get index(): number {
    return this.currentIndex;
  }

  /** Currently mounted child AttractScene, if any */
  get activeScene(): AttractScene | null {
    return this.mountedScene;
  }

  async mount(
    stage: HTMLElement,
    signal: AbortSignal,
    reportError?: (error: unknown) => void
  ): Promise<void> {
    this.reportError = reportError;
    this.stage = stage;
    this.parentSignal = signal;
    this.lastSize = null;

    const normalizedStart = wrapIndex(this.startIndex, this.items.length);

    await this.activateIndex(normalizedStart, signal);
  }

  resize(width: number, height: number): void {
    this.lastSize = { width, height };
    this.mountedScene?.resize?.(width, height);
  }

  unmount(stage: HTMLElement): void {
    this.requestId += 1;
    this.clearTimersAndAbortStep();

    const current = this.mountedScene;
    this.mountedScene = null;

    if (current) {
      try {
        current.unmount(stage);
      } finally {
        stage.replaceChildren();
      }
    } else {
      stage.replaceChildren();
    }

    this.stage = null;
    this.parentSignal = null;
    this.lastSize = null;
    this.transitioning = false;
  }

  /** Manually jump to a specific scene index while mounted */
  async goTo(targetIndex: number): Promise<void> {
    if (!this.stage || !this.parentSignal || this.parentSignal.aborted) return;
    const normalized = wrapIndex(targetIndex, this.items.length);
    await this.step(normalized, this.parentSignal);
  }

  /** Manually advance to the next scene */
  async next(): Promise<void> {
    if (!this.stage || !this.parentSignal || this.parentSignal.aborted) return;
    const nextIdx = this.currentIndex + 1;
    if (nextIdx >= this.items.length && !this.loop) return;
    await this.step(nextIdx % this.items.length, this.parentSignal);
  }

  /** A change after the first mount: time-limited, failures go to the kernel */
  private async step(index: number, parentSignal: AbortSignal): Promise<void> {
    try {
      await this.activateIndex(index, parentSignal, this.stepTimeoutMs);
    } catch (error) {
      if (parentSignal.aborted) return;
      if (error instanceof DOMException && error.name === 'AbortError') return;
      if (!this.reportError) throw error;
      this.reportError(error);
    }
  }

  /**
   * Activations run one at a time. A newer request aborts the running one and
   * waits until it has cleaned up, so the old scene can never clear the stage
   * after the new one has started to fill it.
   */
  private async activateIndex(
    targetIndex: number,
    parentSignal: AbortSignal,
    timeoutMs?: number
  ): Promise<void> {
    if (!this.stage || parentSignal.aborted) return;

    this.clearTimersAndAbortStep();
    this.transitioning = true;
    const request = ++this.requestId;

    const previous = this.settled;
    let release!: () => void;
    this.settled = new Promise<void>((resolve) => {
      release = resolve;
    });

    try {
      await previous;
      // Superseded or unmounted while waiting
      if (request !== this.requestId || !this.stage || parentSignal.aborted) return;
      await this.runActivation(this.stage, targetIndex, parentSignal, timeoutMs);
    } finally {
      release();
      if (request === this.requestId) this.transitioning = false;
    }
  }

  private async runActivation(
    stage: HTMLElement,
    targetIndex: number,
    parentSignal: AbortSignal,
    timeoutMs?: number
  ): Promise<void> {
    const previous = this.mountedScene;
    this.mountedScene = null;
    if (previous) {
      try {
        previous.unmount(stage);
      } finally {
        stage.replaceChildren();
      }
    }

    this.currentIndex = targetIndex;
    const entry = this.items[this.currentIndex];
    const stepController = new AbortController();
    this.stepAbortController = stepController;

    const onParentAbort = (): void => {
      stepController.abort(parentSignal.reason);
    };
    parentSignal.addEventListener('abort', onParentAbort, { once: true });

    try {
      const mounting = entry.scene.mount(stage, stepController.signal, this.reportError);
      await (timeoutMs === undefined
        ? mounting
        : withTimeout(mounting, timeoutMs, stepController));

      if (
        parentSignal.aborted ||
        stepController.signal.aborted ||
        this.currentIndex !== targetIndex
      ) {
        try {
          entry.scene.unmount(stage);
        } finally {
          stage.replaceChildren();
        }
        return;
      }

      this.mountedScene = entry.scene;

      const size = this.lastSize ?? stage.getBoundingClientRect();
      entry.scene.resize?.(size.width, size.height);

      const hasNext = this.loop || this.currentIndex < this.items.length - 1;
      if (hasNext) {
        const delay = entry.durationMs ?? this.defaultDurationMs;
        this.advanceTimer = setTimeout(() => {
          this.step((this.currentIndex + 1) % this.items.length, parentSignal).catch(
            (error: unknown) => console.error('PlaylistScene: scene change failed', error)
          );
        }, delay);
      }
    } catch (error) {
      try {
        entry.scene.unmount?.(stage);
      } finally {
        stage.replaceChildren();
      }
      throw error;
    } finally {
      parentSignal.removeEventListener('abort', onParentAbort);
    }
  }

  private clearTimersAndAbortStep(): void {
    if (this.advanceTimer !== null) {
      clearTimeout(this.advanceTimer);
      this.advanceTimer = null;
    }
    if (this.stepAbortController && !this.stepAbortController.signal.aborted) {
      this.stepAbortController.abort();
    }
    this.stepAbortController = null;
  }

  /** Useful guard if callers inspect whether a scene swap is mid-flight */
  get isTransitioning(): boolean {
    return this.transitioning;
  }
}

/** Rejects and aborts the step if a mount neither finishes nor fails in time */
async function withTimeout(
  mounting: void | Promise<void>,
  ms: number,
  controller: AbortController
): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const cancel = (): void => clearTimeout(timer);
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`Playlist scene mount timed out after ${ms}ms`));
      controller.abort();
    }, ms);
    controller.signal.addEventListener('abort', cancel, { once: true });
  });
  try {
    await Promise.race([mounting, timeout]);
  } finally {
    cancel();
  }
}
