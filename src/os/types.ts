/** The contracts shared by the kernel, programs and apps. */
export interface AttractScene {
  /** reportError tells the kernel about a failure that happens after mounting */
  mount(
    stage: HTMLElement,
    signal: AbortSignal,
    reportError?: (error: unknown) => void
  ): void | Promise<void>;
  resize?(width: number, height: number): void;
  unmount(stage: HTMLElement): void;
}

export interface ReadonlySignal<T> {
  readonly value: T;
  subscribe(fn: (value: T) => void): () => void;
}

export type SceneErrorPhase = 'mount' | 'resize' | 'unmount' | 'runtime';
export type AttractLifecycleState = 'disconnected' | 'idle' | 'mounting' | 'active' | 'exiting';

export interface AttractEventMap {
  'attract:start': CustomEvent<{ wakeLockAcquired: boolean }>;
  'attract:stop': CustomEvent<null>;
  'attract:resize': CustomEvent<{ width: number; height: number }>;
  'attract:visibility': CustomEvent<{ hidden: boolean }>;
  'attract:error': CustomEvent<{
    phase: SceneErrorPhase;
    error: unknown;
    scene: AttractScene | null;
    sceneName: string | null;
  }>;
}

/**
 * Anything on the page that should stand still during standby.
 * Both methods can be called repeatedly or out of order, so they must be idempotent.
 */
export interface Pausable {
  pause(): void;
  resume(): void;
}
