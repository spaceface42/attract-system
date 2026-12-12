import {
  initialState,
  transition,
  type Effect,
  type LifecycleEvent,
  type LifecycleState
} from './lifecycle.js';

import { watchInput } from '../drivers/input.js';
import { watchVisibility } from '../drivers/visibility.js';
import { watchMedia, type MediaDriver } from '../drivers/media.js';
import { watchResize } from '../drivers/resize.js';
import { WakeLock } from '../drivers/wake-lock.js';
import { Display } from './display.js';
export { loadImage } from './assets.js';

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

export class AttractModeElement extends HTMLElement {
  static get observedAttributes(): string[] {
    return ['timeout', 'fade-ms', 'disabled', 'ignore-media', 'template-id'];
  }

  private readonly _signal: ReadonlySignal<boolean>;
  private readonly display: Display;
  private templateRefreshPending = false;

  private scene: AttractScene | null = null;
  private mountedScene: AttractScene | null = null;
  private machine: LifecycleState = initialState;
  private readonly eventQueue: LifecycleEvent[] = [];
  private processing = false;
  private enterWaiters: Array<() => void> = [];
  private wakeRequest: Promise<void> | null = null;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private exitTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly wakeLock = new WakeLock();
  private lastPointer: { x: number; y: number } | null = null;
  private lastActivityCheck = 0;

  private abortController: AbortController | null = null;
  private mountAbortController: AbortController | null = null;
  private stopResizeWatch: (() => void) | null = null;
  private lastSize = { width: 0, height: 0 };

  private media: MediaDriver | null = null;

  constructor() {
    super();
    this.display = new Display(this);

    const host = this;
    this._signal = {
      get value(): boolean {
        return host.isActive;
      },
      subscribe(fn: (isActive: boolean) => void): () => void {
        const controller = new AbortController();
        const { signal } = controller;

        fn(host.isActive);
        host.addEventListener('attract:start', () => fn(true), { signal });
        host.addEventListener('attract:stop', () => fn(false), { signal });

        return () => controller.abort();
      }
    };
  }

  get signal(): ReadonlySignal<boolean> {
    return this._signal;
  }

  get state(): AttractLifecycleState {
    const { phase } = this.machine;
    return phase === 'swapping' ? 'mounting' : phase;
  }

  get timeout(): number {
    return readNonNegativeNumber(this.getAttribute('timeout'), 10000);
  }

  get fadeMs(): number {
    return readNonNegativeNumber(this.getAttribute('fade-ms'), 600);
  }

  get mountTimeout(): number {
    return readNonNegativeNumber(this.getAttribute('mount-timeout'), 5000);
  }

  get disabled(): boolean {
    return this.hasAttribute('disabled');
  }

  set disabled(val: boolean) {
    if (val) {
      this.setAttribute('disabled', '');
    } else {
      this.removeAttribute('disabled');
    }
  }

  private get _isBlocked(): boolean {
    const mediaBlocked = !this.hasAttribute('ignore-media') && !!this.media?.mediaPlaying;
    return this.disabled || mediaBlocked || !!this.media?.iframeFocused;
  }

  private get isActive(): boolean {
    const { phase } = this.machine;
    return phase === 'mounting' || phase === 'active' || phase === 'swapping';
  }

  attributeChangedCallback(name: string, _oldVal: string | null, newVal: string | null): void {
    if (name === 'timeout' && !this.isActive) {
      this.resetIdleTimer();
    }
    if (name === 'fade-ms') {
      this.display.setFade(readNonNegativeNumber(newVal, 600));
    }
    if (name === 'template-id') {
      this.templateRefreshPending = true;
      this.refreshTemplate();
    }
    if (name === 'disabled' || name === 'ignore-media') {
      this._syncBlockedState();
    }
  }

  connectedCallback(): void {
    void this.display.stage; // build it now so a bad template fails early
    this.display.setFade(this.fadeMs);
    this.abortController = new AbortController();
    this.send({ type: 'connect' });
    this._bindEvents();
    this._syncBlockedState();
    this.resetIdleTimer();
  }

  disconnectedCallback(): void {
    if (this.idleTimer !== null) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
    this.abortController?.abort();
    this.abortController = null;
    this.display.forgetFocus();
    this.send({ type: 'disconnect' });
    this.media = null;
  }

  setScene(scene: AttractScene | null): void {
    this.scene = scene;
    this.send({ type: 'sceneChanged' });
  }

  /* ------------------------------ Kernel --------------------------------- */

