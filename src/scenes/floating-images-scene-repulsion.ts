import type { AttractScene } from '../os/attract-mode.js';

interface MotionItem {
  el: HTMLElement;
  x: number;
  y: number;
  vx: number;
  vy: number;
  width: number;
  height: number;
  speedMultiplier: number;
  renderedX: number;
  renderedY: number;
}

export interface FloatingImagesSceneOptions {
  /** Base scene providing HTML markup containing [data-floating-item] elements */
  innerScene: AttractScene;
  /** CSS selector for floating items inside the stage (default: '[data-floating-item]') */
  itemSelector?: string;
  /** Base movement speed in px/sec (default: 46) */
  baseSpeed?: number;
  /** Pointer hover behavior on floating items (default: 'none') */
  hoverBehavior?: 'none' | 'slow' | 'pause';
  /** Speed multiplier when hoverBehavior is 'slow' (default: 0.2) */
  hoverSlowMultiplier?: number;
  /** Initial placement distribution (default: 'gaussian') */
  initialDistribution?: 'gaussian' | 'random';
  /** Extra padding around item bounds that triggers a gentle nudge (default: 28) */
  repulsionPadding?: number;
  /** Strength of the soft steering nudge in px/sec^2 feel (default: 36) */
  repulsionStrength?: number;
}

export class FloatingImagesScene implements AttractScene {
  private readonly innerScene: AttractScene;
  private readonly itemSelector: string;
  private readonly baseSpeed: number;
  private readonly hoverBehavior: 'none' | 'slow' | 'pause';
  private readonly hoverSlowMultiplier: number;
  private readonly initialDistribution: 'gaussian' | 'random';
  private readonly repulsionPadding: number;
  private readonly repulsionStrength: number;

  private stage: HTMLElement | null = null;
  private items: MotionItem[] = [];
  private hoveredItem: HTMLElement | null = null;
  private bounds = { width: 0, height: 0 };
  private rafId: number | null = null;
  private lastTime = 0;

  constructor(options: FloatingImagesSceneOptions) {
    this.innerScene = options.innerScene;
    this.itemSelector = options.itemSelector ?? '[data-floating-item]';
    this.baseSpeed = options.baseSpeed ?? 46;
    this.hoverBehavior = options.hoverBehavior ?? 'none';
    this.hoverSlowMultiplier = options.hoverSlowMultiplier ?? 0.2;
    this.initialDistribution = options.initialDistribution ?? 'gaussian';
    this.repulsionPadding = options.repulsionPadding ?? 28;
    this.repulsionStrength = options.repulsionStrength ?? 36;
  }

  async mount(stage: HTMLElement, signal: AbortSignal): Promise<void> {
    this.stage = stage;
    this.items = [];
    this.hoveredItem = null;

    await this.innerScene.mount(stage, signal);
    if (signal.aborted) return;

    const nodes = Array.from(stage.querySelectorAll<HTMLElement>(this.itemSelector));
    if (nodes.length === 0) return;

    for (const node of nodes) {
      node.style.position = 'absolute';
      node.style.left = '0';
      node.style.top = '0';
      node.style.visibility = 'hidden';
    }

    const rect = stage.getBoundingClientRect();
    this.bounds = {
      width: rect.width || window.innerWidth,
      height: rect.height || window.innerHeight
    };

    this.items = this.initItems(nodes, this.bounds);

    for (const item of this.items) {
      this.renderItem(item, true);
      item.el.style.visibility = 'visible';
    }

    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return;
    }

