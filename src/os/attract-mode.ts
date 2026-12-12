import {
  initialState,
  transition,
  type Effect,
  type LifecycleEvent,
  type LifecycleState
} from './lifecycle.js';

export { loadImage } from './assets.js';

export interface AttractScene {
  mount(stage: HTMLElement, signal: AbortSignal): void | Promise<void>;
  resize?(width: number, height: number): void;
  unmount(stage: HTMLElement): void;
}

export interface ReadonlySignal<T> {
  readonly value: T;
  subscribe(fn: (value: T) => void): () => void;
}

export type SceneErrorPhase = 'mount' | 'resize' | 'unmount';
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

const DEFAULT_TEMPLATE_ID = 'attract-mode-template';
const DEFAULT_STAGE_MARKUP = `
  <style>
    :host {
      --fade-duration: 600ms;
      position: fixed;
      inset: 0;
      background: var(--attract-background, transparent);
      z-index: 9999;
      opacity: 0;
      visibility: hidden;
      pointer-events: none;
      transition: opacity var(--fade-duration) ease, visibility 0s linear var(--fade-duration);
      overflow: hidden;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    :host(.active) {
      opacity: 1;
      visibility: visible;
      pointer-events: auto;
      cursor: none;
      transition: opacity var(--fade-duration) ease, visibility 0s linear 0s;
    }
    @media (prefers-reduced-motion: reduce) {
      :host, :host(.active) { transition: none; }
    }
    #stage {
      position: relative;
      width: 100%;
      height: 100%;
      display: flex;
      align-items: center;
      justify-content: center;
      outline: none;
    }
  </style>
  <div id="stage" part="stage" tabindex="-1" role="region" aria-label="Ambient Attract Screen"></div>
`;

export class AttractModeElement extends HTMLElement {
  static get observedAttributes(): string[] {
    return ['timeout', 'fade-ms', 'disabled', 'ignore-media', 'template-id'];
  }

  private readonly _signal: ReadonlySignal<boolean>;
  private stage: HTMLDivElement | null = null;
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
  private wakeLock: WakeLockSentinel | null = null;
  private lastPointer: { x: number; y: number } | null = null;
  private lastActivityCheck = 0;

  private abortController: AbortController | null = null;
  private mountAbortController: AbortController | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private lastSize = { width: 0, height: 0 };

  private previousFocus: HTMLElement | null = null;
  private activeMedia = new Set<HTMLMediaElement>();
  private isIframeFocused = false;

  constructor() {
    super();
    this.attachShadow({ mode: 'open' });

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

  private _ensureStage(): HTMLDivElement {
    if (this.stage) return this.stage;

    const shadow = this.shadowRoot;
    if (!shadow) {
      throw new Error('[attract-mode] Shadow root unavailable');
    }

    const templateId = this.getAttribute('template-id') || DEFAULT_TEMPLATE_ID;
    const tpl = document.getElementById(templateId);
    shadow.replaceChildren(
      tpl instanceof HTMLTemplateElement
        ? tpl.content.cloneNode(true)
        : this.createDefaultStage()
    );

    const stageEl = shadow.getElementById('stage');
    if (!(stageEl instanceof HTMLDivElement)) {
      throw new Error(`[attract-mode] Missing #stage element inside #${templateId}`);
    }

    this.stage = stageEl;
    return stageEl;
  }

  private createDefaultStage(): DocumentFragment {
    const template = document.createElement('template');
    template.innerHTML = DEFAULT_STAGE_MARKUP;
    return template.content.cloneNode(true) as DocumentFragment;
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
    if (!this.hasAttribute('ignore-media')) {
      for (const media of this.activeMedia) {
        if (!media.isConnected || media.paused || media.ended) {
          this.activeMedia.delete(media);
        }
      }
    }
    const mediaBlocked = !this.hasAttribute('ignore-media') && this.activeMedia.size > 0;
    return this.disabled || mediaBlocked || this.isIframeFocused;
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
      const duration = readNonNegativeNumber(newVal, 600);
      this.style.setProperty('--fade-duration', `${duration}ms`);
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
    this._ensureStage();
    this.style.setProperty('--fade-duration', `${this.fadeMs}ms`);
    this.abortController = new AbortController();
    this.send({ type: 'connect' });
    this._bindEvents();
    this.scanExistingMedia();
    this.resetIdleTimer();
  }

  disconnectedCallback(): void {
    if (this.idleTimer !== null) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
    this.abortController?.abort();
    this.abortController = null;
    this.previousFocus = null;
    this.send({ type: 'disconnect' });
    this.activeMedia.clear();
    this.isIframeFocused = false;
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
        this.classList.remove('active');
        break;
      case 'startExitTimer': {
        const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        this.exitTimer = setTimeout(() => {
          this.exitTimer = null;
          this.send({ type: 'exitDone' });
        }, reduced ? 0 : this.fadeMs + 50);
        break;
      }
      case 'cancelExitTimer':
        if (this.exitTimer !== null) clearTimeout(this.exitTimer);
        this.exitTimer = null;
        break;
    }
  }

  private showStage(): void {
    this._startObservingResize();
    this.classList.add('active');
    this._ensureStage().focus({ preventScroll: true });
    this.dispatchEvent(
      new CustomEvent('attract:start', {
        bubbles: true,
        detail: { wakeLockAcquired: this.wakeLock !== null }
      })
    );
  }