  /** The only place lifecycle state changes. Nested events wait their turn. */
  private send(event: LifecycleEvent): void {
    this.eventQueue.push(event);
    if (this.processing) return;

    this.processing = true;
    try {
      let next: LifecycleEvent | undefined;
      while ((next = this.eventQueue.shift())) {
        const wasActive = this.isActive;
        const { state, effects } = transition(this.machine, next);
        this.machine = state;
        for (const effect of effects) this.run(effect);
        if (wasActive && !this.isActive) this.afterLeave();
        this.refreshTemplate();
      }
    } finally {
      this.processing = false;
    }

    if (this.machine.phase !== 'mounting') {
      this.enterWaiters.splice(0).forEach((resolve) => resolve());
    }
  }

  private run(effect: Effect): void {
    switch (effect.type) {
      case 'mount':
        void this.mountScene(effect.ticket);
        break;
      case 'unmount':
        this.unmountScene();
        break;
      case 'show':
        this.showStage();
        break;
      case 'hide':
        this._stopObservingResize();
        this.display.hide();
        break;
      case 'startExitTimer':
        this.exitTimer = setTimeout(() => {
          this.exitTimer = null;
          this.send({ type: 'exitDone' });
        }, this.display.exitDelay(this.fadeMs));
        break;
      case 'cancelExitTimer':
        if (this.exitTimer !== null) clearTimeout(this.exitTimer);
        this.exitTimer = null;
        break;
    }
  }

  private showStage(): void {
    this._startObservingResize();
    this.display.show();
    this.dispatchEvent(
      new CustomEvent('attract:start', {
        bubbles: true,
        detail: { wakeLockAcquired: this.wakeLock.held }
      })
    );
  }

  private afterLeave(): void {
    this.lastActivityCheck = performance.now();
    this.wakeLock.release();
    this.resetIdleTimer();

    const restoreFocus = this.display.takeFocus();
    this.dispatchEvent(new CustomEvent('attract:stop', { bubbles: true, detail: null }));
    restoreFocus();
  }

  private refreshTemplate(): void {
    const { phase } = this.machine;
    if (!this.templateRefreshPending || (phase !== 'idle' && phase !== 'disconnected')) return;
    this.templateRefreshPending = false;
    this.display.reset();
  }

  private _syncBlockedState(): void {
    if (this._isBlocked) {
      if (this.idleTimer !== null) {
        clearTimeout(this.idleTimer);
        this.idleTimer = null;
      }
      if (this.isActive) {
        void this.exit();
      }
    } else {
      this.resetIdleTimer();
    }
  }

  private async mountScene(ticket: number): Promise<void> {
    await this.wakeRequest;
    if (ticket !== this.machine.ticket || !this.isActive) return;

    const scene = this.scene;
    if (!scene) {
      this.send({ type: 'ready', ticket });
      return;
    }

    const stage = this.display.stage;
    const controller = new AbortController();
    const { signal } = controller;
    this.mountAbortController = controller;
    this.mountedScene = scene;

    // State changes first, so an error listener may safely call setScene()
    const fail = (error: unknown): void => {
      this.send({ type: 'failed', ticket });
      this._reportSceneError('mount', error, scene);
    };
    const timeoutId = setTimeout(() => {
      controller.abort();
      fail(new Error(`Scene mount timed out after ${this.mountTimeout}ms`));
    }, this.mountTimeout);
    signal.addEventListener('abort', () => clearTimeout(timeoutId), { once: true });

    try {
      await scene.mount(stage, signal, (error) => {
        if (signal.aborted) return;
        this.send({ type: 'failed', ticket });
        this._reportSceneError('runtime', error, scene);
      });
      if (signal.aborted) return;

      const { width, height } = stage.getBoundingClientRect();
      this.lastSize = { width, height };
      scene.resize?.(width, height);
      this.send({ type: 'ready', ticket });
    } catch (error) {
      if (!signal.aborted) fail(error);
    } finally {
      clearTimeout(timeoutId);
    }
  }

  private unmountScene(): void {
    this.mountAbortController?.abort();
    this.mountAbortController = null;

    const scene = this.mountedScene;
    this.mountedScene = null;
    const stage = this.display.current;
    if (!stage) return;

    try {
      scene?.unmount(stage);
    } catch (error) {
      this._reportSceneError('unmount', error, scene);
    } finally {
      stage.replaceChildren();
    }
  }

  private _reportSceneError(
    phase: SceneErrorPhase,
    error: unknown,
    scene: AttractScene | null = this.mountedScene
  ): void {
    console.error(`[attract-mode] Scene failed during ${phase}:`, error);
    this.dispatchEvent(
      new CustomEvent('attract:error', {
        bubbles: true,
        detail: {
          phase,
          error,
          scene,
          sceneName: scene?.constructor.name || null
        }
      })
    );
  }