    this.lastTime = performance.now();
    this.rafId = requestAnimationFrame(this.tick);
  }

  resize(width: number, height: number): void {
    this.innerScene.resize?.(width, height);
    if (!width || !height) return;

    this.bounds = { width, height };
    for (const item of this.items) {
      const rect = item.el.getBoundingClientRect();
      item.width = Math.max(28, Math.round(rect.width || item.width));
      item.height = Math.max(28, Math.round(rect.height || item.height));
      item.x = clamp(item.x, 0, Math.max(0, width - item.width));
      item.y = clamp(item.y, 0, Math.max(0, height - item.height));
      this.renderItem(item, true);
    }
  }

  unmount(stage: HTMLElement): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }

    for (const item of this.items) {
      item.el.removeEventListener('pointerenter', this.onItemPointerEnter);
      item.el.removeEventListener('pointerleave', this.onItemPointerLeave);
    }

    this.items = [];
    this.hoveredItem = null;
    this.stage = null;
    this.innerScene.unmount(stage);
  }

  private readonly tick = (now: number): void => {
    if (!this.stage || this.items.length === 0) return;

    const dt = Math.min(Math.max(0, (now - this.lastTime) / 1000), 0.05);
    this.lastTime = now;

    // Phase 1: Math & layout reads only
    this.stepPhysics(dt);

    // Phase 2: Compositor transform writes only
    for (const item of this.items) {
      this.renderItem(item);
    }

    this.rafId = requestAnimationFrame(this.tick);
  };

  private stepPhysics(dt: number): void {
    const { width, height } = this.bounds;

    // Soft item-to-item steering nudge
    if (this.repulsionStrength > 0 && this.items.length > 1) {
      for (let i = 0; i < this.items.length; i += 1) {
        const a = this.items[i];
        const ax = a.x + a.width * 0.5;
        const ay = a.y + a.height * 0.5;
        const radiusA = Math.min(a.width, a.height) * 0.5;

        for (let j = i + 1; j < this.items.length; j += 1) {
          const b = this.items[j];
          const bx = b.x + b.width * 0.5;
          const by = b.y + b.height * 0.5;
          const radiusB = Math.min(b.width, b.height) * 0.5;

          const minDist = radiusA + radiusB + this.repulsionPadding;
          const dx = ax - bx;
          const dy = ay - by;
          const dist = Math.hypot(dx, dy);

          if (dist > 0.001 && dist < minDist) {
            const overlapRatio = (minDist - dist) / minDist;
            const nx = dx / dist;
            const ny = dy / dist;
            const push = overlapRatio * overlapRatio * this.repulsionStrength * dt;

            a.vx += nx * push;
            a.vy += ny * push;
            b.vx -= nx * push;
            b.vy -= ny * push;
          }
        }
      }
    }

    for (const item of this.items) {
      const targetMult = this.getItemSpeedMultiplier(item.el);
      const lerp = Math.min(1, dt * 10);
      item.speedMultiplier += (targetMult - item.speedMultiplier) * lerp;

      // Gently normalize speed back toward base speed so nudges stay calm
      const currentSpeed = Math.hypot(item.vx, item.vy);
      if (currentSpeed > 0.001) {
        const desiredSpeed = Math.max(this.baseSpeed * 0.5, Math.min(this.baseSpeed * 1.5, currentSpeed));
        const speedBlend = Math.min(1, dt * 2.5);
        const blendedSpeed = currentSpeed + (desiredSpeed - currentSpeed) * speedBlend;
        const scale = blendedSpeed / currentSpeed;
        item.vx *= scale;
        item.vy *= scale;
      }

      item.x += item.vx * dt * item.speedMultiplier;
      item.y += item.vy * dt * item.speedMultiplier;

      const maxX = Math.max(0, width - item.width);
      const maxY = Math.max(0, height - item.height);

      if (maxX <= 0) {
        item.x = 0;
      } else if (item.x <= 0) {
        item.x = 0;
        item.vx = Math.abs(item.vx);
      } else if (item.x >= maxX) {
        item.x = maxX;
        item.vx = -Math.abs(item.vx);
      }

      if (maxY <= 0) {
        item.y = 0;
      } else if (item.y <= 0) {
        item.y = 0;
        item.vy = Math.abs(item.vy);
      } else if (item.y >= maxY) {
        item.y = maxY;
        item.vy = -Math.abs(item.vy);
      }
    }
  }

  private renderItem(item: MotionItem, force = false): void {
    const fx = Number(item.x.toFixed(2));
    const fy = Number(item.y.toFixed(2));

    if (
      !force &&
      !Number.isNaN(item.renderedX) &&
      !Number.isNaN(item.renderedY) &&
      Math.abs(fx - item.renderedX) < 0.05 &&
      Math.abs(fy - item.renderedY) < 0.05
    ) {
      return;
    }

    item.renderedX = fx;
    item.renderedY = fy;
    item.el.style.transform = `translate3d(${fx}px, ${fy}px, 0)`;
  }

  private initItems(
    nodes: HTMLElement[],
    bounds: { width: number; height: number }
  ): MotionItem[] {
    const useGaussian = this.initialDistribution === 'gaussian';
    const placedCenters: Array<{ x: number; y: number }> = [];

    return nodes.map((el, index) => {
      const rect = el.getBoundingClientRect();
      const width = Math.max(28, Math.round(rect.width || 48));
      const height = Math.max(28, Math.round(rect.height || 48));

      const centerX = bounds.width * 0.5 - width * 0.5;
      const centerY = bounds.height * 0.5 - height * 0.5;
      const spread = Math.max(24, Math.min(bounds.width, bounds.height) * 0.18);
      const maxX = Math.max(0, bounds.width - width);
      const maxY = Math.max(0, bounds.height - height);
      const minDistance = Math.max(18, Math.min(width, height) * 0.7);

      let x = 0;
      let y = 0;

      if (useGaussian) {
        x = clamp(centerX + gaussianRandom() * spread, 0, maxX);
        y = clamp(centerY + gaussianRandom() * spread, 0, maxY);

        for (let i = 0; i < 18; i += 1) {
          const cx = clamp(centerX + gaussianRandom() * spread, 0, maxX);
          const cy = clamp(centerY + gaussianRandom() * spread, 0, maxY);
          const midX = cx + width * 0.5;
          const midY = cy + height * 0.5;
          const tooClose = placedCenters.some(
            (p) => Math.hypot(p.x - midX, p.y - midY) < minDistance
          );
          if (!tooClose) {
            x = cx;
            y = cy;
            break;
          }
        }
        placedCenters.push({ x: x + width * 0.5, y: y + height * 0.5 });
      } else {
        x = randomBetween(0, maxX);
        y = randomBetween(0, maxY);
      }

      const lane = index % 4;
      const baseAngleDeg = lane === 0 ? -38 : lane === 1 ? 142 : lane === 2 ? -58 : 122;
      const angleRad = ((baseAngleDeg + randomBetween(-10, 10)) * Math.PI) / 180;
      const laneMult = lane === 0 ? 0.9 : lane === 1 ? 1.0 : lane === 2 ? 1.12 : 1.22;
      const speed = this.baseSpeed * laneMult * randomBetween(0.88, 1.16);

      el.style.willChange = 'transform';

      if (this.hoverBehavior !== 'none') {
        el.addEventListener('pointerenter', this.onItemPointerEnter, { passive: true });
        el.addEventListener('pointerleave', this.onItemPointerLeave, { passive: true });
      }

      return {
        el,
        x,
        y,
        vx: Math.cos(angleRad) * speed,
        vy: Math.sin(angleRad) * speed,
        width,
        height,
        speedMultiplier: 1,
        renderedX: Number.NaN,
        renderedY: Number.NaN
      };
    });
  }

  private getItemSpeedMultiplier(el: HTMLElement): number {
    if (this.hoveredItem !== el) return 1;
    if (this.hoverBehavior === 'pause') return 0;
    if (this.hoverBehavior === 'slow') return clamp(this.hoverSlowMultiplier, 0, 1);
    return 1;
  }

  private readonly onItemPointerEnter = (event: Event): void => {
    this.hoveredItem = event.currentTarget as HTMLElement | null;
  };

  private readonly onItemPointerLeave = (event: Event): void => {
    if (this.hoveredItem === event.currentTarget) {
      this.hoveredItem = null;
    }
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function randomBetween(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

function gaussianRandom(): number {
  let u = 0;
  let v = 0;
  while (u === 0) u = Math.random();
  while (v === 0) v = Math.random();
  return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
}