  private afterLeave(): void {
    this.lastActivityCheck = performance.now();
    this.releaseWakeLock();
    this.resetIdleTimer();

    const focusTarget = this.previousFocus;
    this.previousFocus = null;
    this.dispatchEvent(new CustomEvent('attract:stop', { bubbles: true, detail: null }));
    if (focusTarget?.isConnected) focusTarget.focus({ preventScroll: true });
  }

  private refreshTemplate(): void {
    const { phase } = this.machine;
    if (!this.templateRefreshPending || (phase !== 'idle' && phase !== 'disconnected')) return;
    this.templateRefreshPending = false;
    this.stage = null;
    this.shadowRoot?.replaceChildren();
  }

  private async requestWakeLock(): Promise<void> {
    if (!('wakeLock' in navigator) || !navigator.wakeLock) return;
    try {
      const sentinel = await navigator.wakeLock.request('screen');
      if (!this.isActive || this.wakeLock) {
        await sentinel.release();
        return;
      }
      this.wakeLock = sentinel;
    } catch {
      // Battery saver or permission policy may refuse the lock
    }
  }

  private releaseWakeLock(): void {
    const lock = this.wakeLock;
    this.wakeLock = null;
    if (lock) void lock.release().catch(() => {});
  }

  private scanExistingMedia(): void {
    this.activeMedia.clear();
    const root = this.getRootNode();
    const searchRoot: Document | ShadowRoot =
      root instanceof Document || root instanceof ShadowRoot ? root : document;

    searchRoot.querySelectorAll('video, audio').forEach((el) => {
      if (el instanceof HTMLMediaElement && !el.paused && !el.ended) {
        this.activeMedia.add(el);
      }
    });

    this._syncBlockedState();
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

    const stage = this._ensureStage();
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
      await scene.mount(stage, signal);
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
    if (!this.stage) return;

    try {
      scene?.unmount(this.stage);
    } catch (error) {
      this._reportSceneError('unmount', error, scene);
    } finally {
      this.stage.replaceChildren();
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
    if (this.resizeObserver || typeof ResizeObserver === 'undefined') return;
    const stage = this._ensureStage();

    this.resizeObserver = new ResizeObserver((entries) => {
      if (!this.isActive || entries.length === 0) return;
      const { width, height } = entries[0].contentRect;
      if (width === this.lastSize.width && height === this.lastSize.height) return;

      this.lastSize = { width, height };
      try {
        this.mountedScene?.resize?.(width, height);
      } catch (error) {
        this._reportSceneError('resize', error);
      }

      this.dispatchEvent(
        new CustomEvent('attract:resize', {
          bubbles: true,
          detail: { width, height }
        })
      );
    });

    this.resizeObserver.observe(stage);
  }

  private _stopObservingResize(): void {
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.lastSize = { width: 0, height: 0 };
  }

  private _bindEvents(): void {
    if (!this.abortController) return;
    const { signal } = this.abortController;

    window.addEventListener(
      'pointermove',
      (e: PointerEvent) => {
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
          this.lastPointer = { x: e.clientX, y: e.clientY };
          return;
        }

        const distance = Math.hypot(
          e.clientX - this.lastPointer.x,
          e.clientY - this.lastPointer.y
        );
        if (distance > 10) {
          void this.exit();
        }
      },
      { passive: true, signal }
    );

    (['pointerdown', 'keydown', 'wheel'] as const).forEach((evt) => {
      window.addEventListener(
        evt,
        () => {
          if (this._isBlocked) return;
          if (this.isActive) {
            void this.exit();
          }
          this.resetIdleTimer();
        },
        { passive: true, signal }
      );
    });

    document.addEventListener(
      'visibilitychange',
      () => {
        this.dispatchEvent(
          new CustomEvent('attract:visibility', {
            bubbles: true,
            detail: { hidden: document.hidden }
          })
        );

        if (document.hidden) {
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
      },
      { signal }
    );

    document.addEventListener(
      'play',
      (e) => {
        if (e.target instanceof HTMLMediaElement) {
          this.activeMedia.add(e.target);
          this._syncBlockedState();
        }
      },
      { capture: true, signal }
    );

    (['pause', 'ended', 'emptied'] as const).forEach((evt) => {
      document.addEventListener(
        evt,
        (e) => {
          if (e.target instanceof HTMLMediaElement && this.activeMedia.delete(e.target)) {
            this._syncBlockedState();
          }
        },
        { capture: true, signal }
      );
    });

    window.addEventListener(
      'blur',
      () => {
        if (document.activeElement instanceof HTMLIFrameElement) {
          this.isIframeFocused = true;
          this._syncBlockedState();
        }
      },
      { signal }
    );

    window.addEventListener(
      'focus',
      () => {
        if (this.isIframeFocused) {
          this.isIframeFocused = false;
          this._syncBlockedState();
        }
      },
      { signal }
    );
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

    this._ensureStage();
    this.lastPointer = null;
    if (this.idleTimer !== null) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
    this.previousFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const settled = new Promise<void>((resolve) => this.enterWaiters.push(resolve));
    this.wakeRequest = this.requestWakeLock();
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
