import type { AttractScene } from '../../os/attract-mode.js';
import { clamp } from '../../lib/math.js';
// import { loadImage } from '../../os/assets.js';

export interface SlidePlayerSceneOptions {
  /** Base scene that renders the slide player markup into stage */
  innerScene: AttractScene;
  /** Autoplay interval in ms (set <= 0 to disable autoplay; default: 5000) */
  autoplayMs?: number;
  /** Slide selector (default: '[data-slideplayer-slide]') */
  slideSelector?: string;
  /** Stage selector for swipe gestures (default: '[data-slideplayer-stage]') */
  stageSelector?: string;
  /** Previous button selector (default: '[data-slideplayer-prev]') */
  prevSelector?: string;
  /** Next button selector (default: '[data-slideplayer-next]') */
  nextSelector?: string;
  /** Bullets container selector (default: '[data-slideplayer-bullets]') */
  bulletsSelector?: string;
  /** Individual bullet selector (default: '[data-slideplayer-bullet]') */
  bulletSelector?: string;
  /** Active class applied to current bullet (default: 'active') */
  activeClass?: string;
}

export class SlidePlayerScene implements AttractScene {
  private static readonly SWIPE_THRESHOLD_PX = 36;
  private static readonly SWIPE_OFF_AXIS_THRESHOLD_PX = 24;
  private static readonly PROGRESS_PROPERTY = '--slideplayer-progress';
  private static readonly PROGRESS_WIDTH_PROPERTY = '--slideplayer-progress-width';
  private static readonly PROGRESS_DURATION_PROPERTY = '--slideplayer-progress-duration';

  private readonly innerScene: AttractScene;
  private readonly options: Required<Omit<SlidePlayerSceneOptions, 'innerScene'>>;

  private stage: HTMLElement | null = null;
  private swipeStage: HTMLElement | null = null;
  private slides: HTMLElement[] = [];
  private bullets: HTMLButtonElement[] = [];
  private index = 0;

  private autoplayTimer: ReturnType<typeof setTimeout> | null = null;
  private autoplayStartTime = 0;
  private autoplayRemainingMs = 0;
  private held = false;       // paused by the app, e.g. during standby
  private tabHidden = false;

  private controlAbortController: AbortController | null = null;
  private swipePointerId: number | null = null;
  private swipeStartX = 0;
  private swipeStartY = 0;

  constructor(options: SlidePlayerSceneOptions) {
    this.innerScene = options.innerScene;
    this.options = {
      autoplayMs: options.autoplayMs ?? 5000,
      slideSelector: options.slideSelector ?? '[data-slideplayer-slide]',
      stageSelector: options.stageSelector ?? '[data-slideplayer-stage]',
      prevSelector: options.prevSelector ?? '[data-slideplayer-prev]',
      nextSelector: options.nextSelector ?? '[data-slideplayer-next]',
      bulletsSelector: options.bulletsSelector ?? '[data-slideplayer-bullets]',
      bulletSelector: options.bulletSelector ?? '[data-slideplayer-bullet]',
      activeClass: options.activeClass ?? 'active',
    };
    this.autoplayRemainingMs = this.options.autoplayMs;
  }

  async mount(stage: HTMLElement, signal: AbortSignal): Promise<void> {
    this.stage = stage;
    this.tabHidden = document.hidden;
    this.autoplayRemainingMs = this.options.autoplayMs;

    await this.innerScene.mount(stage, signal);
    if (signal.aborted || !this.stage) return;

    this.swipeStage = this.stage.querySelector<HTMLElement>(this.options.stageSelector);
    this.slides = Array.from(this.stage.querySelectorAll<HTMLElement>(this.options.slideSelector));
    this.bullets = this.collectBullets();
    this.index = this.readInitialIndex();

    this.render();
    this.bindControls(signal);
    this.syncAutoplay();
  }

  /** Stops autoplay, keeping the slide and the time it had left */
  pause(): void {
    this.held = true;
    this.syncAutoplay();
  }

  /** Continues after pause(), unless the tab is still hidden */
  resume(): void {
    this.held = false;
    this.syncAutoplay();
  }

  private get paused(): boolean {
    return this.held || this.tabHidden;
  }

  resize(width: number, height: number): void {
    this.innerScene.resize?.(width, height);
  }

  unmount(stage: HTMLElement): void {
    this.clearAutoplay();
    this.controlAbortController?.abort();
    this.controlAbortController = null;
    this.resetBulletProgress();
    this.resetSwipeState();

    this.slides = [];
    this.bullets = [];
    this.swipeStage = null;
    this.stage = null;
    this.index = 0;
    this.tabHidden = false;
    this.autoplayRemainingMs = this.options.autoplayMs;

    this.innerScene.unmount(stage);
  }

  private collectBullets(): HTMLButtonElement[] {
    if (!this.stage) return [];
    const bulletsRoot = this.stage.querySelector<HTMLElement>(this.options.bulletsSelector);
    if (!bulletsRoot) return [];
    return Array.from(bulletsRoot.querySelectorAll<HTMLButtonElement>(this.options.bulletSelector));
  }

