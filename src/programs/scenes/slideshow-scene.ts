import { loadImage, type AttractScene } from '../../os/attract-mode.js';

export interface SlideshowSceneOptions {
  /** Image URLs to cycle through */
  images: string[];
  /** Display duration per slide in ms (default: 6000) */
  intervalMs?: number;
  /** Crossfade duration in ms (default: 1400) */
  fadeMs?: number;
  /** Max scale zoom factor for Ken Burns motion (default: 1.14) */
  maxScale?: number;
  /** Skip broken image URLs instead of failing mount (default: true) */
  skipBroken?: boolean;
}

export class SlideshowScene implements AttractScene {
  private readonly images: readonly string[];
  private readonly intervalMs: number;
  private readonly fadeMs: number;
  private readonly maxScale: number;
  private readonly skipBroken: boolean;

  private timer: ReturnType<typeof setInterval> | null = null;
  private activeAnimations = new Set<Animation>();
  private index = 0;

  constructor(options: SlideshowSceneOptions) {
    this.images = options.images;
    this.intervalMs = options.intervalMs ?? 6000;
    this.fadeMs = options.fadeMs ?? 1400;
    this.maxScale = options.maxScale ?? 1.14;
    this.skipBroken = options.skipBroken ?? true;
  }

  async mount(stage: HTMLElement, signal: AbortSignal): Promise<void> {
    if (this.images.length === 0) {
      throw new Error('SlideshowScene requires at least one image URL.');
    }

    this.index = 0;

    // 1. Preload & off-thread decode all images while honoring AbortSignal
    const results = await Promise.all(
      this.images.map(async (src) => {
        try {
          return await loadImage(src, signal);
        } catch (error) {
          if (signal.aborted || (error instanceof Error && error.name === 'AbortError')) {
            throw error;
          }
          if (!this.skipBroken) throw error;
          console.warn(`[SlideshowScene] Skipping unreachable image: ${src}`, error);
          return null;
        }
      })
    );

    if (signal.aborted) return;

    const slides = results.filter((img): img is HTMLImageElement => img !== null);
    if (slides.length === 0) {
      throw new Error('SlideshowScene failed to load any valid images.');
    }

    // 2. Inject Shadow DOM scoped styles
    const style = document.createElement('style');
    style.textContent = `
      .ss-root {
        position: relative;
        width: 100%;
        height: 100%;
        overflow: hidden;
        background: #000;
      }
      .ss-slide {
        position: absolute;
        inset: -8%;
        width: 116%;
        height: 116%;
        object-fit: cover;
        opacity: 0;
        will-change: transform, opacity;
        pointer-events: none;
        user-select: none;
      }
    `;

    const root = document.createElement('div');
    root.className = 'ss-root';

    slides.forEach((img, i) => {
      img.className = 'ss-slide';
      img.alt = '';
      img.style.opacity = i === 0 ? '1' : '0';
      root.appendChild(img);
    });

    stage.append(style, root);

    // 3. Animate first slide immediately
    this.animateKenBurns(slides[0]);

    // 4. Crossfade & animate subsequent slides on interval
    if (slides.length > 1) {
      this.timer = setInterval(() => {
        if (signal.aborted) return;

        const current = slides[this.index];
        this.index = (this.index + 1) % slides.length;
        const next = slides[this.index];

        this.crossfade(current, next);
        this.animateKenBurns(next);
      }, this.intervalMs);
    }
  }

  unmount(stage: HTMLElement): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }

    for (const anim of this.activeAnimations) {
      anim.cancel();
    }
    this.activeAnimations.clear();

    stage.replaceChildren();
  }

  private crossfade(outgoing: HTMLImageElement, incoming: HTMLImageElement): void {
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion) {
      outgoing.style.opacity = '0';
      incoming.style.opacity = '1';
      return;
    }

    const outAnim = outgoing.animate(
      [{ opacity: 1 }, { opacity: 0 }],
      { duration: this.fadeMs, easing: 'ease-in-out', fill: 'forwards' }
    );

    const inAnim = incoming.animate(
      [{ opacity: 0 }, { opacity: 1 }],
      { duration: this.fadeMs, easing: 'ease-in-out', fill: 'forwards' }
    );

    this.trackAnimation(outAnim);
    this.trackAnimation(inAnim);
  }

  private animateKenBurns(img: HTMLImageElement): void {
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion) return;

    const shiftX = (Math.random() - 0.5) * 5; // -2.5% to +2.5%
    const shiftY = (Math.random() - 0.5) * 5;

    const anim = img.animate(
      [
        { transform: 'scale(1.01) translate(0%, 0%)' },
        { transform: `scale(${this.maxScale}) translate(${shiftX.toFixed(2)}%, ${shiftY.toFixed(2)}%)` }
      ],
      {
        duration: this.intervalMs + this.fadeMs,
        easing: 'ease-out',
        fill: 'forwards'
      }
    );

    this.trackAnimation(anim);
  }

  private trackAnimation(anim: Animation): void {
    this.activeAnimations.add(anim);
    anim.onfinish = () => {
      this.activeAnimations.delete(anim);
    };
    anim.oncancel = () => {
      this.activeAnimations.delete(anim);
    };
  }
}