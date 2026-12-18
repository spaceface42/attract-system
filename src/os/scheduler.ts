/**
 * Unified Render / Physics Frame Loop.
 * Enforces a Read-then-Write execution order across all active tasks
 * to prevent layout thrashing, and automatically stops when idle.
 */
export interface ScheduledTask {
  /** Phase 1: Read DOM layout & step math/physics (DOM writes forbidden) */
  update?: (dt: number) => void;
  /** Phase 2: Mutate DOM / draw Canvas (DOM reads forbidden) */
  render?: () => void;
  /** Optional error handler so scene plugins can delegate crashes cleanly */
  onError?: (error: unknown) => void;
}

export interface ScheduleOptions {
  /** Auto-unsubscribe when this AbortSignal fires (e.g. from mount(stage, signal)) */
  signal?: AbortSignal;
  /**
   * When true and user prefers reduced motion, executes one initial
   * update(0) + render() pass instead of running a continuous rAF loop.
   */
  respectReducedMotion?: boolean;
}

export class FrameScheduler {
  private readonly tasks = new Set<ScheduledTask>();
  private readonly cleanupByTask = new Map<ScheduledTask, Set<() => void>>();
  private running = false;
  private lastTime = 0;
  private rafId: number | null = null;
  private readonly maxDelta: number;

  constructor(maxDeltaSeconds = 0.05) {
    this.maxDelta = maxDeltaSeconds;
  }

  get isRunning(): boolean {
    return this.running;
  }

  get size(): number {
    return this.tasks.size;
  }

  /**
   * Registers a task and starts the loop if not already running.
   * Returns an idempotent cleanup function to remove the task.
   */
  add(task: ScheduledTask, options: ScheduleOptions = {}): () => void {
    const { signal, respectReducedMotion = false } = options;

    if (signal?.aborted) {
      return () => {};
    }

    if (
      respectReducedMotion &&
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      this.runSingleFrame(task);
      return () => {};
    }

    let cleanups = this.cleanupByTask.get(task);
    if (!cleanups) {
      cleanups = new Set();
      this.cleanupByTask.set(task, cleanups);
      this.tasks.add(task);
    }

    let cleanedUp = false;

    const cleanup = (): void => {
      if (cleanedUp) return;
      cleanedUp = true;
      signal?.removeEventListener('abort', cleanup);
      cleanups.delete(cleanup);
      if (cleanups.size === 0) {
        this.cleanupByTask.delete(task);
        this.tasks.delete(task);
        if (this.tasks.size === 0) {
          this.stop();
        }
      }
    };

    cleanups.add(cleanup);
    signal?.addEventListener('abort', cleanup, { once: true });

    if (!this.running) {
      this.start();
    }

    return cleanup;
  }

  /** Stops the loop and removes all scheduled tasks. */
  clear(): void {
    for (const task of [...this.tasks]) {
      this.removeTask(task);
    }
    this.stop();
  }

  private start(): void {
    if (this.running) return;
    this.running = true;
    this.lastTime = performance.now();
    this.rafId = requestAnimationFrame(this.tick);
  }

  private stop(): void {
    if (!this.running) return;
    this.running = false;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private runSingleFrame(task: ScheduledTask): void {
    try {
      task.update?.(0);
      task.render?.();
    } catch (error) {
      this.reportError(task, error);
    }
  }

  private readonly tick = (time: number): void => {
    if (!this.running) return;
    this.rafId = null;

    const rawDt = Math.max(0, (time - this.lastTime) / 1000);
    this.lastTime = time;
    const dt = Math.min(rawDt, this.maxDelta);

    const snapshot = Array.from(this.tasks);

    // Phase 1: Read / Compute
    for (const task of snapshot) {
      if (!task.update || !this.tasks.has(task)) continue;
      try {
        task.update(dt);
      } catch (error) {
        this.handleTaskError(task, error);
      }
    }

    // Phase 2: Write / Render
    for (const task of snapshot) {
      if (!task.render || !this.tasks.has(task)) continue;
      try {
        task.render();
      } catch (error) {
        this.handleTaskError(task, error);
      }
    }

    if (!this.running || this.tasks.size === 0) {
      this.stop();
      return;
    }

    // A task may have restarted the loop during this frame: never run two
    this.rafId ??= requestAnimationFrame(this.tick);
  };

  private handleTaskError(task: ScheduledTask, error: unknown): void {
    this.removeTask(task);
    this.reportError(task, error);
  }

  private removeTask(task: ScheduledTask): void {
    const cleanups = this.cleanupByTask.get(task);
    if (!cleanups) return;
    for (const cleanup of [...cleanups]) cleanup();
  }

  private reportError(task: ScheduledTask, error: unknown): void {
    if (task.onError) {
      try {
        task.onError(error);
      } catch (handlerError) {
        // Letting this escape would end the frame loop and freeze every other task
        console.error('FrameScheduler: onError handler threw', handlerError);
      }
      return;
    }
    setTimeout(() => {
      throw error;
    }, 0);
  }
}

export const globalScheduler = new FrameScheduler();