  private _startObservingResize(): void {
    this.stopResizeWatch ??= watchResize(this.display.stage, (width, height) => {
      if (!this.isActive) return;
      if (width === this.lastSize.width && height === this.lastSize.height) return;

      this.lastSize = { width, height };
      try {
        this.mountedScene?.resize?.(width, height);
      } catch (error) {
        this._reportSceneError('resize', error);
      }

      this.dispatchEvent(
        new CustomEvent('attract:resize', { bubbles: true, detail: { width, height } })
      );
    });
  }

  private _stopObservingResize(): void {
    this.stopResizeWatch?.();
    this.stopResizeWatch = null;
    this.lastSize = { width: 0, height: 0 };
  }

  private _bindEvents(): void {
    if (!this.abortController) return;
    const { signal } = this.abortController;

    watchInput(signal, {
      onMove: (x, y) => this.onPointerActivity(x, y),
      onPress: () => {
        if (this._isBlocked) return;
        if (this.isActive) void this.exit();
        this.resetIdleTimer();
      }
    });

    watchVisibility(signal, (hidden) => this.onVisibilityChange(hidden));

    this.media = watchMedia(this.getRootNode(), signal, () => this._syncBlockedState());
  }

  private onPointerActivity(x: number, y: number): void {
    if (this._isBlocked) return;

    if (!this.isActive) {
      const now = performance.now();
      if (now - this.lastActivityCheck > 250) {
        this.lastActivityCheck = now;
        this.resetIdleTimer();
      }
      return;
    }

    if (!this.lastPointer) {
      this.lastPointer = { x, y };
      return;
    }
    if (Math.hypot(x - this.lastPointer.x, y - this.lastPointer.y) > 10) {
      void this.exit();
    }
  }

  private onVisibilityChange(hidden: boolean): void {
    this.dispatchEvent(
      new CustomEvent('attract:visibility', { bubbles: true, detail: { hidden } })
    );

    if (!hidden) {
      this.resetIdleTimer();
      return;
    }
    if (this.idleTimer !== null) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
    if (this.isActive) void this.exit();
  }

  resetIdleTimer(): void {
    if (this.idleTimer !== null) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
    if (!document.hidden && !this._isBlocked && this.isConnected) {
      this.idleTimer = setTimeout(() => {
        void this.enter();
      }, this.timeout);
    }
  }

  enter(): Promise<void> {
    if (this.isActive || document.hidden || this._isBlocked || !this.isConnected) {
      return Promise.resolve();
    }

    void this.display.stage;
    this.lastPointer = null;
    if (this.idleTimer !== null) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
    this.display.rememberFocus();

    const settled = new Promise<void>((resolve) => this.enterWaiters.push(resolve));
    // Opt-in: a website should normally let the visitor's screen sleep
    this.wakeRequest = this.hasAttribute('wake-lock')
      ? this.wakeLock.request(() => this.isActive)
      : null;
    this.send({ type: 'enter' });
    return settled;
  }

  exit(): Promise<void> {
    if (this.isActive) this.send({ type: 'exit' });
    return Promise.resolve();
  }

  override addEventListener<K extends keyof AttractEventMap>(
    type: K,
    listener: (this: AttractModeElement, ev: AttractEventMap[K]) => void,
    options?: boolean | AddEventListenerOptions
  ): void;
  override addEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject | null,
    options?: boolean | AddEventListenerOptions
  ): void;
  override addEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject | null,
    options?: boolean | AddEventListenerOptions
  ): void {
    if (!listener) return;
    super.addEventListener(type, listener, options);
  }

  override removeEventListener<K extends keyof AttractEventMap>(
    type: K,
    listener: (this: AttractModeElement, ev: AttractEventMap[K]) => void,
    options?: boolean | EventListenerOptions
  ): void;
  override removeEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject | null,
    options?: boolean | EventListenerOptions
  ): void;
  override removeEventListener(
    type: string,
    listener: EventListenerOrEventListenerObject | null,
    options?: boolean | EventListenerOptions
  ): void {
    if (!listener) return;
    super.removeEventListener(type, listener, options);
  }
}

if (!customElements.get('attract-mode')) {
  customElements.define('attract-mode', AttractModeElement);
}

declare global {
  interface HTMLElementTagNameMap {
    'attract-mode': AttractModeElement;
  }
}

function readNonNegativeNumber(value: string | null, fallback: number): number {
  if (value === null || value.trim() === '') return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}
