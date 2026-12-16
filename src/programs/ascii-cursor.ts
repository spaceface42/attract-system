import { globalScheduler } from '../os/scheduler.js';
export interface AsciiCursorConfig {
  // Appearance & blend mode
  blendMode: GlobalCompositeOperation | string;
  glyphColor: string;
  maxOpacity: number;

  // Grid & character size
  colWidth: number;
  rowHeight: number;
  fontSize: number;
  fontWeight: number | string;

  // Dynamic & irregular area size
  radius: number;
  minRadius: number;
  maxRadius: number;
  radiusSmoothing: number;
  radiusPulseChance: number;
  shapeNoiseScale: number;
  shapeNoiseStrength: number;
  lobeStrength: number;
  centerDrift: number;

  // Trail & fade behavior
  trailDecay: number;
  idleDecay: number;
  idleTimeoutMs: number;

  // Speed, responsiveness & CPU guards
  motionSmoothing: number;
  velocityDamping: number;
  minMoveDist: number;
  stampStepRatio: number;
  maxStampSteps: number;

  // Fine grain & glyph rules
  spawnChance: number;
  edgeJitter: number;
  decayJitter: number;
  chevronThreshold: number;
  showRing: boolean;

  // Accessibility & device guards
  respectReducedMotion: boolean;
  finePointerOnly: boolean;
}

interface PointerState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  moving: boolean;
}

interface CellState {
  cx: number;
  cy: number;
  energy: number;
  chevron: number;
  ring: number;
}

export const DEFAULT_CONFIG: Readonly<AsciiCursorConfig> = {
  // Appearance & blend mode
  blendMode: "multiply",
  glyphColor: "#243269",
  maxOpacity: 0.85,

  // Grid & character size
  colWidth: 10,
  rowHeight: 12,
  fontSize: 10,
  fontWeight: 500,

  // Dynamic & irregular area size
  radius: 38,
  minRadius: 14,
  maxRadius: 72,
  radiusSmoothing: 0.09,
  radiusPulseChance: 0.16,
  shapeNoiseScale: 0.045,
  shapeNoiseStrength: 0.55,
  lobeStrength: 0.38,
  centerDrift: 12,

  // Trail & fade behavior
  trailDecay: 0.015,
  idleDecay: 0.042,
  idleTimeoutMs: 110,

  // Speed, responsiveness & CPU guards
  motionSmoothing: 0.25,
  velocityDamping: 0.88,
  minMoveDist: 0.5,
  stampStepRatio: 0.85,
  maxStampSteps: 10,

  // Fine grain & glyph rules
  spawnChance: 0.86,
  edgeJitter: 6,
  decayJitter: 0.35,
  chevronThreshold: 0.24,
  showRing: true,

  // Accessibility & device guards
  respectReducedMotion: true,
  finePointerOnly: true,
};