  private readInitialIndex(): number {
    const activeIndex = this.slides.findIndex((slide) => slide.getAttribute('aria-hidden') === 'false');
    if (activeIndex !== -1) return activeIndex;

    const visibleIndex = this.slides.findIndex((slide) => !slide.hidden);
    return Math.max(0, visibleIndex);
  }

  private bindControls(parentSignal: AbortSignal): void {
    if (!this.stage) return;

    this.controlAbortController?.abort();
    this.controlAbortController = new AbortController();
    const { signal } = this.controlAbortController;

    const onParentAbort = () => this.controlAbortController?.abort();
    parentSignal.addEventListener('abort', onParentAbort, { once: true, signal });

    const prevButton = this.stage.querySelector<HTMLElement>(this.options.prevSelector);
    prevButton?.addEventListener('click', () => this.prev(true), { signal });

    const nextButton = this.stage.querySelector<HTMLElement>(this.options.nextSelector);
    nextButton?.addEventListener('click', () => this.next(true), { signal });

    this.bullets.forEach((button, idx) => {
      button.addEventListener('click', () => this.goTo(idx, true), { signal });
    });

    this.stage.addEventListener(
      'keydown',
      (event: KeyboardEvent) => {
        if (this.paused || this.slides.length <= 1 || shouldIgnoreKeydown(event)) return;
        if (event.key === 'ArrowLeft') {
          event.preventDefault();
          this.prev(true);
        } else if (event.key === 'ArrowRight') {
          event.preventDefault();
          this.next(true);
        }
      },
      { signal }
    );

    document.addEventListener(
      'visibilitychange',
      () => {
        this.tabHidden = document.hidden;
        this.syncAutoplay();
      },
      { signal }
    );

    if (this.swipeStage) {
      this.swipeStage.addEventListener(
        'pointerdown',
        (event: PointerEvent) => {
          if (this.paused || this.slides.length <= 1) return;
          if (typeof event.button === 'number' && event.button !== 0) return;

          this.swipePointerId = event.pointerId;
          this.swipeStartX = event.clientX;
          this.swipeStartY = event.clientY;

          if (typeof this.swipeStage?.setPointerCapture === 'function') {
            try {
              this.swipeStage.setPointerCapture(event.pointerId);
            } catch {
              // Best-effort pointer capture
            }
          }
        },
        { passive: true, signal }
      );

      this.swipeStage.addEventListener(
        'pointerup',
        (event: PointerEvent) => {
          if (this.swipePointerId === null || event.pointerId !== this.swipePointerId) return;
          releasePointerCapture(this.swipeStage, event.pointerId);
          this.handleSwipeDelta(event.clientX - this.swipeStartX, event.clientY - this.swipeStartY);
        },
        { passive: true, signal }
      );

      this.swipeStage.addEventListener(
        'pointercancel',
        (event: PointerEvent) => {
          releasePointerCapture(this.swipeStage, event.pointerId);
          this.resetSwipeState();
        },
        { passive: true, signal }
      );

      this.swipeStage.addEventListener(
        'touchstart',
        (event: TouchEvent) => {
          if (this.paused || this.slides.length <= 1) return;
          const touch = event.changedTouches[0];
          if (!touch) return;
          this.swipePointerId = -1;
          this.swipeStartX = touch.clientX;
          this.swipeStartY = touch.clientY;
        },
        { passive: true, signal }
      );

      this.swipeStage.addEventListener(
        'touchend',
        (event: TouchEvent) => {
          if (this.swipePointerId !== -1) return;
          const touch = event.changedTouches[0];
          if (!touch) return;
          this.handleSwipeDelta(touch.clientX - this.swipeStartX, touch.clientY - this.swipeStartY);
        },
        { passive: true, signal }
      );

      this.swipeStage.addEventListener('touchcancel', () => this.resetSwipeState(), {
        passive: true,
        signal,
      });
    }
  }

  private next(manual = false): void {
    if (this.slides.length === 0) return;
    this.index = (this.index + 1) % this.slides.length;
    this.render();
    if (manual) this.resetAutoplay();
  }

  private prev(manual = false): void {
    if (this.slides.length === 0) return;
    this.index = (this.index - 1 + this.slides.length) % this.slides.length;
    this.render();
    if (manual) this.resetAutoplay();
  }

  private goTo(index: number, manual = false): void {
    if (this.slides.length === 0) return;
    this.index = Math.max(0, Math.min(index, this.slides.length - 1));
    this.render();
    if (manual) this.resetAutoplay();
  }

  private render(): void {
    for (let i = 0; i < this.slides.length; i += 1) {
      const isActive = i === this.index;
      const slide = this.slides[i];
      slide.hidden = !isActive;
      slide.setAttribute('aria-hidden', String(!isActive));
      slide.classList.toggle('is-active', isActive);
    }

    for (let i = 0; i < this.bullets.length; i += 1) {
      const isActive = i === this.index;
      const bullet = this.bullets[i];
      bullet.classList.toggle(this.options.activeClass, isActive);
      bullet.setAttribute('aria-current', isActive ? 'true' : 'false');
    }

    this.resetBulletProgress();
    if (this.paused && this.autoplayTimer === null && this.options.autoplayMs > 0 && this.slides.length > 1) {
      this.freezeBulletProgress();
    }
  }

