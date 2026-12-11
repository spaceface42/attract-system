import type { AttractScene } from '../os/attract-mode.js';
import {
  clamp,
  pickGaussianPosition,
  randomBetween
} from '../lib/gaussian-placement.js';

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
  innerScene: AttractScene;
  itemSelector?: string;
  baseSpeed?: number;
  hoverBehavior?: 'none' | 'slow' | 'pause';
  hoverSlowMultiplier?: number;
  initialDistribution?: 'gaussian' | 'random';
  repulsionPadding?: number;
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
    this.baseSpeed = nonNegativeFinite(options.baseSpeed, 46);
    this.hoverBehavior = options.hoverBehavior ?? 'none';
    this.hoverSlowMultiplier = clamp(nonNegativeFinite(options.hoverSlowMultiplier, 0.2), 0, 1);
    this.initialDistribution = options.initialDistribution === 'random' ? 'random' : 'gaussian';
    this.repulsionPadding = nonNegativeFinite(options.repulsionPadding, 28);
    this.repulsionStrength = nonNegativeFinite(options.repulsionStrength, 36);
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

    this.stepPhysics(dt);

    for (const item of this.items) {
      this.renderItem(item);
    }

    this.rafId = requestAnimationFrame(this.tick);
  };

  private stepPhysics(dt: number): void {
    const { width, height } = this.bounds;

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

      const currentSpeed = Math.hypot(item.vx, item.vy);
      if (currentSpeed > 0.001) {
        const desiredSpeed = Math.max(
          this.baseSpeed * 0.5,
          Math.min(this.baseSpeed * 1.5, currentSpeed)
        );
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

      let x = 0;
      let y = 0;

      if (useGaussian) {
        const pos = pickGaussianPosition({
          width,
          height,
          boundsWidth: bounds.width,
          boundsHeight: bounds.height,
          placedCenters
        });
        x = pos.x;
        y = pos.y;
      } else {
        const pos = pickSeparatedRandomPosition(width, height, bounds, placedCenters);
        x = pos.x;
        y = pos.y;
      }

      placedCenters.push({ x: x + width * 0.5, y: y + height * 0.5 });

      const lane = index % 4;
      const baseAngleDeg = lane === 0 ? -38 : lane === 1 ? 142 : lane === 2 ? -58 : 122;
      const angleRad = ((baseAngleDeg + randomBetween(-10, 10)) * Math.PI) / 180;
      const laneMult = lane === 0 ? 0.9 : lane === 1 ? 1.0 : lane === 2 ? 1.12 : 1.22;
      const speed = this.baseSpeed * laneMult * randomBetween(0.88, 1.16);

      el.style.willChange = 'transform';

      if (this.hoverBehavior !== 'none') {
        el.style.pointerEvents = 'auto';
        el.addEventListener('pointerenter', this.onItemPointerEnter, { passive: true });
        el.addEventListener('pointerleave', this.onItemPointerLeave, { passive: true });
      } else {
        el.style.pointerEvents = 'none';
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

export function pickSeparatedRandomPosition(
  width: number,
  height: number,
  bounds: { width: number; height: number },
  placedCenters: ReadonlyArray<{ x: number; y: number }>
): { x: number; y: number } {
  const maxX = Math.max(0, bounds.width - width);
  const maxY = Math.max(0, bounds.height - height);
  const minDistance = Math.max(18, Math.min(width, height) * 0.9);
  let best = { x: 0, y: 0 };
  let bestDistance = -1;

  for (let attempt = 0; attempt < 48; attempt += 1) {
    const x = randomBetween(0, maxX);
    const y = randomBetween(0, maxY);
    const center = { x: x + width * 0.5, y: y + height * 0.5 };
    const nearestDistance = placedCenters.length === 0
      ? Number.POSITIVE_INFINITY
      : Math.min(
          ...placedCenters.map((point) =>
            Math.hypot(point.x - center.x, point.y - center.y)
          )
        );

    if (nearestDistance > bestDistance) {
      best = { x, y };
      bestDistance = nearestDistance;
    }
    if (nearestDistance >= minDistance) return { x, y };
  }

  return best;
}

function nonNegativeFinite(value: number | undefined, fallback: number): number {
  return value !== undefined && Number.isFinite(value) && value >= 0 ? value : fallback;
}