function hash2D(ix: number, iy: number): number {
  const n = Math.sin(ix * 127.1 + iy * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function valueNoise2D(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);

  const a = hash2D(ix, iy);
  const b = hash2D(ix + 1, iy);
  const c = hash2D(ix, iy + 1);
  const d = hash2D(ix + 1, iy + 1);

  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

export class AsciiCursor extends HTMLElement {
  static get observedAttributes(): readonly string[] {
    return [
      "color",
      "blend-mode",
      "opacity",
      "font-size",
      "col-width",
      "row-height",
      "radius",
      "min-radius",
      "max-radius",
      "trail-decay",
      "idle-decay",
      "show-ring",
      "disabled",
    ];
  }

  private readonly config: AsciiCursorConfig;
  private readonly cells = new Map<number, CellState>();
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;

  private stopFrames: (() => void) | null = null;
  private abortController: AbortController | null = null;
  private resizeRafId: number | null = null;

  private readonly pointer: PointerState = {
    x: -9999,
    y: -9999,
    vx: 0,
    vy: 0,
    moving: false,
  };
  private last: { x: number; y: number } | null = null;
  private lastMoveTime = 0;

  private viewportWidth = 0;
  private viewportHeight = 0;

  private currentRadius: number;
  private targetRadius: number;
  private morphTime = Math.random() * 100;
  private driftAngle = Math.random() * Math.PI * 2;
  private driftMag = 0;

  private frameOffsetX = 0;
  private frameOffsetY = 0;
  private frameMaxReach = 0;
  private frameNoiseShiftX = this.morphTime * 0.6;
  private frameNoiseShiftY = -this.morphTime * 0.45;
  private lobeCos2 = 1;
  private lobeSin2 = 0;
  private lobeCos3 = 1;
  private lobeSin3 = 0;


  constructor() {
    super();
    this.config = { ...DEFAULT_CONFIG };
    this.currentRadius = this.config.radius;
    this.targetRadius = this.config.radius;

    const shadow = this.attachShadow({ mode: "open" });
    this.canvas = document.createElement("canvas");
    const context = this.canvas.getContext("2d", { alpha: true });
    if (!context) {
      throw new Error("AsciiCursor: Unable to acquire 2D canvas context.");
    }
    this.ctx = context;

    const style = document.createElement("style");
    style.textContent = `
      :host {
        position: fixed;
        inset: 0;
        pointer-events: none;
        z-index: var(--ascii-cursor-z, 9999);
        display: block;
      }
      :host([disabled]) {
        display: none;
      }
      canvas {
        display: block;
        width: 100%;
        height: 100%;
      }
    `;

    shadow.append(style, this.canvas);
    this.syncBounds();
  }

  connectedCallback(): void {
    this.readAttributes();
    this.syncBounds();

    if (this.isBlockedByEnvironment()) return;

    this.abortController = new AbortController();
    const { signal } = this.abortController;

    window.addEventListener("resize", () => this.scheduleResize(), {
      signal,
      passive: true,
    });
    window.addEventListener("pointermove", (e) => this.onPointerMove(e), {
      signal,
      passive: true,
    });
    document.documentElement.addEventListener("pointerleave", () => this.onPointerLeave(), {
      signal,
      passive: true,
    });
    document.addEventListener(
      "visibilitychange",
      () => this.onVisibilityChange(),
      { signal }
    );

    this.resize();
  }

  disconnectedCallback(): void {
    this.abortController?.abort();
    this.abortController = null;

    this.stopLoop();
    if (this.resizeRafId !== null) {
      cancelAnimationFrame(this.resizeRafId);
      this.resizeRafId = null;
    }

    this.cells.clear();
    this.last = null;
    this.pointer.moving = false;
  }

  attributeChangedCallback(
    name: string,
    _oldVal: string | null,
    newVal: string | null
  ): void {
    if (name === "disabled") {
      if (newVal !== null) {
        this.cells.clear();
        this.pointer.moving = false;
        this.last = null;
        this.ctx.clearRect(0, 0, this.viewportWidth, this.viewportHeight);
      } else if (this.isConnected && !this.abortController) {
        this.connectedCallback();
      }
      return;
    }

    this.applySingleAttribute(name, newVal);
    this.syncBounds();
    this.applyCanvasStyle();
  }

  configure(options: Partial<AsciiCursorConfig> = {}): void {
    const { colWidth, rowHeight, fontSize } = this.config;
    Object.assign(this.config, options);
    // A zero or invalid cell size would make the stamping loops endless
    const valid = (n: number): boolean => Number.isFinite(n) && n > 0;
    if (!valid(this.config.colWidth)) this.config.colWidth = colWidth;
    if (!valid(this.config.rowHeight)) this.config.rowHeight = rowHeight;
    if (!valid(this.config.fontSize)) this.config.fontSize = fontSize;
    this.currentRadius = this.config.radius;
    this.targetRadius = this.config.radius;
    this.syncBounds();
    this.applyCanvasStyle();
  }

  private isBlockedByEnvironment(): boolean {
    if (this.hasAttribute("disabled")) return true;
    if (
      this.config.respectReducedMotion &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return true;
    }
    if (
      this.config.finePointerOnly &&
      !window.matchMedia("(pointer: fine)").matches
    ) {
      return true;
    }
    return false;
  }

  private readAttributes(): void {
    for (const attr of AsciiCursor.observedAttributes) {
      if (this.hasAttribute(attr)) {
        this.applySingleAttribute(attr, this.getAttribute(attr));
      }
    }
  }

  private applySingleAttribute(name: string, val: string | null): void {
    if (val === null) return;
    // Number('') is 0, so an empty attribute must count as invalid
    const num = val.trim() === '' ? Number.NaN : Number(val);

    switch (name) {
      case "color":
        this.config.glyphColor = val;
        break;
      case "blend-mode":
        this.config.blendMode = val;
        break;
      case "opacity":
        if (!Number.isNaN(num)) this.config.maxOpacity = num;
        break;
      case "font-size":
        if (Number.isFinite(num) && num > 0) this.config.fontSize = num;
        break;
      case "col-width":
        if (Number.isFinite(num) && num > 0) this.config.colWidth = num;
        break;
      case "row-height":
        if (Number.isFinite(num) && num > 0) this.config.rowHeight = num;
        break;
      case "radius":
        if (!Number.isNaN(num)) {
          this.config.radius = num;
          this.currentRadius = num;
          this.targetRadius = num;
        }
        break;
      case "min-radius":
        if (!Number.isNaN(num)) this.config.minRadius = num;
        break;
      case "max-radius":
        if (!Number.isNaN(num)) this.config.maxRadius = num;
        break;
      case "trail-decay":
        if (!Number.isNaN(num)) this.config.trailDecay = num;
        break;
      case "idle-decay":
        if (!Number.isNaN(num)) this.config.idleDecay = num;
        break;
      case "show-ring":
        this.config.showRing = val !== "false" && val !== "0";
        break;
    }
  }

  private syncBounds(): void {
    const c = this.config;
    this.frameMaxReach =
      this.currentRadius * (1 + c.lobeStrength + c.shapeNoiseStrength * 0.5) +
      c.edgeJitter;
  }

  private applyCanvasStyle(): void {
    const c = this.config;
    this.style.mixBlendMode = c.blendMode;
    this.ctx.font = `${c.fontWeight} ${c.fontSize}px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace`;
    this.ctx.textAlign = "center";
    this.ctx.textBaseline = "middle";
    this.ctx.fillStyle = c.glyphColor;
  }

  private scheduleResize(): void {
    if (this.resizeRafId !== null) return;
    this.resizeRafId = requestAnimationFrame(() => {
      this.resizeRafId = null;
      this.resize();
    });
  }

  private resize(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    // clientWidth excludes classic scrollbars, like the fixed canvas does
    const root = document.documentElement;
    this.viewportWidth = root.clientWidth || window.innerWidth;
    this.viewportHeight = root.clientHeight || window.innerHeight;

    const targetW = Math.round(this.viewportWidth * dpr);
    const targetH = Math.round(this.viewportHeight * dpr);

    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }

    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.applyCanvasStyle();
    if (this.cells.size > 0) this.wakeLoop();
  }

  private wakeLoop(): void {
    if (this.stopFrames || document.hidden) return;
    this.stopFrames = globalScheduler.add({
      render: () => this.tick(performance.now()),
      onError: (error) => {
        this.stopLoop();
        console.error('AsciiCursor: frame failed', error);
      }
    });
  }

  private stopLoop(): void {
    this.stopFrames?.();
    this.stopFrames = null;
  }

  private onVisibilityChange(): void {
    if (document.hidden) {
      this.stopLoop();
      this.pointer.moving = false;
      this.last = null;
    } else if (this.cells.size > 0) {
      this.wakeLoop();
    }
  }

  private updateAreaShape(speed: number): void {
    const c = this.config;
    this.morphTime += 0.035;

    if (this.pointer.moving && Math.random() < c.radiusPulseChance) {
      const r = Math.pow(Math.random(), 1.15);
      const speedBoost = Math.min(0.25, speed / 40);
      const t = Math.max(0, Math.min(1, r + speedBoost * (Math.random() - 0.3)));
      this.targetRadius = c.minRadius + t * (c.maxRadius - c.minRadius);

      this.driftAngle += (Math.random() - 0.5) * 2.4;
      this.driftMag = Math.random() * c.centerDrift;
    }

    this.currentRadius +=
      (this.targetRadius - this.currentRadius) * c.radiusSmoothing;

    this.frameOffsetX = Math.cos(this.driftAngle) * this.driftMag;
    this.frameOffsetY = Math.sin(this.driftAngle) * this.driftMag;
    this.syncBounds();
    this.frameNoiseShiftX = this.morphTime * 0.6;
    this.frameNoiseShiftY = -this.morphTime * 0.45;

    const phase2 = this.morphTime * 1.3;
    const phase3 = -this.morphTime * 0.9;
    this.lobeCos2 = Math.cos(phase2);
    this.lobeSin2 = Math.sin(phase2);
    this.lobeCos3 = Math.cos(phase3);
    this.lobeSin3 = Math.sin(phase3);
  }

  private stampPoint(
    px: number,
    py: number,
    strength: number,
    speed: number
  ): void {
    const cfg = this.config;
    const ox = px + this.frameOffsetX;
    const oy = py + this.frameOffsetY;
    const reach = this.frameMaxReach;
    const reachSq = reach * reach;
    const halfCol = cfg.colWidth * 0.5;
    const halfRow = cfg.rowHeight * 0.5;
    const checkRing = cfg.showRing && speed > 1.2;
    const checkChevron = speed > 0.4;

    const minCol = Math.floor((ox - reach) / cfg.colWidth);
    const maxCol = Math.ceil((ox + reach) / cfg.colWidth);
    const minRow = Math.floor((oy - reach / 1.15) / cfg.rowHeight);
    const maxRow = Math.ceil((oy + reach / 1.15) / cfg.rowHeight);

    for (let r = minRow; r <= maxRow; r++) {
      const cy = r * cfg.rowHeight + halfRow;
      const dy = (cy - oy) * 1.15;
      const dy2 = dy * dy;
      const rowKeyBase = (r + 32768) * 65536;
      const cdy = cy - py;
      const cdy2 = cdy * cdy;
      const roundedCy = Math.round(cy);

      for (let c = minCol; c <= maxCol; c++) {
        const cx = c * cfg.colWidth + halfCol;
        const dx = cx - ox;
        const distSq = dx * dx + dy2;

        if (distSq > reachSq) continue;

        const dist = Math.sqrt(distSq);
        let lobes = 0;

        if (dist > 0.001 && cfg.lobeStrength > 0) {
          const invDist = 1 / dist;
          const cosA = dx * invDist;
          const sinA = dy * invDist;
          const cos2A = cosA * cosA - sinA * sinA;
          const sin2A = 2 * sinA * cosA;
          const cos3A = cos2A * cosA - sin2A * sinA;
          const sin3A = sin2A * cosA + cos2A * sinA;

          const sin2Term = sin2A * this.lobeCos2 + cos2A * this.lobeSin2;
          const cos3Term = cos3A * this.lobeCos3 - sin3A * this.lobeSin3;
          lobes = sin2Term * 0.55 + cos3Term * 0.45;
        }

        const n = valueNoise2D(
          cx * cfg.shapeNoiseScale + this.frameNoiseShiftX,
          cy * cfg.shapeNoiseScale + this.frameNoiseShiftY
        );
        const noiseDelta = (n - 0.5) * 2;

        const localRadius =
          this.currentRadius *
          (1 + lobes * cfg.lobeStrength + noiseDelta * cfg.shapeNoiseStrength);

        if (localRadius <= 4) continue;

        const jitter =
          cfg.edgeJitter > 0 ? (Math.random() - 0.5) * 2 * cfg.edgeJitter : 0;
        const normDist = (dist + jitter) / localRadius;

        if (normDist >= 1) continue;
        if (cfg.spawnChance < 1 && Math.random() > cfg.spawnChance) continue;

        const clampedD = normDist < 0 ? 0 : normDist;
        const falloff = (1 - clampedD) * strength;
        const energy = falloff > 1 ? 1 : falloff;
        const key = rowKeyBase + (c + 32768);
        const prev = this.cells.get(key);

        const chevronBoost =
          checkChevron && clampedD < 0.72 ? Math.min(1, falloff * 1.25) : 0;
        const cdx = cx - px;
        const ringBoost =
          checkRing && cdx * cdx + cdy2 < 144 ? falloff * 0.95 : 0;

        if (prev) {
          if (energy > prev.energy) prev.energy = energy;
          if (chevronBoost > prev.chevron) prev.chevron = chevronBoost;
          if (ringBoost > prev.ring) prev.ring = ringBoost;
        } else {
          this.cells.set(key, {
            cx: Math.round(cx),
            cy: roundedCy,
            energy,
            chevron: chevronBoost,
            ring: ringBoost,
          });
        }
      }
    }
  }

  private onPointerMove(e: PointerEvent): void {
    if (this.hasAttribute("disabled") || document.hidden) return;
    const cfg = this.config;
    const x = e.clientX;
    const y = e.clientY;
    const now = performance.now();

    if (!this.last) {
      this.last = { x, y };
    }

    const dx = x - this.last.x;
    const dy = y - this.last.y;
    const dist = Math.hypot(dx, dy);

    if (dist >= cfg.minMoveDist) {
      const blend = cfg.motionSmoothing;
      this.pointer.vx = this.pointer.vx * (1 - blend) + dx * blend;
      this.pointer.vy = this.pointer.vy * (1 - blend) + dy * blend;
      this.pointer.moving = true;
      this.lastMoveTime = now;

      const speed = Math.hypot(this.pointer.vx, this.pointer.vy);
      const stepSize = Math.max(2, cfg.colWidth * cfg.stampStepRatio);
      const steps = Math.min(
        cfg.maxStampSteps,
        Math.max(1, Math.ceil(dist / stepSize))
      );

      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const sx = this.last.x + dx * t;
        const sy = this.last.y + dy * t;
        this.stampPoint(sx, sy, 0.55 + 0.45 * t, speed);
      }

      this.wakeLoop();
    }

    this.pointer.x = x;
    this.pointer.y = y;
    this.last.x = x;
    this.last.y = y;
  }

  private onPointerLeave(): void {
    this.pointer.moving = false;
    this.last = null;
  }

  private tick(now: number): void {
    const cfg = this.config;
    this.ctx.clearRect(0, 0, this.viewportWidth, this.viewportHeight);

    if (now - this.lastMoveTime > cfg.idleTimeoutMs) {
      this.pointer.moving = false;
    }

    const speed = Math.hypot(this.pointer.vx, this.pointer.vy);
    if (this.pointer.moving) {
      this.updateAreaShape(speed);
      this.stampPoint(this.pointer.x, this.pointer.y, 1.0, speed);
    }

    const baseDecay = this.pointer.moving ? cfg.trailDecay : cfg.idleDecay;
    const hasJitter = cfg.decayJitter > 0;
    const jitterSpan = cfg.decayJitter * 2;
    const maxOpacity = cfg.maxOpacity;
    const chevronThreshold = cfg.chevronThreshold;
    const showRing = cfg.showRing;

    let lastAlpha = -1;

    for (const [key, state] of this.cells) {
      const jitterFactor = hasJitter
        ? 1 + (Math.random() - 0.5) * jitterSpan
        : 1;
      const stepDecay = Math.max(0.002, baseDecay * jitterFactor);

      state.energy -= stepDecay;
      state.chevron -= stepDecay * 1.25;
      state.ring -= stepDecay * 1.5;

      if (state.energy <= 0.02) {
        this.cells.delete(key);
        continue;
      }

      let glyph = "-";
      if (showRing && state.ring > 0.42 && state.chevron > 0.25) {
        glyph = "o";
      } else if (state.chevron > chevronThreshold) {
        glyph = ">";
      }

      // Quantize alpha to 2 decimals to avoid redundant canvas state changes
      const rawAlpha = state.energy * maxOpacity;
      const alpha =
        rawAlpha >= maxOpacity
          ? maxOpacity
          : Math.round(rawAlpha * 100) * 0.01;

      if (alpha !== lastAlpha) {
        this.ctx.globalAlpha = alpha;
        lastAlpha = alpha;
      }

      this.ctx.fillText(glyph, state.cx, state.cy);
    }

    this.ctx.globalAlpha = 1;
    this.pointer.vx *= cfg.velocityDamping;
    this.pointer.vy *= cfg.velocityDamping;

    if (!this.pointer.moving && this.cells.size === 0) this.stopLoop();
  }
}

if (!customElements.get("ascii-cursor")) {
  customElements.define("ascii-cursor", AsciiCursor);
}

declare global {
  interface HTMLElementTagNameMap {
    "ascii-cursor": AsciiCursor;
  }
}