  private scheduleNextAutoplay(waitMs: number): void {
    this.clearAutoplay();
    this.autoplayStartTime = performance.now();
    this.autoplayRemainingMs = waitMs;
    this.startBulletProgress(waitMs);

    this.autoplayTimer = setTimeout(() => {
      this.next(false);
      this.scheduleNextAutoplay(this.options.autoplayMs);
    }, waitMs);
  }

  private resetAutoplay(): void {
    this.autoplayRemainingMs = this.options.autoplayMs;
    if (this.autoplayTimer !== null && !this.paused) {
      this.scheduleNextAutoplay(this.options.autoplayMs);
    }
  }

  private syncAutoplay(): void {
    if (this.options.autoplayMs <= 0 || !this.stage || this.slides.length <= 1) {
      this.clearAutoplay();
      this.resetBulletProgress();
      return;
    }

    if (this.paused) {
      if (this.autoplayTimer !== null) {
        const elapsed = performance.now() - this.autoplayStartTime;
        this.autoplayRemainingMs = Math.max(0, this.autoplayRemainingMs - elapsed);
        this.clearAutoplay();
      }
      this.freezeBulletProgress();
      return;
    }

    if (this.autoplayTimer !== null) return;
    this.scheduleNextAutoplay(
      this.autoplayRemainingMs > 0 ? this.autoplayRemainingMs : this.options.autoplayMs
    );
  }

  private clearAutoplay(): void {
    if (this.autoplayTimer !== null) {
      clearTimeout(this.autoplayTimer);
      this.autoplayTimer = null;
    }
  }

  private startBulletProgress(waitMs: number): void {
    if (this.bullets.length === 0 || this.options.autoplayMs <= 0 || this.slides.length <= 1) return;
    const activeBullet = this.bullets[this.index];
    if (!activeBullet) return;

    const safeWaitMs = Math.max(0, waitMs);
    const startProgress = clamp(1 - safeWaitMs / this.options.autoplayMs, 0, 1);

    this.setBulletProgress(activeBullet, startProgress, 0);
    activeBullet.getBoundingClientRect();
    this.setBulletProgress(activeBullet, 1, safeWaitMs);
  }

  private freezeBulletProgress(): void {
    if (this.bullets.length === 0 || this.options.autoplayMs <= 0 || this.slides.length <= 1) return;
    const activeBullet = this.bullets[this.index];
    if (!activeBullet) return;

    const progress = clamp(
      (this.options.autoplayMs - this.autoplayRemainingMs) / this.options.autoplayMs,
      0,
      1
    );
    this.setBulletProgress(activeBullet, progress, 0);
  }

  private resetBulletProgress(): void {
    for (const bullet of this.bullets) {
      this.setBulletProgress(bullet, 0, 0);
    }
  }

  private setBulletProgress(button: HTMLButtonElement, progress: number, durationMs: number): void {
    const safeProgress = clamp(progress, 0, 1);
    setStyleProperty(button, SlidePlayerScene.PROGRESS_PROPERTY, String(safeProgress));
    setStyleProperty(button, SlidePlayerScene.PROGRESS_WIDTH_PROPERTY, `${safeProgress * 100}%`);
    setStyleProperty(
      button,
      SlidePlayerScene.PROGRESS_DURATION_PROPERTY,
      `${Math.max(0, durationMs)}ms`
    );
  }

  private resetSwipeState(): void {
    this.swipePointerId = null;
    this.swipeStartX = 0;
    this.swipeStartY = 0;
  }

  private handleSwipeDelta(deltaX: number, deltaY: number): void {
    this.resetSwipeState();
    if (Math.abs(deltaX) < SlidePlayerScene.SWIPE_THRESHOLD_PX) return;
    if (Math.abs(deltaY) > SlidePlayerScene.SWIPE_OFF_AXIS_THRESHOLD_PX) return;
    if (Math.abs(deltaY) > Math.abs(deltaX) * 0.7) return;

    if (deltaX < 0) {
      this.next(true);
    } else {
      this.prev(true);
    }
  }
}

function shouldIgnoreKeydown(event: KeyboardEvent): boolean {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) {
    return true;
  }
  const target = event.target;
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tagName = target.tagName;
  return tagName === 'INPUT' || tagName === 'TEXTAREA' || tagName === 'SELECT';
}

function releasePointerCapture(target: HTMLElement | null, pointerId: number): void {
  if (
    !target ||
    typeof target.hasPointerCapture !== 'function' ||
    typeof target.releasePointerCapture !== 'function' ||
    !target.hasPointerCapture(pointerId)
  ) {
    return;
  }
  try {
    target.releasePointerCapture(pointerId);
  } catch {
    // Ignore if already released
  }
}

function setStyleProperty(node: HTMLElement, name: string, value: string): void {
  node.style.setProperty(name, value);
}