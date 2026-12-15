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
import { WakeLock } from '../drivers/wake-lock.js';
import { Display } from './display.js';
import { IdleTracker, isBlocked } from './idle.js';
import { SceneHost } from './scene-host.js';
import type {
  AttractEventMap,
  AttractLifecycleState,
  AttractScene,
  ReadonlySignal,
  SceneErrorPhase
} from './types.js';
export type * from './types.js';
export { loadImage } from './assets.js';

/** After this many failures in a row the idle timer stops re-arming */
const MAX_CONSECUTIVE_FAILURES = 3;

export class AttractModeElement extends HTMLElement {
  static get observedAttributes(): string[] {
    return ['timeout', 'fade-ms', 'disabled', 'ignore-media', 'template-id'];
  }

  private readonly _signal: ReadonlySignal<boolean>;
  private readonly display: Display;
  private templateRefreshPending = false;

  private scene: AttractScene | null = null;
  private readonly host = new SceneHost((phase, error, scene) =>
    this.reportSceneError(phase, error, scene)
  );
  private machine: LifecycleState = initialState;
  private readonly eventQueue: LifecycleEvent[] = [];
  private processing = false;
  private enterWaiters: Array<() => void> = [];
  private wakeRequest: Promise<void> | null = null;
  /** Scene failures since the last successful show or setScene() */
  private failureStreak = 0;
  private readonly idle = new IdleTracker();
  private exitTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly wakeLock = new WakeLock();

  private abortController: AbortController | null = null;

  private media: MediaDriver | null = null;

  constructor() {
    super();
    this.display = new Display(this);

    const element = this;
    this._signal = {
      get value(): boolean {
        return element.isActive;
      },
      subscribe(fn: (isActive: boolean) => void): () => void {
        const controller = new AbortController();
        const { signal } = controller;

        fn(element.isActive);
        element.addEventListener('attract:start', () => fn(true), { signal });
        element.addEventListener('attract:stop', () => fn(false), { signal });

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
    return isBlocked(this.disabled, this.hasAttribute('ignore-media'), this.media);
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
    this.idle.stop();
    this.abortController?.abort();
    this.abortController = null;
    this.display.forgetFocus();
    this.send({ type: 'disconnect' });
    this.media = null;
  }

  setScene(scene: AttractScene | null): void {
    this.scene = scene;
    const gaveUp = this.failureStreak >= MAX_CONSECUTIVE_FAILURES;
    this.failureStreak = 0; // a new scene deserves a fresh start
    this.send({ type: 'sceneChanged' });
    if (gaveUp) this.resetIdleTimer();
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
        this.host.unmount(this.display.current);
        break;
      case 'show':
        this.showStage();
        break;
      case 'hide':
        this.host.stopWatchingSize();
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
    this.host.watchSize(this.display.stage, (width, height) => {
      this.dispatchEvent(
        new CustomEvent('attract:resize', { bubbles: true, detail: { width, height } })
      );
    });
    this.display.show();
    this.dispatchEvent(
      new CustomEvent('attract:start', {
        bubbles: true,
        detail: { wakeLockAcquired: this.wakeLock.held }
      })
    );
  }

  private afterLeave(): void {
    this.idle.markActivity();
    this.wakeLock.release();
    this.wakeRequest = null;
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
      this.idle.stop();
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

    await this.host.mount(scene, this.display.stage, {
      timeoutMs: this.mountTimeout,
      onReady: () => {
        this.failureStreak = 0;
        this.send({ type: 'ready', ticket });
      },
      onFailed: () => {
        this.failureStreak += 1;
        if (this.failureStreak === MAX_CONSECUTIVE_FAILURES) {
          console.warn(
            `[attract-mode] Scene failed ${MAX_CONSECUTIVE_FAILURES} times in a row; ` +
              'idle entry is paused until setScene() or enter() succeeds.'
          );
        }
        this.send({ type: 'failed', ticket });
      }
    });
  }

  private reportSceneError(
    phase: SceneErrorPhase,
    error: unknown,
    scene: AttractScene | null
  ): void {
    console.error(`[attract-mode] Scene failed during ${phase}:`, error);
    this.dispatchEvent(
      new CustomEvent('attract:error', {
        bubbles: true,
        detail: { phase, error, scene, sceneName: scene?.constructor.name || null }
      })
    );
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
      if (this.idle.shouldRestart()) this.resetIdleTimer();
      return;
    }
    if (this.idle.hasMoved(x, y)) void this.exit();
  }

  private onVisibilityChange(hidden: boolean): void {
    this.dispatchEvent(
      new CustomEvent('attract:visibility', { bubbles: true, detail: { hidden } })
    );

    if (!hidden) {
      this.resetIdleTimer();
      return;
    }
    this.idle.stop();
    if (this.isActive) void this.exit();
  }

  resetIdleTimer(): void {
    this.idle.stop();
    if (
      !document.hidden &&
      !this._isBlocked &&
      this.isConnected &&
      this.failureStreak < MAX_CONSECUTIVE_FAILURES
    ) {
      this.idle.start(this.timeout, () => void this.enter());
    }
  }

  enter(): Promise<void> {
    if (this.isActive || document.hidden || this._isBlocked || !this.isConnected) {
      return Promise.resolve();
    }

    void this.display.stage;
    this.idle.forgetPointer();
    this.idle.stop();
    this.display.rememberFocus();

    const settled = new Promise<void>((resolve) => this.enterWaiters.push(resolve));
    let entering = true;
    // Opt-in: a website should normally let the visitor's screen sleep
    this.wakeRequest = this.hasAttribute('wake-lock')
      ? this.wakeLock.request(() => entering || this.isActive)
      : null;
    this.send({ type: 'enter' });
    entering = false;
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