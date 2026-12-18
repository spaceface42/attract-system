/**
 * Looks after the one mounted scene: mount with timeout and abort, unmount,
 * resize and errors. It changes no lifecycle state; it reports to the kernel.
 */
import { timerDelay } from '../lib/math.js';
import { watchResize } from '../drivers/resize.js';
import type { AttractScene, SceneErrorPhase } from './types.js';

export interface MountOptions {
  timeoutMs: number;
  onReady(): void;
  /** Called before the error is reported, so a listener may call setScene() */
  onFailed(): void;
}

export class SceneHost {
  private scene: AttractScene | null = null;
  private controller: AbortController | null = null;
  private stopResizeWatch: (() => void) | null = null;
  private lastSize = { width: 0, height: 0 };

  constructor(
    private readonly onError: (
      phase: SceneErrorPhase,
      error: unknown,
      scene: AttractScene | null
    ) => void
  ) {}

  async mount(scene: AttractScene, stage: HTMLElement, options: MountOptions): Promise<void> {
    this.controller?.abort();

    const controller = new AbortController();
    const { signal } = controller;
    this.controller = controller;
    this.scene = scene;

    const isCurrent = (): boolean => !signal.aborted && this.controller === controller;

    const fail = (phase: SceneErrorPhase, error: unknown): void => {
      if (!isCurrent()) return;
      controller.abort();
      options.onFailed();
      this.onError(phase, error, scene);
    };

    const timeoutId = setTimeout(() => {
      fail('mount', new Error(`Scene mount timed out after ${options.timeoutMs}ms`));
    }, timerDelay(options.timeoutMs));
    signal.addEventListener('abort', () => clearTimeout(timeoutId), { once: true });

    try {
      await scene.mount(stage, signal, (error) => {
        fail('runtime', error);
      });
      if (!isCurrent()) return;

      const { width, height } = stage.getBoundingClientRect();
      this.lastSize = { width, height };
      try {
        scene.resize?.(width, height);
      } catch (error) {
        fail('resize', error);
        return;
      }
      options.onReady();
    } catch (error) {
      fail('mount', error);
    } finally {
      clearTimeout(timeoutId);
    }
  }

  /** Aborts a pending mount and removes the scene from the stage */
  unmount(stage: HTMLElement | null): void {
    this.controller?.abort();
    this.controller = null;

    const scene = this.scene;
    this.scene = null;
    if (!stage) return;

    try {
      scene?.unmount(stage);
    } catch (error) {
      this.onError('unmount', error, scene);
    } finally {
      stage.replaceChildren();
    }
  }

  watchSize(stage: HTMLElement, onResize: (width: number, height: number) => void): void {
    this.stopResizeWatch ??= watchResize(stage, (width, height) => {
      if (width === this.lastSize.width && height === this.lastSize.height) return;

      this.lastSize = { width, height };
      try {
        this.scene?.resize?.(width, height);
      } catch (error) {
        this.onError('resize', error, this.scene);
      }
      onResize(width, height);
    });
  }

  stopWatchingSize(): void {
    this.stopResizeWatch?.();
    this.stopResizeWatch = null;
    this.lastSize = { width: 0, height: 0 };
  }
}