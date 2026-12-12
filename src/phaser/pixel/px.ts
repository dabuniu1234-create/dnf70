/**
 * 像素画笔：在一块整数像素帧缓冲（Uint32，ABGR 小端）上作画，最后一次性 putImageData 到 CanvasTexture。
 *
 * 为什么不用 CanvasRenderingContext2D 的 fillRect / rotate / arc：
 * - 2D canvas 的旋转与圆形边缘会抗锯齿，像素风会「糊」；帧缓冲里每个 op 都落在整数像素上，边缘干净；
 * - 抖动（Bayer 4×4）、逐像素混色（灯光晕、雾）需要直接读写像素；
 * - 一次性 putImageData 比几十万次 fillRect 快得多。
 *
 * 约定：颜色一律 0xRRGGBB；透明度混色（alpha < 1）在帧缓冲内手动线性插值，不依赖 canvas 的 alpha 合成。
 * 本文件不 import phaser：只做像素运算，方便单独阅读；把缓冲写进纹理由 stage.ts 负责。
 */

import { createRng, type Rng } from '../../sim/rng';

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

export function hexToRgb(hex: number): Rgb {
  return { r: (hex >> 16) & 0xff, g: (hex >> 8) & 0xff, b: hex & 0xff };
}

export function rgbToHex(r: number, g: number, b: number): number {
  return ((Math.round(r) & 0xff) << 16) | ((Math.round(g) & 0xff) << 8) | (Math.round(b) & 0xff);
}

/** 颜色乘系数（< 0 变暗，> 0 变亮，分通道饱和） */
export function shade(hex: number, factor: number): number {
  const { r, g, b } = hexToRgb(hex);
  return rgbToHex(Math.min(255, r * factor), Math.min(255, g * factor), Math.min(255, b * factor));
}

/** 两个颜色按 t 线性混合（t = 0 → a，1 → b） */
export function mix(a: number, b: number, t: number): number {
  const ca = hexToRgb(a);
  const cb = hexToRgb(b);
  return rgbToHex(ca.r + (cb.r - ca.r) * t, ca.g + (cb.g - ca.g) * t, ca.b + (cb.b - ca.b) * t);
}

export function cssColor(hex: number): string {
  return `#${(hex & 0xffffff).toString(16).padStart(6, '0')}`;
}

/** 4×4 Bayer 抖动阈值（0..15，归一化后与密度比较） */
const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const BAYER2 = [0, 2, 3, 1];

export type DitherPattern = 'bayer4' | 'bayer2' | 'checker' | 'noise';

/** 帧缓冲画笔：所有坐标取整，越界自动裁剪 */
export class Px {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray;
  readonly buf: Uint32Array;
  readonly rng: Rng;

  constructor(
    width: number,
    height: number,
    seed = 1,
  ) {
    // Phaser 视口可能有小数尺寸，帧缓冲与 ImageData 必须使用同一组整数宽高。
    this.width = Math.max(1, Math.ceil(width));
    this.height = Math.max(1, Math.ceil(height));
    this.data = new Uint8ClampedArray(this.width * this.height * 4);
    this.buf = new Uint32Array(this.data.buffer);
    this.rng = createRng(seed >>> 0);
  }

  /** 整块填不透明色 */
  clear(color: number): void {
    this.buf.fill(pack(color));
  }

  /** 整块清成全透明（需要透出下层的中景 / 雾带用） */
  clearTransparent(): void {
    this.buf.fill(0);
  }

  inBounds(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.width && y < this.height;
  }

  /** 取像素颜色（0xRRGGBB；越界返回 -1） */
  get(x: number, y: number): number {
    if (!this.inBounds(x, y)) return -1;
    const p = this.buf[y * this.width + x]!;
    return ((p & 0xff) << 16) | (p & 0xff00) | ((p >>> 16) & 0xff);
  }

  /** 取像素 alpha（0..1） */
  getAlpha(x: number, y: number): number {
    if (!this.inBounds(x, y)) return 0;
    return (this.buf[y * this.width + x]! >>> 24) / 255;
  }

  /**
   * 画一个像素。alpha ≥ 1 直接覆盖；alpha < 1 在帧缓冲内做非预乘的「源 over」混色
   * （putImageData 用非预乘 RGBA，所以透明像素上带 alpha 落笔也是正确的）。
   */
  set(x: number, y: number, color: number, alpha = 1): void {
    x |= 0;
    y |= 0;
    if (!this.inBounds(x, y)) return;
    const index = y * this.width + x;
    const c = pack(color);
    if (alpha >= 1) {
      this.buf[index] = c | 0xff000000;
      return;
    }
    if (alpha <= 0) return;
    const p = this.buf[index]!;
    const ea = (p >>> 24) / 255;
    if (ea === 0) {
      // pack 返回不透明色，先清除原有 alpha 再写入实际透明度。
      this.buf[index] = (c & 0x00ffffff) | (Math.round(alpha * 255) << 24);
      return;
    }
    const outA = alpha + ea * (1 - alpha);
    const w0 = alpha / outA;
    const w1 = (ea * (1 - alpha)) / outA;
    const r = Math.round((c & 0xff) * w0 + (p & 0xff) * w1);
    const g = Math.round(((c >>> 8) & 0xff) * w0 + ((p >>> 8) & 0xff) * w1);
    const b = Math.round(((c >>> 16) & 0xff) * w0 + ((p >>> 16) & 0xff) * w1);
    this.buf[index] = (Math.round(outA * 255) << 24) | (b << 16) | (g << 8) | r;
  }

