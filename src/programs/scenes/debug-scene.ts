import type { AttractScene } from '../../os/attract-mode.js';

export interface DebugSceneOptions {
  title?: string;
  accentColor?: string;
  showGrid?: boolean;
}

export class DebugScene implements AttractScene {
  private readonly title: string;
  private readonly accentColor: string;
  private readonly showGrid: boolean;

  private dimensionsEl: HTMLDivElement | null = null;
  private metaEl: HTMLDivElement | null = null;
  private timerEl: HTMLDivElement | null = null;
  private timerInterval: ReturnType<typeof setInterval> | null = null;
  private mountedAt = 0;

  constructor(options: DebugSceneOptions = {}) {
    this.title = options.title ?? 'ATTRACT STAGE READY';
    this.accentColor = options.accentColor ?? '#00d2ff';
    this.showGrid = options.showGrid ?? true;
  }

  mount(stage: HTMLElement): void {
    this.mountedAt = performance.now();

    const container = document.createElement('div');
    container.style.cssText = `
      width: 100%;
      height: 100%;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 8px;
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      color: #a0a0a0;
      user-select: none;
      ${
        this.showGrid
          ? `background-image:
               linear-gradient(to right, rgba(255,255,255,0.04) 1px, transparent 1px),
               linear-gradient(to bottom, rgba(255,255,255,0.04) 1px, transparent 1px);
             background-size: 40px 40px;`
          : ''
      }
    `;

    const heading = document.createElement('div');
    heading.textContent = this.title;
    heading.style.cssText = `
      color: ${this.accentColor};
      font-size: 1.25rem;
      font-weight: 600;
      letter-spacing: 0.08em;
    `;

    const dimensions = document.createElement('div');
    dimensions.style.cssText = 'font-size: 1.1rem; color: #f0f0f0;';

    const meta = document.createElement('div');
    meta.style.cssText = 'font-size: 0.85rem; color: #777;';

    const timer = document.createElement('div');
    timer.style.cssText = 'font-size: 0.8rem; color: #555; margin-top: 4px;';
    timer.textContent = 'Uptime: 0.0s';

    container.append(heading, dimensions, meta, timer);
    stage.appendChild(container);

    this.dimensionsEl = dimensions;
    this.metaEl = meta;
    this.timerEl = timer;

    this.timerInterval = setInterval(() => {
      if (!this.timerEl) return;
      const elapsed = ((performance.now() - this.mountedAt) / 1000).toFixed(1);
      this.timerEl.textContent = `Uptime: ${elapsed}s`;
    }, 100);
  }

  resize(width: number, height: number): void {
    if (!this.dimensionsEl || !this.metaEl) return;

    const w = Math.round(width);
    const h = Math.round(height);
    const dpr = window.devicePixelRatio || 1;
    const ratio = h > 0 ? (w / h).toFixed(2) : '0.00';

    this.dimensionsEl.textContent = `${w} × ${h} px`;
    this.metaEl.textContent = `DPR: ${dpr}x · Aspect: ${ratio}`;
  }

  unmount(stage: HTMLElement): void {
    if (this.timerInterval) {
      clearInterval(this.timerInterval);
      this.timerInterval = null;
    }
    this.dimensionsEl = null;
    this.metaEl = null;
    this.timerEl = null;
    stage.replaceChildren();
  }
}