  rect(x: number, y: number, w: number, h: number, color: number, alpha = 1): void {
    x = Math.round(x);
    y = Math.round(y);
    w = Math.round(w);
    h = Math.round(h);
    const x0 = Math.max(0, x);
    const y0 = Math.max(0, y);
    const x1 = Math.min(this.width, x + w);
    const y1 = Math.min(this.height, y + h);
    if (alpha >= 1) {
      const packed = pack(color);
      for (let yy = y0; yy < y1; yy++) {
        const row = yy * this.width;
        this.buf.fill(packed, row + x0, row + x1);
      }
      return;
    }
    for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) this.set(xx, yy, color, alpha);
  }

  hline(x0: number, x1: number, y: number, color: number, alpha = 1): void {
    const a = Math.min(x0, x1);
    const b = Math.max(x0, x1);
    this.rect(a, y, b - a + 1, 1, color, alpha);
  }

  vline(x: number, y0: number, y1: number, color: number, alpha = 1): void {
    const a = Math.min(y0, y1);
    const b = Math.max(y0, y1);
    this.rect(x, a, 1, b - a + 1, color, alpha);
  }

  /**
   * 像素粗线（Bresenham + 方形笔刷）。肢体 / 武器等斜向部件用它，而不是 canvas rotate，
   * 保证边缘是干净的整数像素。thickness 为偶数时以起点右下为对齐。
   */
  line(x0: number, y0: number, x1: number, y1: number, thickness: number, color: number, alpha = 1): void {
    let cx = Math.round(x0);
    let cy = Math.round(y0);
    const ex = Math.round(x1);
    const ey = Math.round(y1);
    const dx = Math.abs(ex - cx);
    const dy = -Math.abs(ey - cy);
    const sx = cx < ex ? 1 : -1;
    const sy = cy < ey ? 1 : -1;
    let err = dx + dy;
    const half = Math.floor(thickness / 2);
    const size = Math.max(1, Math.round(thickness));
    for (let guard = 0; guard < 4096; guard++) {
      this.rect(cx - half, cy - half, size, size, color, alpha);
      if (cx === ex && cy === ey) break;
      const e2 = 2 * err;
      if (e2 >= dy) {
        err += dy;
        cx += sx;
      }
      if (e2 <= dx) {
        err += dx;
        cy += sy;
      }
    }
  }

  /** 先用 outline 画粗一号的线，再画 fill：得到 1px 描边的斜向部件 */
  strokedLine(x0: number, y0: number, x1: number, y1: number, thickness: number, color: number, outline: number): void {
    this.line(x0, y0, x1, y1, thickness + 2, outline);
    this.line(x0, y0, x1, y1, thickness, color);
  }

  /** 1px 描边的矩形 */
  strokedRect(x: number, y: number, w: number, h: number, color: number, outline: number): void {
    this.rect(x - 1, y - 1, w + 2, h + 2, outline);
    this.rect(x, y, w, h, color);
  }

  /** 像素阶梯圆（逐行扫描，无抗锯齿） */
  circle(cx: number, cy: number, radius: number, color: number, alpha = 1): void {
    const r = Math.round(radius);
    const icx = Math.round(cx);
    const icy = Math.round(cy);
    for (let y = -r; y <= r; y++) {
      const span = Math.floor(Math.sqrt(r * r - y * y));
      this.rect(icx - span, icy + y, span * 2 + 1, 1, color, alpha);
    }
  }

  ellipse(cx: number, cy: number, rx: number, ry: number, color: number, alpha = 1): void {
    const irx = Math.max(1, Math.round(rx));
    const iry = Math.max(1, Math.round(ry));
    const icx = Math.round(cx);
    const icy = Math.round(cy);
    for (let y = -iry; y <= iry; y++) {
      const t = 1 - (y * y) / (iry * iry);
      if (t < 0) continue;
      const span = Math.floor(irx * Math.sqrt(t));
      this.rect(icx - span, icy + y, span * 2 + 1, 1, color, alpha);
    }
  }

  ring(cx: number, cy: number, radius: number, thickness: number, color: number, alpha = 1): void {
    const outer = Math.round(radius);
    const inner = Math.max(0, outer - Math.round(thickness));
    const icx = Math.round(cx);
    const icy = Math.round(cy);
    for (let y = -outer; y <= outer; y++) {
      const o = Math.floor(Math.sqrt(Math.max(0, outer * outer - y * y)));
      const i = y * y < inner * inner ? Math.floor(Math.sqrt(inner * inner - y * y)) : -1;
      if (i < 0) this.rect(icx - o, icy + y, o * 2 + 1, 1, color, alpha);
      else {
        this.rect(icx - o, icy + y, o - i, 1, color, alpha);
        this.rect(icx + i + 1, icy + y, o - i, 1, color, alpha);
      }
    }
  }

  /** 抖动填充：density 0..1，pattern 决定哪些像素被画（像素风的渐变 / 半透明层都用它，而不是真 alpha） */
  dither(x: number, y: number, w: number, h: number, color: number, density: number, pattern: DitherPattern = 'bayer4', phase = 0): void {
    x = Math.round(x);
    y = Math.round(y);
    const x1 = Math.min(this.width, x + Math.round(w));
    const y1 = Math.min(this.height, y + Math.round(h));
    const packed = pack(color);
    for (let yy = Math.max(0, y); yy < y1; yy++) {
      for (let xx = Math.max(0, x); xx < x1; xx++) {
        let threshold: number;
        switch (pattern) {
          case 'checker':
            threshold = (xx + yy) & 1 ? 0.75 : 0.25;
            break;
          case 'bayer2':
            threshold = (BAYER2[((yy & 1) << 1) | (xx & 1)]! + 0.5) / 4;
            break;
          case 'noise':
            threshold = this.rng.next();
            break;
          default:
            threshold = (BAYER4[((yy & 3) << 2) | ((xx + phase) & 3)]! + 0.5) / 16;
        }
        if (threshold < density) this.buf[yy * this.width + xx] = packed;
      }
    }
  }

  /**
   * 竖向抖动渐变（像素风天空）：t 随 y 从 0 → 1，色阶取 levels 档。
   * 每档大部分是平色，只在档尾 30% 用 Bayer 抖动过渡到下一档（经典像素渐变，不是整面噪点）。
   */
  gradientV(x: number, y: number, w: number, h: number, top: number, bottom: number, levels = 14): void {
    const x0 = Math.max(0, Math.round(x));
    const y0 = Math.max(0, Math.round(y));
    const x1 = Math.min(this.width, x0 + Math.round(w));
    const y1 = Math.min(this.height, y0 + Math.round(h));
    const steps = Math.max(2, levels - 1);
    const ramp: number[] = [];
    for (let i = 0; i <= steps; i++) ramp.push(pack(mix(top, bottom, i / steps)));
    for (let yy = y0; yy < y1; yy++) {
      const t = (yy - y0) / Math.max(1, y1 - y0 - 1);
      const v = Math.min(steps - 1e-6, t * steps);
      const base = Math.floor(v);
      const frac = v - base;
      const dither = frac < 0.7 ? 0 : (frac - 0.7) / 0.3;
      const next = Math.min(steps, base + 1);
      if (dither === 0) {
        this.buf.fill(ramp[base]!, yy * this.width + x0, yy * this.width + x1);
        continue;
      }
      for (let xx = x0; xx < x1; xx++) {
        const threshold = (BAYER4[((yy & 3) << 2) | (xx & 3)]! + 0.5) / 16;
        this.buf[yy * this.width + xx] = threshold < dither ? ramp[next]! : ramp[base]!;
      }
    }
  }

  /** 径向抖动光晕：中心 alpha → 边缘 0（灯笼 / 月亮 / 魔法光） */
  glow(cx: number, cy: number, radius: number, color: number, strength = 0.5): void {
    const r = Math.max(1, Math.round(radius));
    const icx = Math.round(cx);
    const icy = Math.round(cy);
    for (let y = -r; y <= r; y++) {
      for (let x = -r; x <= r; x++) {
        const d = Math.sqrt(x * x + y * y) / r;
        if (d > 1) continue;
        const a = (1 - d) * (1 - d) * strength;
        const threshold = (BAYER4[(((y + icy) & 3) << 2) | ((x + icx) & 3)]! + 0.5) / 16;
        if (threshold < a) this.set(icx + x, icy + y, color, 0.85);
      }
    }
  }

  /** 随机撒点（石纹 / 星星 / 苔藓） */
  speckle(x: number, y: number, w: number, h: number, colors: readonly number[], density: number, alpha = 1): void {
    const count = Math.round(w * h * density);
    for (let i = 0; i < count; i++) {
      const px = Math.round(x + this.rng.next() * w);
      const py = Math.round(y + this.rng.next() * h);
      this.set(px, py, colors[Math.floor(this.rng.next() * colors.length)]!, alpha);
    }
  }

  /** 横向无缝：对 x 处的图元分别在 x − W、x、x + W 各画一次（W = 纹理宽度） */
  wrapX<T>(x: number, draw: (at: number) => T): T | undefined {
    draw(x - this.width);
    const result = draw(x);
    draw(x + this.width);
    return result;
  }

  /** 把 x 折回 [0, width)（用于取列采样时保证周期性） */
  wrapCoord(x: number): number {
    const w = this.width;
    return ((x % w) + w) % w;
  }
}

function pack(hex: number): number {
  const r = (hex >> 16) & 0xff;
  const g = (hex >> 8) & 0xff;
  const b = hex & 0xff;
  return 0xff000000 | (b << 16) | (g << 8) | r;
}
